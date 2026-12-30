import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import {
    bytesToHex,
    bytesToShare,
    combine,
    hexToBytes,
    inspect,
    newShare,
    normalizeShare,
    SecretsError,
    shareToBytes,
    split,
} from "../src/index.ts"
import { withRandomBytes, withRandomSource } from "./conformance/random.ts"
import { ITERATOR_PLACES, nothing, one as oneValue, thrownBy, withIterator, withProperty } from "./planted.ts"
import { bytesFromHex, hex, THREE_OF_FIVE, TWO_OF_THREE } from "./samples.ts"

// Specification section 6.1, "Hostile callers in the same program": what
// the library reads of its arguments, how often, and what it does not pick
// up from prototypes.

type Options = Parameters<typeof split>[1]

const [one, two, three] = TWO_OF_THREE.result as [string, string, string]
const label1 = TWO_OF_THREE.labelled[0] as string
const secret = bytesFromHex(TWO_OF_THREE.secret)
const random = bytesFromHex(TWO_OF_THREE.random)
const split23 = (options: object): string[] =>
    withRandomBytes(random, () => split(secret, { shares: 3, threshold: 2, ...options } as Options))

/** A proxy of `target` that notes every property that is read from it. */
function watched<T extends object>(target: T): { proxy: T; reads: string[] } {
    const reads: string[] = []
    const proxy = new Proxy(target, {
        get(inner, key, receiver) {
            if (typeof key === "string") reads.push(key)
            return Reflect.get(inner, key, receiver) as unknown
        },
    })
    return { proxy, reads }
}

describe("options", () => {
    it("are read once each", () => {
        const { proxy, reads } = watched({ shares: 3, threshold: 2, padTo: 16, showThreshold: false, labels: true })
        expect(withRandomBytes(random, () => split(secret, proxy))).toEqual(TWO_OF_THREE.labelled)
        expect(reads.slice().sort()).toEqual(["labels", "padTo", "shares", "showThreshold", "threshold"])

        const labels = watched({ labels: false })
        expect(newShare(3, [one, two], labels.proxy)).toBe(three)
        expect(normalizeShare(label1, labels.proxy)).toBe(one)
        expect(bytesToShare(bytesFromHex(one), labels.proxy)).toBe(one)
        expect(labels.reads).toEqual(["labels", "labels", "labels"])
    })

    it("are read once each when they change every time they are read", () => {
        let thresholdReads = 0
        let labelsReads = 0
        const options = {
            shares: 3,
            // 2 the first time, and 3 after that.
            get threshold() {
                thresholdReads++
                return thresholdReads === 1 ? 2 : 3
            },
            // true the first time, and false after that.
            get labels() {
                labelsReads++
                return labelsReads === 1
            },
        }
        expect(withRandomBytes(random, () => split(secret, options))).toEqual(TWO_OF_THREE.labelled)
        expect([thresholdReads, labelsReads]).toEqual([1, 1])
    })

    it("are not taken from the prototype of the options", () => {
        const inherited = Object.create({ padTo: 1, labels: false, showThreshold: true }) as Options
        inherited.shares = 3
        inherited.threshold = 2
        expect(withRandomBytes(random, () => split(secret, inherited))).toEqual(TWO_OF_THREE.labelled)
        const numbers = Object.create({ shares: 3, threshold: 2 }) as Options
        expect((thrownBy(() => split(secret, numbers)) as SecretsError).code).toBe("ERR_ARGUMENT")
        const labels = Object.create({ labels: false }) as { labels?: boolean }
        expect(newShare(3, [one, two], labels)).toBe(TWO_OF_THREE.labelled[2])
        expect(normalizeShare(one, labels)).toBe(label1)
        expect(bytesToShare(bytesFromHex(one), labels)).toBe(label1)
    })

    it.each([
        ["padTo", 1],
        ["labels", false],
        ["showThreshold", true],
        ["shares", 2],
        ["threshold", 3],
    ])("are not taken from a %s planted on Object.prototype", (name, value) => {
        const made = withProperty(Object.prototype, name, { value, writable: true }, () => [
            split23({}),
            newShare(3, [one, two]),
            newShare(3, [one, two], {}),
            normalizeShare(one),
            normalizeShare(one, {}),
            bytesToShare(bytesFromHex(one)),
            bytesToShare(bytesFromHex(one), {}),
        ])
        expect(made).toEqual([
            TWO_OF_THREE.labelled,
            TWO_OF_THREE.labelled[2],
            TWO_OF_THREE.labelled[2],
            label1,
            label1,
            label1,
            label1,
        ])
    })

    it("are not read through a getter planted on Object.prototype", () => {
        let calls = 0
        const get = (): boolean => {
            calls++
            return false
        }
        const made = withProperty(Object.prototype, "labels", { get }, () => [split23({}), normalizeShare(one, {})])
        expect(made).toEqual([TWO_OF_THREE.labelled, label1])
        expect(calls).toBe(0)
    })

    it("pass on what a getter of the caller's own throws, unchanged", () => {
        const mine = new RangeError("mine")
        const options = {
            shares: 3,
            get threshold(): number {
                throw mine
            },
        }
        expect(thrownBy(() => split(secret, options))).toBe(mine)
        const labels = {
            get labels(): boolean {
                throw mine
            },
        }
        expect(thrownBy(() => newShare(3, [one, two], labels))).toBe(mine)
        const { proxy, revoke } = Proxy.revocable({ shares: 3, threshold: 2 }, {})
        revoke()
        expect(thrownBy(() => split(secret, proxy))).toBeInstanceOf(TypeError)
    })
})

describe("a list of shares", () => {
    it("is read by its length, once, and then each entry once, in order", () => {
        for (const call of [
            (list: string[]) => hex(combine(list)),
            (list: string[]) => newShare(3, list, { labels: false }),
        ]) {
            const { proxy, reads } = watched([one, two, one])
            call(proxy)
            expect(reads).toEqual(["length", "0", "1", "2"])
        }
    })

    it("has every entry copied before any is examined", () => {
        const list = ["not a share", two, three]
        let read = 0
        Object.defineProperty(list, 2, {
            get() {
                read++
                return three
            },
        })
        expect(thrownBy(() => combine(list))).toMatchObject({ code: "ERR_SHARE_FORMAT", index: 0 })
        expect(read).toBe(1)
    })

    it("is as long as it was when its length was read, whatever its entries do", () => {
        const growing: string[] = [one, two]
        Object.defineProperty(growing, 0, {
            get() {
                growing.push("not a share")
                return one
            },
        })
        expect(hex(combine(growing))).toBe(TWO_OF_THREE.secret)
        expect(growing.length).toBe(3)

        const shrinking: string[] = [one, two]
        Object.defineProperty(shrinking, 0, {
            get() {
                shrinking.length = 1
                return one
            },
        })
        // The second entry is gone by the time it is read: it is not a string.
        expect(thrownBy(() => combine(shrinking))).toMatchObject({ code: "ERR_SHARE_FORMAT", index: 1 })
    })

    it("is not read through its iterator", () => {
        const other: string[] = [one, two]
        Object.defineProperty(other, Symbol.iterator, {
            value: function* () {
                yield THREE_OF_FIVE.result[0]
                yield THREE_OF_FIVE.result[1]
                yield THREE_OF_FIVE.result[2]
            },
        })
        expect(hex(combine(other))).toBe(TWO_OF_THREE.secret)
        const endless: string[] = [one, two]
        Object.defineProperty(endless, Symbol.iterator, {
            value: function* () {
                for (;;) yield one
            },
        })
        expect(hex(combine(endless))).toBe(TWO_OF_THREE.secret)
        expect(newShare(3, endless, { labels: false })).toBe(three)
    })

    it("has no entry where it has a hole, whatever Array.prototype has at that position", () => {
        // biome-ignore lint/suspicious/noSparseArray: the hole is the point
        const holed = [one, , two] as string[]
        const thrown = withProperty(Array.prototype, "1", { value: three, writable: true }, () => [
            thrownBy(() => combine(holed)),
            thrownBy(() => newShare(4, holed)),
        ])
        expect(thrown[0]).toMatchObject({ code: "ERR_SHARE_FORMAT", index: 1 })
        expect(thrown[1]).toMatchObject({ code: "ERR_SHARE_FORMAT", index: 1 })
        const inherited = withProperty(Object.prototype, "1", { value: two, writable: true }, () =>
            // biome-ignore lint/suspicious/noSparseArray: the hole is the point
            thrownBy(() => combine([one, ,] as string[])),
        )
        expect(inherited).toMatchObject({ code: "ERR_SHARE_FORMAT", index: 1 })
    })

    it("may be an array of another kind, as long as it is an array", () => {
        class List extends Array<string> {}
        expect(hex(combine(List.of(one, two)))).toBe(TWO_OF_THREE.secret)
        expect(hex(combine(Object.freeze([one, two])))).toBe(TWO_OF_THREE.secret)
        expect(hex(combine(new Proxy([one, two], {})))).toBe(TWO_OF_THREE.secret)
    })

    it("passes on what the caller's own object throws, unchanged", () => {
        const mine = new RangeError("mine")
        const list = [one, two]
        Object.defineProperty(list, 1, {
            get() {
                throw mine
            },
        })
        expect(thrownBy(() => combine(list))).toBe(mine)
        expect(thrownBy(() => newShare(3, list))).toBe(mine)
        const { proxy, revoke } = Proxy.revocable([one, two], {})
        revoke()
        expect(thrownBy(() => combine(proxy))).toBeInstanceOf(TypeError)
    })

    it("is refused at once when it claims a length in the millions", () => {
        const list = new Proxy([one, two], {
            get: (target, key) => (key === "length" ? 4_000_000_000 : Reflect.get(target, key)),
        })
        expect(thrownBy(() => combine(list))).toMatchObject({ code: "ERR_ARGUMENT" })
    })
})

describe("an array of bytes", () => {
    // A subclass whose every method and property lies or throws. The library
    // reads the array's own length and bytes, and nothing else.
    class Hostile extends Uint8Array {
        override get length(): number {
            return 1
        }
        override get byteLength(): number {
            return 1
        }
        override set(): void {
            throw new Error("set")
        }
        override subarray(): never {
            throw new Error("subarray")
        }
        override slice(): never {
            throw new Error("slice")
        }
        override fill(): never {
            throw new Error("fill")
        }
        override [Symbol.iterator](): never {
            throw new Error("iterator")
        }
        static get [Symbol.species](): never {
            throw new Error("species")
        }
    }

    it("is read at its true length and by its own bytes when it is of a hostile subclass", () => {
        const mine = Hostile.from(secret) as unknown as Uint8Array
        expect(bytesToHex(mine)).toBe(TWO_OF_THREE.secret)
        expect(withRandomBytes(random, () => split(mine, { shares: 3, threshold: 2 }))).toEqual(TWO_OF_THREE.labelled)
        expect(bytesToShare(Hostile.from(bytesFromHex(one)) as unknown as Uint8Array)).toBe(label1)
    })

    it("is read at its true length when it has a length property of its own", () => {
        const mine = secret.slice()
        Object.defineProperty(mine, "length", { value: 2 })
        expect(bytesToHex(mine)).toBe(TWO_OF_THREE.secret)
        expect(withRandomBytes(random, () => split(mine, { shares: 3, threshold: 2 }))).toEqual(TWO_OF_THREE.labelled)
        const share = bytesFromHex(one)
        Object.defineProperty(share, "length", { value: 70_000 })
        expect(bytesToShare(share)).toBe(label1)
    })

    it("may be over shared memory", () => {
        if (typeof SharedArrayBuffer === "undefined") return
        const mine = new Uint8Array(new SharedArrayBuffer(16))
        mine.set(secret)
        expect(bytesToHex(mine)).toBe(TWO_OF_THREE.secret)
        expect(withRandomBytes(random, () => split(mine, { shares: 3, threshold: 2 }))).toEqual(TWO_OF_THREE.labelled)
        const share = new Uint8Array(new SharedArrayBuffer(43))
        share.set(bytesFromHex(one))
        expect(bytesToShare(share)).toBe(label1)
    })

    it("may be over a buffer that can be resized, and is taken at the size it has", () => {
        type Resizable = ArrayBuffer & { resize(length: number): void }
        const Buffer = ArrayBuffer as unknown as new (length: number, options: { maxByteLength: number }) => Resizable
        const buffer = new Buffer(16, { maxByteLength: 64 })
        if (typeof buffer.resize !== "function") return
        const mine = new Uint8Array(buffer)
        mine.set(secret)
        expect(withRandomBytes(random, () => split(mine, { shares: 3, threshold: 2 }))).toEqual(TWO_OF_THREE.labelled)
        buffer.resize(4)
        expect(bytesToHex(mine)).toBe("00010203")
        buffer.resize(0)
        expect(bytesToHex(mine)).toBe("")
        expect(thrownBy(() => split(mine, { shares: 3, threshold: 2 }))).toMatchObject({
            code: "ERR_ARGUMENT",
            message: "the secret must have at least one byte",
        })
        // A view of a fixed length that the buffer no longer covers has no bytes.
        buffer.resize(16)
        const fixed = new Uint8Array(buffer, 0, 16)
        buffer.resize(8)
        expect(bytesToHex(fixed)).toBe("")
        expect(thrownBy(() => bytesToShare(fixed))).toMatchObject({ code: "ERR_SHARE_FORMAT" })
    })

    // Reading an option can run code of the caller's. split() has its own
    // copy of the secret by then, so what that code does to the array
    // changes nothing: the shares are of the secret that was given.
    it("is copied before an option is read: an option that takes the buffer away changes nothing", () => {
        const mine = secret.slice()
        const buffer = mine.buffer as ArrayBuffer & { transfer?(): ArrayBuffer }
        if (typeof buffer.transfer !== "function") return
        const options = {
            shares: 3,
            get threshold() {
                buffer.transfer?.()
                return 2
            },
        }
        expect(withRandomBytes(random, () => split(mine, options))).toEqual(TWO_OF_THREE.labelled)
        // The array was emptied, as the caller asked.
        expect(bytesToHex(mine)).toBe("")
    })

    it("is copied before an option is read: an option that makes the buffer smaller changes nothing", () => {
        type Resizable = ArrayBuffer & { resize(length: number): void }
        const Buffer = ArrayBuffer as unknown as new (length: number, options: { maxByteLength: number }) => Resizable
        const buffer = new Buffer(16, { maxByteLength: 64 })
        if (typeof buffer.resize !== "function") return
        const mine = new Uint8Array(buffer)
        mine.set(secret)
        for (const name of ["shares", "threshold", "padTo", "showThreshold", "labels"]) {
            buffer.resize(16)
            mine.set(secret)
            const options = { shares: 3, threshold: 2, padTo: 16, showThreshold: false, labels: true }
            const value = options[name as keyof typeof options]
            Object.defineProperty(options, name, {
                get() {
                    buffer.resize(4)
                    return value
                },
            })
            expect(
                withRandomBytes(random, () => split(mine, options)),
                name,
            ).toEqual(TWO_OF_THREE.labelled)
            expect(bytesToHex(mine)).toBe("00010203")
        }
    })

    it("has no bytes once its buffer was transferred away", () => {
        const mine = secret.slice()
        const buffer = mine.buffer as ArrayBuffer & { transfer?(): ArrayBuffer }
        if (typeof buffer.transfer !== "function") return
        buffer.transfer()
        expect(bytesToHex(mine)).toBe("")
        expect(thrownBy(() => split(mine, { shares: 3, threshold: 2 }))).toMatchObject({ code: "ERR_ARGUMENT" })
    })
})

describe("with an iterator planted", () => {
    // Everything the main entry point does, on fixed input. No iterator is
    // used here either: what is returned is compared after it is taken away.
    const counting = (options: Options): string[] => {
        let next = 1
        return withRandomSource(
            (target) => {
                for (let i = 0; i !== target.length; i++) target[i] = next++
            },
            () => split(secret, options),
        )
    }
    const everything = (): unknown[] => [
        split23({}),
        counting({ shares: 4, threshold: 3, labels: false, showThreshold: true, padTo: 5 }),
        combine([one, two]),
        combine([label1, three, one]),
        newShare(3, [one, two]),
        newShare(200, [two, three], { labels: false }),
        inspect(label1),
        inspect(THREE_OF_FIVE.result[0] as string),
        normalizeShare(` ${one.toUpperCase()}\n`),
        normalizeShare(label1, { labels: false }),
        shareToBytes(label1),
        bytesToShare(bytesFromHex(one)),
        hexToBytes("00C0ffee"),
        bytesToHex(secret),
        thrownBy(() => combine([one, "zz"])),
        thrownBy(() => combine([one])),
        thrownBy(() => combine(THREE_OF_FIVE.result.slice(0, 2))),
        thrownBy(() => combine([one, THREE_OF_FIVE.result[1] as string])),
        thrownBy(() => split(secret, { shares: 1, threshold: 2 })),
        thrownBy(() => newShare(0, [one, two])),
        thrownBy(() => hexToBytes("0g")),
    ]
    const described = (results: unknown[]): unknown[] =>
        results.map((result) =>
            result instanceof SecretsError
                ? { ...result, message: result.message }
                : result instanceof Uint8Array
                  ? hex(result)
                  : result,
        )

    for (const [name, target] of ITERATOR_PLACES) {
        it.each([
            ["one that gives nothing", nothing],
            ["one that gives one value", oneValue],
            [
                "one that throws",
                () => {
                    throw new Error("an iterator was asked for")
                },
            ],
        ])(`on ${name}, the results are the same: %s`, (_, iterator) => {
            const expected = described(everything())
            expect(expected.length).toBe(21)
            expect(described(withIterator(target, iterator, everything))).toEqual(expected)
        })
    }
})

describe("whatever it is given", () => {
    const anything = fc.oneof(
        fc.anything(),
        fc.string({ unit: "binary" }),
        fc.constantFrom<unknown>(one, two, label1, secret, [one, two], { shares: 3, threshold: 2 }, 3, null),
        fc.array(fc.constantFrom<unknown>(one, two, three, label1, "", 5, null, THREE_OF_FIVE.result[0]), {
            maxLength: 6,
        }),
    )
    const onlySecretsError = (fn: () => unknown): void => {
        try {
            fn()
        } catch (error) {
            expect(error).toBeInstanceOf(SecretsError)
            expect((error as SecretsError).code).toMatch(/^ERR_[A-Z_]+$/)
        }
    }

    it("the main entry point returns or throws a SecretsError, and nothing else", async () => {
        await fc.assert(
            fc.property(anything, anything, anything, (a, b, c) => {
                onlySecretsError(() => split(a as Uint8Array, b as Options))
                onlySecretsError(() => combine(a as string[]))
                onlySecretsError(() => newShare(a as number, b as string[], c as object))
                onlySecretsError(() => newShare(3, a as string[], b as object))
                onlySecretsError(() => inspect(a as string))
                onlySecretsError(() => normalizeShare(a as string, b as object))
                onlySecretsError(() => shareToBytes(a as string))
                onlySecretsError(() => bytesToShare(a as Uint8Array, b as object))
                onlySecretsError(() => hexToBytes(a as string))
                onlySecretsError(() => bytesToHex(a as Uint8Array))
            }),
            { numRuns: 300 },
        )
    })

    it("a share with arbitrary characters put into it is read as it was, or refused with its position", async () => {
        const text = fc.constantFrom(one, label1, THREE_OF_FIVE.labelled[0] as string)
        await fc.assert(
            fc.property(text, fc.nat(120), fc.string({ unit: "binary", maxLength: 3 }), (share, at, inserted) => {
                const changed = share.slice(0, at) + inserted + share.slice(at)
                try {
                    expect(normalizeShare(changed)).toBe(normalizeShare(share))
                } catch (error) {
                    if (!(error instanceof SecretsError)) throw error
                    expect(Object.keys(error)).toEqual(["code"])
                }
                try {
                    combine([two, changed])
                } catch (error) {
                    if (!(error instanceof SecretsError)) throw error
                    if (error.code !== "ERR_SHARE_MISMATCH") expect(error.index).toBe(1)
                }
            }),
            { numRuns: 500 },
        )
    })
})
