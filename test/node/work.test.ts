import { beforeEach, describe, expect, it, vi } from "vitest"
import { hmacSha256 } from "../../src/hmac.ts"
import { combine, newShare, type SecretsError, split } from "../../src/index.ts"
import { build, CHECK, HEADER, tagOf } from "../../src/share.ts"
import { withRandomBytes, withRandomSource } from "../conformance/random.ts"
import { ENTRY_PLACES, ENTRY_PLANTS, type Touched, thrownBy, withEntries } from "../planted.ts"
import { bytesFromHex, hex } from "../samples.ts"

// The instrumented tests of specification sections 4.3, 5 and 9: combining
// does the same work whatever the shares contain, and the working memory is
// wiped (section 6.1).
//
// Nothing is added to the library for this. The internal modules are
// replaced, for this file only, by wrappers that note each call and then
// make it: every operation on a row of the field arithmetic, every hash and
// its length, every comparison of bytes and its length, and every wipe. The
// test then compares what was noted.
//
// What this shows is that the same operations are done, on the same amounts
// of data, in the same order. It does not show how long they take. The
// notes are of what an operation was asked to do, not of what it did: that
// a comparison reads all of its input, and does not stop at the first byte
// that settles the answer, is shown by counting its reads, in
// bytes.test.ts, rows.test.ts and hex.test.ts, and here for what the
// decision reads of the payload. That a row operation or a hash does the
// same work for every value is shown by their own tests and by the way they
// are written (no branch on a value, no value used as an index).

type Memory = Uint8Array | Int32Array

const noted = vi.hoisted(() => ({
    /** Every operation, in order: its name and the amount of data. */
    work: [] as string[],
    /** Every array that was wiped, and a copy of what it held just before. */
    wiped: [] as { memory: Uint8Array | Int32Array; held: Uint8Array | Int32Array }[],
    /**
     * Adds a note to one of the two lists. The entry is defined, not pushed:
     * some tests here plant things at the indices of Array.prototype, and
     * the notes must not go through what they planted.
     */
    put<T>(list: T[], value: T): void {
        Object.defineProperty(list, list.length, { value, writable: true, enumerable: true, configurable: true })
    },
    /**
     * While this is a list, the bytes of every row that the library asks
     * for are given to it behind a proxy that counts the reads of each
     * byte, and the counts are put in the list.
     */
    reads: undefined as number[][] | undefined,
}))

vi.mock("../../src/rows.ts", async (original) => {
    const rows = await original<typeof import("../../src/rows.ts")>()
    const { counted } = await import("../counted.ts")
    return {
        ...rows,
        rowBytes: (...args: Parameters<typeof rows.rowBytes>) => {
            const bytes = rows.rowBytes(...args)
            if (noted.reads === undefined) return bytes
            const { proxy, reads } = counted(bytes)
            noted.put(noted.reads, reads)
            return proxy
        },
        mulAdd: (...args: Parameters<typeof rows.mulAdd>) => {
            noted.put(noted.work, `mulAdd ${args[0].length} words`)
            rows.mulAdd(...args)
        },
        diffMul: (...args: Parameters<typeof rows.diffMul>) => {
            noted.put(noted.work, `diffMul ${args[0].length} words`)
            rows.diffMul(...args)
        },
        anyBit: (row: Int32Array) => {
            noted.put(noted.work, `anyBit ${row.length} words`)
            return rows.anyBit(row)
        },
    }
})

vi.mock("../../src/field.ts", async (original) => {
    const field = await original<typeof import("../../src/field.ts")>()
    return {
        ...field,
        invert: (...args: Parameters<typeof field.invert>) => {
            noted.put(noted.work, "invert")
            return field.invert(...args)
        },
    }
})

vi.mock("../../src/sha256.ts", async (original) => {
    const module = await original<typeof import("../../src/sha256.ts")>()
    return {
        sha256: (message: Uint8Array) => {
            noted.put(noted.work, `sha256 ${message.length} bytes`)
            return module.sha256(message)
        },
    }
})

vi.mock("../../src/hmac.ts", async (original) => {
    const module = await original<typeof import("../../src/hmac.ts")>()
    return {
        hmacSha256: (key: Uint8Array, message: Uint8Array) => {
            noted.put(noted.work, `hmac ${key.length} + ${message.length} bytes`)
            return module.hmacSha256(key, message)
        },
    }
})

vi.mock("../../src/bytes.ts", async (original) => {
    const bytes = await original<typeof import("../../src/bytes.ts")>()
    return {
        ...bytes,
        differ: (...args: Parameters<typeof bytes.differ>) => {
            noted.put(noted.work, `differ ${args[2]} bytes`)
            return bytes.differ(...args)
        },
        wipe: (memory: Memory) => {
            noted.put(noted.wiped, { memory, held: memory.slice() })
            bytes.wipe(memory)
        },
    }
})

// What was noted while this file's imports loaded, before any test. The
// library is the first of them.
const atLoad = noted.work.slice()

beforeEach(() => {
    noted.work.length = 0
    noted.wiped.length = 0
})

describe("loading the library", () => {
    it("works out the inverse of each of the 255 elements that are not zero, once", () => {
        expect(atLoad.slice(0, 255)).toEqual(new Array(255).fill("invert"))
        expect(count(atLoad, "invert")).toBe(255)
        // The rest is the test's own samples, which are built with the
        // library's function for a share's check.
        expect(count(atLoad, "sha256")).toBe(atLoad.length - 255)
    })
})

/** What a call did: its work, in order, and what it threw, if anything. */
function workOf(fn: () => unknown): { work: string[]; code: string | undefined } {
    noted.work.length = 0
    let code: string | undefined
    try {
        fn()
    } catch (error) {
        code = (error as SecretsError).code
    }
    return { work: noted.work.slice(), code }
}

function count(work: readonly string[], start: string): number {
    return work.filter((entry) => entry.startsWith(start)).length
}

const SET_ID = bytesFromHex("000000a1b2c3d4")

/**
 * Shares of any payload, on polynomials of any degree: what split() makes,
 * and what it would never make. `coefficient(m, j)` is a_m of payload byte j.
 */
function sharesOf(
    payload: Uint8Array,
    ids: readonly number[],
    degree: number,
    shown = 0,
    coefficient: (m: number, j: number) => number = (m, j) => (m * 89 + j * 151 + 7) & 255,
): string[] {
    const multiply = (a: number, b: number): number => {
        let product = 0
        for (let bit = 0; bit < 8; bit++) {
            if ((b >> bit) & 1) product ^= a << bit
        }
        for (let bit = 14; bit >= 8; bit--) {
            if ((product >> bit) & 1) product ^= 0x11d << (bit - 8)
        }
        return product
    }
    return ids.map((id) => {
        const data = payload.map((byte, j) => {
            let value = 0
            for (let m = degree; m >= 1; m--) value = multiply(value ^ coefficient(m, j), id)
            return value ^ byte
        })
        return hex(build(shown, id, SET_ID, data))
    })
}

/** A payload as split() builds it, with a correct tag. */
function payloadOf(secret: Uint8Array, threshold: number, length: number, shown = 0): Uint8Array {
    const payload = new Uint8Array(length)
    payload.set(bytesFromHex("0f1e2d3c4b5a69"), 7)
    payload[14] = threshold
    payload.set(secret, 15)
    payload[15 + secret.length] = 0x80
    payload.set(tagOf(shown, SET_ID, payload).subarray(0, 7))
    return payload
}

/** The same payload with something in it changed, and the tag made again or not. */
function changed(payload: Uint8Array, change: (bytes: Uint8Array) => void, retag = true): Uint8Array {
    const copy = payload.slice()
    change(copy)
    if (retag) copy.set(tagOf(0, SET_ID, copy).subarray(0, 7))
    return copy
}

/** Changes to a payload: one byte set, or one bit of one byte flipped. */
const set =
    (at: number, value: number) =>
    (bytes: Uint8Array): void => {
        bytes[at] = value
    }
const flip =
    (at: number, bit: number) =>
    (bytes: Uint8Array): void => {
        bytes[at] = (bytes[at] as number) ^ bit
    }

describe("combining", () => {
    const IDS = [3, 7, 20, 21, 100, 255]
    const LENGTH = 48
    const secret = bytesFromHex("00112233445566778899aabbccddeeff0102")
    const good = payloadOf(secret, 3, LENGTH)

    it("does the work the specification counts: k(k-1)/2 row steps, k-1 more for the value, and one tag", () => {
        for (const k of [2, 3, 6]) {
            const shares = sharesOf(payloadOf(secret, 2, LENGTH), IDS.slice(0, k), 1)
            const { work, code } = workOf(() => combine(shares))
            expect(code).toBeUndefined()
            const words = LENGTH / 4
            expect(count(work, `diffMul ${words} words`)).toBe((k * (k - 1)) / 2)
            // No inversion: the divisors are differences of ids, and their
            // inverses were worked out when the module loaded.
            expect(count(work, "invert")).toBe(0)
            expect(count(work, `mulAdd ${words} words`)).toBe(k - 1)
            expect(count(work, `anyBit ${words} words`)).toBe(k - 1)
            // The tag: an HMAC under the 7-byte key, of the label (20 bytes),
            // the version, the shown threshold, the set id and the payload
            // from its threshold byte on.
            expect(count(work, `hmac 7 + ${20 + 2 + 4 + LENGTH - 14} bytes`)).toBe(1)
            expect(count(work, "hmac")).toBe(1)
            // One hash for each share's check, and two inside the HMAC.
            expect(count(work, `sha256 ${19 + HEADER + LENGTH} bytes`)).toBe(k)
            expect(count(work, "sha256")).toBe(k + 2)
            // Each share's check (4 bytes) and set id (4 bytes), and the tag (7 bytes).
            expect(count(work, "differ 4 bytes")).toBe(2 * k)
            expect(count(work, "differ 7 bytes")).toBe(1)
            expect(count(work, "differ")).toBe(2 * k + 1)
            expect(work.length).toBe((k * (k - 1)) / 2 + 2 * (k - 1) + 1 + (k + 2) + 2 * k + 1)
        }
    })

    it("does the same work for every threshold", () => {
        const works = [1, 2, 3, 4, 5].map((degree) => {
            const shares = sharesOf(payloadOf(secret, degree + 1, LENGTH), IDS, degree)
            const { work, code } = workOf(() => combine(shares))
            expect(code, `threshold ${degree + 1}`).toBeUndefined()
            return work
        })
        for (const work of works) expect(work).toEqual(works[0])
    })

    it("does the same work for every length of secret within one padded length", () => {
        const works: string[][] = []
        for (let size = 1; size <= 32; size++) {
            const shares = sharesOf(payloadOf(new Uint8Array(size).fill(0x5a), 3, LENGTH), IDS, 2)
            const { work, code } = workOf(() => combine(shares))
            expect(code, `${size} bytes`).toBeUndefined()
            works.push(work)
        }
        for (const work of works) expect(work).toEqual(works[0])
    })

    // Every way steps 5 to 8 of section 4 can fail, alone and together.
    const REFUSED: readonly (readonly [name: string, shares: () => string[]])[] = [
        ["too few shares of a higher threshold", () => sharesOf(payloadOf(secret, 7, LENGTH), IDS, 6)],
        ["a wrong tag, first byte", () => sharesOf(changed(good, flip(0, 1), false), IDS, 2)],
        ["a wrong tag, last byte", () => sharesOf(changed(good, flip(6, 0x80), false), IDS, 2)],
        ["a wrong key", () => sharesOf(changed(good, flip(7, 1), false), IDS, 2)],
        ["a changed secret", () => sharesOf(changed(good, flip(20, 1), false), IDS, 2)],
        ["a threshold of 0", () => sharesOf(changed(good, set(14, 0)), IDS, 2)],
        ["a threshold of 1", () => sharesOf(changed(good, set(14, 1)), IDS, 2)],
        ["a threshold above the number of shares", () => sharesOf(changed(good, set(14, 7)), IDS, 2)],
        ["a threshold of 255", () => sharesOf(changed(good, set(14, 255)), IDS, 2)],
        ["a threshold below the degree of the curve", () => sharesOf(changed(good, set(14, 2)), IDS, 2)],
        ["a shown threshold that is another", () => sharesOf(payloadOf(secret, 3, LENGTH, 4), IDS, 2, 4)],
        [
            "no 0x80 marker",
            () =>
                sharesOf(
                    changed(good, (p) => {
                        p.fill(0, 15)
                    }),
                    IDS,
                    2,
                ),
        ],
        ["a marker that is not 0x80", () => sharesOf(changed(good, set(15 + secret.length, 0x40)), IDS, 2)],
        ["an empty secret", () => sharesOf(payloadOf(new Uint8Array(0), 3, LENGTH), IDS, 2)],
        ["one share off the curve, in its first byte", () => offCurve(0, 0)],
        ["one share off the curve, in its last byte", () => offCurve(5, LENGTH - 1)],
        ["everything wrong at once", () => sharesOf(new Uint8Array(LENGTH).fill(0xff), IDS, 5)],
        ["a payload of zeros", () => sharesOf(new Uint8Array(LENGTH), IDS, 0)],
    ]
    function offCurve(which: number, at: number): string[] {
        return sharesOf(good, IDS, 2).map((share, i) => {
            if (i !== which) return share
            const bytes = bytesFromHex(share)
            const data = bytes.slice(HEADER, bytes.length - CHECK)
            data[at] = (data[at] as number) ^ 0x21
            return hex(build(0, IDS[i] as number, SET_ID, data))
        })
    }

    it("does the same work whether the shares are accepted or refused, and whatever is wrong with them", () => {
        const right = sharesOf(good, IDS, 2)
        const accepted = workOf(() => combine(right))
        expect(accepted.code).toBeUndefined()
        expect(accepted.work.length).toBe(15 + 2 * 5 + 1 + 8 + 12 + 1)
        for (const [name, shares] of REFUSED) {
            const wrong = shares()
            const refused = workOf(() => combine(wrong))
            expect(refused.code, name).toBe("ERR_COMBINE_FAILED")
            expect(refused.work, name).toEqual(accepted.work)
        }
    })

    // The tests above note what each operation was asked to do. This one
    // counts what the decision itself read of the payload: a scan for the
    // end of the secret that left out bytes, a last zero byte for example,
    // would give the same results and the same notes.
    it("reads every byte of the payload from the secret's first on, once, whatever the payload holds", () => {
        /** How often each byte of the payload was read by its index. */
        const readsOf = (fn: () => unknown): { reads: number[]; code: string | undefined } => {
            noted.reads = []
            try {
                const { code } = workOf(fn)
                expect(noted.reads.length).toBe(1)
                return { reads: noted.reads[0] as number[], code }
            } finally {
                noted.reads = undefined
            }
        }
        // The 7 bytes of the tag are compared, the key is not read by its
        // index, the threshold is read once, and then every byte to the end.
        const expected = [...new Array<number>(7).fill(1), ...new Array<number>(7).fill(0), 1]
        while (expected.length !== LENGTH) expected.push(1)

        for (let size = 1; size <= LENGTH - 16; size++) {
            for (const fill of [0x00, 0x5a, 0x80, 0xff]) {
                const shares = sharesOf(payloadOf(new Uint8Array(size).fill(fill), 3, LENGTH), IDS, 2)
                const { reads, code } = readsOf(() => combine(shares))
                expect(code, `${size} bytes of ${fill}`).toBeUndefined()
                expect(reads, `${size} bytes of ${fill}`).toEqual(expected)
            }
        }
        for (const [name, shares] of REFUSED) {
            const wrong = shares()
            const { reads, code } = readsOf(() => combine(wrong))
            expect(code, name).toBe("ERR_COMBINE_FAILED")
            expect(reads, name).toEqual(expected)
        }
        // A payload whose last byte is not zero, and one that ends in 0x80.
        for (const last of [0x01, 0x80, 0xff]) {
            const shares = sharesOf(changed(good, set(LENGTH - 1, last)), IDS, 2)
            expect(readsOf(() => combine(shares)).reads, `a last byte of ${last}`).toEqual(expected)
        }
    })

    it("does the same work in newShare up to the decision, and only then makes the share's check", () => {
        const right = sharesOf(good, IDS, 2)
        const accepted = workOf(() => newShare(9, right))
        expect(accepted.code).toBeUndefined()
        // The value at the new id is worked out before the decision.
        expect(count(accepted.work, "mulAdd")).toBe(2 * 5)
        const check = `sha256 ${19 + HEADER + LENGTH} bytes`
        expect(accepted.work[accepted.work.length - 1]).toBe(check)
        const before = accepted.work.slice(0, -1)
        for (const [name, shares] of REFUSED) {
            const wrong = shares()
            const refused = workOf(() => newShare(9, wrong))
            expect(refused.code, name).toBe("ERR_COMBINE_FAILED")
            expect(refused.work, name).toEqual(before)
        }
        // And for every threshold, and for an id that is one of the set's.
        for (const degree of [1, 3, 5]) {
            const shares = sharesOf(payloadOf(secret, degree + 1, LENGTH), IDS, degree)
            expect(workOf(() => newShare(9, shares)).work, `threshold ${degree + 1}`).toEqual(accepted.work)
            expect(workOf(() => newShare(20, shares)).work, `threshold ${degree + 1}`).toEqual(accepted.work)
        }
    })

    it("does work that depends on the number of different shares and their length, and on nothing else", () => {
        const lists = {
            base: sharesOf(good, IDS, 2),
            otherIds: sharesOf(good, [255, 1, 2, 9, 8, 77], 2),
            fewer: sharesOf(good, IDS.slice(0, 5), 2),
            longer: sharesOf(payloadOf(secret, 3, 64), IDS, 2),
        }
        const base = workOf(() => combine(lists.base)).work
        // Other ids, in another order: the same.
        expect(workOf(() => combine(lists.otherIds)).work).toEqual(base)
        // One share fewer, or 16 bytes more: not the same.
        expect(workOf(() => combine(lists.fewer)).work.length).toBeLessThan(base.length)
        const longer = workOf(() => combine(lists.longer)).work
        expect(longer.length).toBe(base.length)
        expect(longer).not.toEqual(base)
        expect(count(longer, "diffMul 16 words")).toBe(15)
    })
})

describe("working memory", () => {
    const secret = bytesFromHex("746f702073656372657421")
    const describe_ = (): string[] => noted.wiped.map(({ memory }) => `${memory.constructor.name} ${memory.length}`)
    const holding = (wanted: string): number =>
        noted.wiped.filter(({ held }) => held instanceof Uint8Array && hex(held).includes(wanted)).length
    const allZero = (): boolean => noted.wiped.every(({ memory }) => memory.every((value) => value === 0))

    // What one SHA-256 wipes: the padded message, the 64 words of its
    // schedule and the 8 of its state.
    const sha = (bytes: number): string[] => [
        `Uint8Array ${64 * Math.ceil((bytes + 9) / 64)}`,
        "Int32Array 64",
        "Int32Array 8",
    ]
    // What one HMAC of a message wipes, and what making a tag wipes after it.
    const tag = (payload: number): string[] => {
        const message = 20 + 2 + 4 + payload - 14
        return [
            ...sha(64 + message),
            ...sha(64 + 32),
            "Uint8Array 64",
            `Uint8Array ${64 + message}`,
            "Uint8Array 96",
            "Uint8Array 32",
            `Uint8Array ${message}`,
        ]
    }

    it("is wiped when split returns: the set id and key, the payload, the tag and every coefficient", () => {
        const random = Uint8Array.from({ length: 11 + 2 * 32 }, (_, i) => i + 1)
        const shares = withRandomBytes(random, () => split(secret, { shares: 4, threshold: 3 }))
        expect(shares.length).toBe(4)
        expect(describe_()).toEqual([
            ...tag(32),
            // The check of each of the 4 shares.
            ...sha(19 + 7 + 32),
            ...sha(19 + 7 + 32),
            ...sha(19 + 7 + 32),
            ...sha(19 + 7 + 32),
            // The copy of the secret, the set id and the key, the payload,
            // the tag, the stream of coefficients, its two rows, and the
            // payload as a row.
            "Uint8Array 11",
            "Uint8Array 11",
            "Uint8Array 32",
            "Uint8Array 32",
            "Uint8Array 64",
            "Int32Array 8",
            "Int32Array 8",
            "Int32Array 8",
        ])
        expect(allZero()).toBe(true)
        // The secret was in the library's copy of it, in the payload, in
        // the message of the tag and in the HMAC's copy of that. The
        // caller's own array is not touched.
        expect(noted.wiped.filter(({ held }) => hex(held as Uint8Array) === hex(secret)).length).toBe(1)
        expect(holding(hex(secret))).toBeGreaterThanOrEqual(4)
        expect(holding(hex(random.subarray(4, 11)))).toBeGreaterThanOrEqual(2)
        expect(holding(hex(random.subarray(11)))).toBe(1)
        expect(hex(secret)).toBe("746f702073656372657421")
    })

    it("is wiped when split throws after it has begun", () => {
        let calls = 0
        const thrown = withRandomSource(
            (target) => {
                calls++
                if (calls === 2) throw new Error("the source failed")
                target.fill(9)
            },
            () => thrownBy(() => split(secret, { shares: 4, threshold: 3 })),
        )
        expect((thrown as Error).message).toBe("the source failed")
        expect(describe_()).toEqual([...tag(32), "Uint8Array 11", "Uint8Array 11", "Uint8Array 32", "Uint8Array 32"])
        expect(allZero()).toBe(true)
        expect(holding(hex(secret))).toBeGreaterThanOrEqual(4)
    })

    it("is wiped when split refuses its options or its random source: by then it has its copy of the secret", () => {
        // The secret is copied before the options are read (section 6.1).
        expect((thrownBy(() => split(secret, { shares: 1, threshold: 3 })) as SecretsError).code).toBe("ERR_ARGUMENT")
        expect(describe_()).toEqual(["Uint8Array 11"])
        expect(hex(noted.wiped[0]?.held as Uint8Array)).toBe(hex(secret))
        expect(allZero()).toBe(true)

        noted.wiped.length = 0
        expect((thrownBy(() => split(secret, undefined as never)) as SecretsError).code).toBe("ERR_ARGUMENT")
        expect(describe_()).toEqual(["Uint8Array 11"])
        expect(allZero()).toBe(true)

        // A source that fills nothing: the copy, and the 11 bytes it left.
        noted.wiped.length = 0
        const thrown = withRandomSource(
            () => {},
            () => thrownBy(() => split(secret, { shares: 4, threshold: 3 })),
        )
        expect((thrown as SecretsError).code).toBe("ERR_NO_RANDOM")
        expect(describe_()).toEqual(["Uint8Array 11", "Uint8Array 11"])
        expect(hex(noted.wiped[0]?.held as Uint8Array)).toBe(hex(secret))
        expect(allZero()).toBe(true)
    })

    it("is not needed when split refuses the secret itself: nothing was copied", () => {
        const good = { shares: 4, threshold: 3 }
        // One byte more than the longest secret there can be, whatever padTo is.
        for (const refused of [new Uint8Array(0), new Uint8Array(65_521), "746f70" as unknown as Uint8Array]) {
            expect((thrownBy(() => split(refused, good)) as SecretsError).code).toBe("ERR_ARGUMENT")
            expect((thrownBy(() => split(refused, { ...good, padTo: 1 })) as SecretsError).code).toBe("ERR_ARGUMENT")
        }
        expect(describe_()).toEqual([])
    })

    const shares = withRandomSource(
        (target) => {
            target.fill(0x3c)
        },
        () => split(secret, { shares: 4, threshold: 3, labels: false }),
    )
    const rows = ["Int32Array 8", "Int32Array 8", "Int32Array 8"]

    it("is wiped when combine returns: every row, the payload and the tag", () => {
        noted.wiped.length = 0
        const recovered = combine(shares.slice(1))
        expect(describe_()).toEqual([
            ...sha(19 + 7 + 32),
            ...sha(19 + 7 + 32),
            ...sha(19 + 7 + 32),
            ...tag(32),
            // A row for each share, the payload, and the tag.
            ...rows,
            "Int32Array 8",
            "Uint8Array 32",
        ])
        expect(allZero()).toBe(true)
        expect(holding(hex(secret))).toBeGreaterThanOrEqual(3)
        // What is returned is a copy, and is not wiped.
        expect(hex(recovered)).toBe(hex(secret))
    })

    it("is wiped the same when combine refuses the shares", () => {
        noted.wiped.length = 0
        expect((thrownBy(() => combine(shares.slice(2))) as SecretsError).code).toBe("ERR_COMBINE_FAILED")
        expect(describe_()).toEqual([
            ...sha(19 + 7 + 32),
            ...sha(19 + 7 + 32),
            ...tag(32),
            "Int32Array 8",
            "Int32Array 8",
            "Int32Array 8",
            "Uint8Array 32",
        ])
        expect(allZero()).toBe(true)
    })

    it("is wiped when newShare returns or refuses: the rows, the payload, the new share's data and the tag", () => {
        noted.wiped.length = 0
        expect(newShare(1, shares.slice(1), { labels: false })).toBe(shares[0])
        const wiped = [...sha(19 + 7 + 32), ...sha(19 + 7 + 32), ...sha(19 + 7 + 32), ...tag(32)]
        const atTheEnd = [...rows, "Int32Array 8", "Int32Array 8", "Uint8Array 32"]
        expect(describe_()).toEqual([...wiped, ...sha(19 + 7 + 32), ...atTheEnd])
        expect(allZero()).toBe(true)

        const altered = shares.slice(1).map((share, i) => {
            if (i !== 0) return share
            const bytes = bytesFromHex(share)
            const data = bytes.slice(HEADER, bytes.length - CHECK)
            data[3] = (data[3] as number) ^ 1
            return hex(build(0, 2, bytes, data))
        })
        noted.wiped.length = 0
        expect((thrownBy(() => newShare(1, altered)) as SecretsError).code).toBe("ERR_COMBINE_FAILED")
        expect(describe_()).toEqual([...wiped, ...atTheEnd])
        expect(allZero()).toBe(true)
    })

    // The library keeps a list of what it has to wipe. If that list were
    // built with push(), a setter planted at an index of Array.prototype
    // would be handed each buffer, and one that drops what it is given
    // would leave nothing to wipe (src/lists.ts).
    describe.each(ENTRY_PLACES)("with the indices 0 to 4 of %s planted", (_place, target) => {
        it.each(ENTRY_PLANTS)("is wiped as it is without: %s", (_plant, plant) => {
            const random = Uint8Array.from({ length: 11 + 2 * 32 }, (_, i) => i + 1)
            const three = shares.slice(1)
            const two = shares.slice(2)
            const calls: (() => unknown)[] = [
                () => withRandomBytes(random, () => split(secret, { shares: 4, threshold: 3 })),
                () => combine(three),
                () => thrownBy(() => combine(two)),
                () => newShare(1, three),
                () => thrownBy(() => newShare(1, two)),
            ]
            const wipedBy = (call: () => unknown, around: (call: () => unknown) => unknown) => {
                noted.wiped.length = 0
                around(call)
                return { wiped: describe_(), zero: allZero(), heldTheSecret: holding(hex(secret)) }
            }
            // split and a combine that is accepted work on the secret itself.
            // One that is refused has too few shares to have had it.
            expect(calls.slice(0, 3).map((call) => wipedBy(call, (plain) => plain()).heldTheSecret >= 3)).toEqual([
                true,
                true,
                false,
            ])
            const touched: Touched = { given: 0, asked: 0 }
            const planted = (call: () => unknown): unknown => withEntries(target, 5, () => plant(touched), call)
            for (const call of calls) {
                const without = wipedBy(call, (plain) => plain())
                expect(without.wiped.length).toBeGreaterThan(5)
                expect(without.zero).toBe(true)
                expect(wipedBy(call, planted)).toEqual(without)
            }
            expect(touched).toEqual({ given: 0, asked: 0 })
        })
    })

    it("is wiped inside HMAC when the key is longer than a block, and so is hashed first", () => {
        noted.wiped.length = 0
        const mac = hmacSha256(new Uint8Array(65).fill(0xaa), Uint8Array.of(1, 2, 3))
        expect(describe_()).toEqual([
            // The hash of the key and the hashed key, the two hashes of
            // HMAC, and then the key's block, the two messages and the
            // inner digest.
            ...sha(65),
            "Uint8Array 32",
            ...sha(64 + 3),
            ...sha(64 + 32),
            "Uint8Array 64",
            "Uint8Array 67",
            "Uint8Array 96",
            "Uint8Array 32",
        ])
        expect(allZero()).toBe(true)
        expect(holding("aa".repeat(64))).toBe(1)
        // What is returned is not wiped.
        expect(mac.some((byte) => byte !== 0)).toBe(true)
    })

    it("is not needed when combine refuses the list or a share: nothing secret was worked out", () => {
        noted.wiped.length = 0
        thrownBy(() => combine([]))
        thrownBy(() => combine(["zz"]))
        expect(describe_()).toEqual([])
        // One share that is read, and then too few: only the hash of its check.
        thrownBy(() => combine([shares[0] as string]))
        expect(describe_()).toEqual(sha(19 + 7 + 32))
    })
})
