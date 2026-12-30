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
import { thrownBy } from "./planted.ts"
import { altered, hex, IGNORED } from "./samples.ts"

// Properties of the main entry point, on input that fast-check makes up
// (specification section 9). Every fc.assert() is awaited: in fast-check 5
// it returns a promise.

/** A secret, how to split it, and the shares made. */
const aSplit = fc
    .record({
        secret: fc.uint8Array({ minLength: 1, maxLength: 80 }),
        threshold: fc.integer({ min: 2, max: 6 }),
        extra: fc.integer({ min: 0, max: 4 }),
        padTo: fc.constantFrom(undefined, 1, 5, 16, 32, 100),
        showThreshold: fc.boolean(),
        labels: fc.boolean(),
    })
    .map(({ secret, threshold, extra, padTo, showThreshold, labels }) => {
        const options = { shares: threshold + extra, threshold, showThreshold, labels }
        const shares = split(secret, padTo === undefined ? options : { ...options, padTo })
        return { secret, threshold, padTo: padTo ?? 16, showThreshold, labels, shares }
    })

/** Some of the entries of a list, at least `min` of them, in an order of fast-check's choosing. */
const someOf = <T>(list: readonly T[], min: number, max = list.length): fc.Arbitrary<T[]> =>
    fc.shuffledSubarray([...list], { minLength: min, maxLength: max })

describe("for any secret and any way of splitting it", () => {
    it("any threshold of the shares, in any order, give back the secret", async () => {
        await fc.assert(
            fc.property(
                aSplit.chain((made) => fc.tuple(fc.constant(made), someOf(made.shares, made.threshold))),
                ([{ secret, shares }, chosen]) => {
                    expect(hex(combine(chosen))).toBe(hex(secret))
                    expect(hex(combine([...chosen, ...chosen].reverse()))).toBe(hex(secret))
                    expect(shares.length).toBeGreaterThanOrEqual(chosen.length)
                },
            ),
        )
    })

    it("fewer than the threshold are refused", async () => {
        await fc.assert(
            fc.property(
                aSplit.chain((made) => fc.tuple(fc.constant(made), someOf(made.shares, 1, made.threshold - 1))),
                ([{ threshold, showThreshold }, chosen]) => {
                    const thrown = thrownBy(() => combine(chosen)) as SecretsError
                    expect(thrown).toBeInstanceOf(SecretsError)
                    const given = chosen.length
                    if (showThreshold)
                        expect({ ...thrown }).toEqual({ code: "ERR_TOO_FEW_SHARES", needed: threshold, given })
                    else if (given === 1) expect({ ...thrown }).toEqual({ code: "ERR_TOO_FEW_SHARES", given: 1 })
                    else expect({ ...thrown }).toEqual({ code: "ERR_COMBINE_FAILED" })
                },
            ),
        )
    })

    it("the shares say what was asked for: ids 1 to n, one set id, one length, the threshold when shown", async () => {
        await fc.assert(
            fc.property(aSplit, ({ secret, threshold, padTo, showThreshold, labels, shares }) => {
                const first = inspect(shares[0] as string)
                const dataBytes = padTo * Math.ceil((secret.length + 16) / padTo)
                shares.forEach((share, i) => {
                    expect(inspect(share)).toEqual({
                        format: "v3",
                        id: i + 1,
                        setId: first.setId,
                        dataBytes,
                        ...(showThreshold ? { threshold } : {}),
                    })
                    expect(share.startsWith("v3_")).toBe(labels)
                    expect(normalizeShare(share, { labels })).toBe(share)
                })
            }),
        )
    })

    it("a share made by newShare takes the place of any other", async () => {
        await fc.assert(
            fc.property(
                aSplit.chain((made) =>
                    fc.tuple(
                        fc.constant(made),
                        someOf(made.shares, made.threshold),
                        fc.integer({ min: 1, max: 255 }),
                        fc.boolean(),
                    ),
                ),
                ([{ secret, threshold, shares }, chosen, id, labels]) => {
                    const made = newShare(id, chosen, { labels })
                    expect(inspect(made).id).toBe(id)
                    expect(made.startsWith("v3_")).toBe(labels)
                    // With enough of the others, whichever they are.
                    const others = shares.filter((share) => inspect(share).id !== id).slice(0, threshold - 1)
                    expect(hex(combine([made, ...others]))).toBe(hex(secret))
                    // An id of the set gives that share again.
                    if (id <= shares.length) {
                        expect(normalizeShare(made)).toBe(normalizeShare(shares[id - 1] as string))
                    }
                    // And the same share comes from all of them together.
                    expect(newShare(id, shares, { labels })).toBe(made)
                },
            ),
        )
    })

    it("a share whose data was changed, with its check recomputed, is refused", async () => {
        await fc.assert(
            fc.property(
                aSplit.chain((made) =>
                    fc.tuple(
                        fc.constant(made),
                        someOf(made.shares, made.threshold),
                        fc.nat(),
                        fc.integer({ min: 1, max: 255 }),
                    ),
                ),
                ([, chosen, at, change]) => {
                    const bare = normalizeShare(chosen[0] as string, { labels: false })
                    const changed = hex(
                        altered(bare, {
                            data: (data) => data.map((byte, i) => (i === at % data.length ? byte ^ change : byte)),
                        }),
                    )
                    const thrown = thrownBy(() => combine([changed, ...chosen.slice(1)])) as SecretsError
                    expect({ ...thrown }).toEqual({ code: "ERR_COMBINE_FAILED" })
                    expect({
                        ...(thrownBy(() => newShare(200, [...chosen.slice(1), changed])) as SecretsError),
                    }).toEqual({
                        code: "ERR_COMBINE_FAILED",
                    })
                },
            ),
        )
    })

    it("shares of two splits of the same secret do not combine", async () => {
        await fc.assert(
            fc.property(fc.uint8Array({ minLength: 1, maxLength: 40 }), fc.boolean(), (secret, showThreshold) => {
                const a = split(secret, { shares: 3, threshold: 2, showThreshold })
                const b = split(secret, { shares: 3, threshold: 2, showThreshold })
                expect({ ...(thrownBy(() => combine([a[0] as string, b[1] as string])) as SecretsError) }).toEqual({
                    code: "ERR_SHARE_MISMATCH",
                })
            }),
        )
    })
})

describe("for any share", () => {
    const aShare = aSplit.chain(({ shares }) => fc.constantFrom(...shares))

    it("normalizeShare gives the same text however often it is applied, and goes between the two forms", async () => {
        await fc.assert(
            fc.property(aShare, (share) => {
                const labelled = normalizeShare(share)
                const bare = normalizeShare(share, { labels: false })
                expect(normalizeShare(labelled)).toBe(labelled)
                expect(normalizeShare(bare, { labels: false })).toBe(bare)
                expect(normalizeShare(bare)).toBe(labelled)
                expect(normalizeShare(labelled, { labels: false })).toBe(bare)
                expect(labelled).toMatch(
                    /^v3_set[0-9a-f]{8}_share[1-9][0-9]{0,2}(_need[1-9][0-9]{0,2})?_[0-9a-f]+_end$/,
                )
                expect(bare).toMatch(/^03[0-9a-f]+$/)
                expect(inspect(bare)).toEqual(inspect(labelled))
            }),
        )
    })

    it("shareToBytes and bytesToShare undo each other", async () => {
        await fc.assert(
            fc.property(aShare, fc.boolean(), (share, labels) => {
                const bytes = shareToBytes(share)
                expect(bytesToShare(bytes, { labels })).toBe(normalizeShare(share, { labels }))
                expect(hex(shareToBytes(bytesToShare(bytes, { labels })))).toBe(hex(bytes))
                expect(bytesToHex(bytes)).toBe(normalizeShare(share, { labels: false }))
            }),
        )
    })

    it("ignored characters and the case of its letters change nothing", async () => {
        const ignored = fc.constantFrom(...IGNORED.map((code) => String.fromCharCode(code)))
        await fc.assert(
            fc.property(
                aShare,
                fc.array(fc.tuple(fc.nat(), fc.string({ unit: ignored, maxLength: 3 })), { maxLength: 8 }),
                fc.array(fc.nat(), { maxLength: 20 }),
                (share, insertions, uppercased) => {
                    let text = share
                    for (const at of uppercased) {
                        const i = at % text.length
                        text = text.slice(0, i) + text.charAt(i).toUpperCase() + text.slice(i + 1)
                    }
                    for (const [at, characters] of insertions) {
                        const i = at % (text.length + 1)
                        text = text.slice(0, i) + characters + text.slice(i)
                    }
                    expect(normalizeShare(text)).toBe(normalizeShare(share))
                    expect(inspect(text)).toEqual(inspect(share))
                    expect(hex(shareToBytes(text))).toBe(hex(shareToBytes(share)))
                },
            ),
        )
    })
})

describe("for any bytes", () => {
    it("bytesToHex and hexToBytes undo each other", async () => {
        await fc.assert(
            fc.property(fc.uint8Array({ maxLength: 5000 }), (bytes) => {
                const text = bytesToHex(bytes)
                expect(text).toBe(hex(bytes))
                expect(hex(hexToBytes(text))).toBe(text)
                expect(hex(hexToBytes(text.toUpperCase()))).toBe(text)
            }),
        )
    })
})

// Every threshold and number of shares that anyone is likely to use, and
// the largest.
describe("for every threshold and number of shares up to 12, and some up to 255", () => {
    const secret = Uint8Array.of(0x5e, 0xc2, 0xe7)

    it("the threshold gives back the secret, one fewer does not, and a new share fits", { timeout: 120_000 }, () => {
        const pairs: [threshold: number, shares: number][] = []
        for (let shares = 2; shares <= 12; shares++) {
            for (let threshold = 2; threshold <= shares; threshold++) pairs.push([threshold, shares])
        }
        pairs.push(
            [2, 255],
            [16, 16],
            [16, 40],
            [32, 33],
            [64, 64],
            [100, 101],
            [128, 255],
            [200, 200],
            [254, 255],
            [255, 255],
        )
        for (const [threshold, shares] of pairs) {
            const where = `${threshold} of ${shares}`
            const made = split(secret, { shares, threshold, padTo: 1 })
            expect(made.length, where).toBe(shares)
            // The last `threshold` shares, and then one fewer of them.
            const enough = made.slice(shares - threshold)
            expect(hex(combine(enough)), where).toBe("5ec2e7")
            const few = thrownBy(() => combine(enough.slice(1))) as SecretsError
            expect(few.code, where).toBe(threshold === 2 ? "ERR_TOO_FEW_SHARES" : "ERR_COMBINE_FAILED")
            if (shares < 255) {
                const another = newShare(shares + 1, enough)
                expect(hex(combine([...enough.slice(1), another])), where).toBe("5ec2e7")
            }
        }
        expect(pairs.length).toBe(76)
    })
})

describe("nesting", () => {
    // The sample of specification section 6.4.
    it("a share that is split comes back as that share", () => {
        const key = hexToBytes("000102030405060708090a0b0c0d0e0f")
        const top = split(key, { shares: 3, threshold: 2 })
        const tier2 = split(shareToBytes(top[0] as string), { shares: 5, threshold: 3 })
        const rebuilt = bytesToShare(combine([tier2[4], tier2[0], tier2[2]] as string[]))
        expect(rebuilt).toBe(top[0])
        expect(hex(combine([rebuilt, top[2] as string]))).toBe(hex(key))
        // Each tier adds 32 bytes with the default padding: a share of a
        // 16-byte secret is 98 characters, and a second-tier share of it 162.
        expect((top[0] as string).length).toBe(98)
        expect((tier2[0] as string).length).toBe(162)
    })

    it("works six tiers deep", () => {
        const secret = hexToBytes("c0ffee")
        let bytes = secret
        const tiers: string[][] = []
        for (let tier = 0; tier < 6; tier++) {
            const shares = split(bytes, { shares: 3, threshold: 2, padTo: 1 })
            tiers.push(shares)
            bytes = shareToBytes(shares[0] as string)
        }
        let rebuilt = combine([tiers[5]?.[1], tiers[5]?.[2]] as string[])
        for (let tier = 4; tier >= 0; tier--) {
            rebuilt = combine([bytesToShare(rebuilt), tiers[tier]?.[2]] as string[])
        }
        expect(hex(rebuilt)).toBe("c0ffee")
    })
})
