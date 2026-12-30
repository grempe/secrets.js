import * as fc from "fast-check"
import { afterAll, afterEach, describe, expect, it } from "vitest"
import { SecretsError } from "../../src/errors.ts"
import { call, type FunctionName, PROBE, withCoefficientBytes } from "../conformance/legacy.ts"
import { withRandomSource } from "../conformance/random.ts"
import {
    byteStream,
    type Published,
    REFERENCES,
    referenceCall,
    referenceShare,
    withReferenceSource,
} from "./legacy-reference.ts"

// The legacy entry point against the published 2.1.0 and 1.2.0, on inputs
// that fast-check makes up (specification section 6.3):
//
// - where the published package returns a value, legacy returns the same;
// - where it throws, legacy throws a SecretsError;
// - given the same random bytes for its coefficients as the published
//   package draws under Node, share() returns the same shares.
//
// Each property runs at every field size, 3 to 20 bits, against each
// version. DIFFERENTIAL_RUNS sets how many inputs each of those gets. The
// default keeps `npm test` quick; a long run is, for example:
//
//   DIFFERENTIAL_RUNS=2000 npx vitest run test/node/legacy-differential.test.ts --silent=false
//
// The comparisons made are counted, and the counts are printed at the end.
// Vitest shows what a passing test prints only with `--silent=false`.
//
// Every run starts from a new seed, which fast-check prints with the input
// when a property fails. fc.assert() returns a promise in fast-check 5, even
// for a property that is not async: each one is awaited, or a failure would
// not fail its test.

const RUNS = Number(process.env["DIFFERENTIAL_RUNS"] ?? 15)
const TIMEOUT = 20_000 + 400 * RUNS

const ALL_BITS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]
const CODES = ["ERR_ARGUMENT", "ERR_SHARE_FORMAT", "ERR_SHARE_MISMATCH"]

const counts = new Map<string, number>()
function counted(what: string): void {
    counts.set(what, (counts.get(what) ?? 0) + 1)
}

afterAll(() => {
    const lines = [...counts].sort().map(([what, count]) => `  ${what}: ${count}`)
    const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
    console.log(`Differential comparisons, DIFFERENTIAL_RUNS=${RUNS}:\n${lines.join("\n")}\n  in all: ${total}`)
})

type Outcome = { readonly returned: unknown } | { readonly threw: unknown }

function outcomeOf(fn: () => unknown): Outcome {
    try {
        return { returned: fn() }
    } catch (error) {
        return { threw: error }
    }
}

const shown = (value: unknown): string =>
    JSON.stringify(value, (_, item: unknown) => (typeof item === "bigint" ? `${item}n` : item)) ?? String(value)

/** What legacy did is what the contract allows, given what the published package did. */
function agree(what: string, expected: Outcome, found: Outcome): void {
    if ("threw" in expected) {
        if ("returned" in found)
            throw new Error(`${what}: the reference throws, and legacy returns ${shown(found.returned)}`)
        const error = found.threw
        if (!(error instanceof SecretsError))
            throw new Error(`${what}: legacy threw ${String(error)}, not a SecretsError`)
        if (!CODES.includes(error.code) || error.message === "") throw new Error(`${what}: legacy threw ${error.code}`)
        counted(`${what}, refused by both`)
        return
    }
    if ("threw" in found) {
        throw new Error(
            `${what}: the reference returns ${shown(expected.returned)}, and legacy threw ${String(found.threw)}`,
        )
    }
    if (shown(found.returned) !== shown(expected.returned)) {
        throw new Error(
            `${what}: the reference returns ${shown(expected.returned)}, and legacy ${shown(found.returned)}`,
        )
    }
    counted(`${what}, the same value`)
}

/** One call, made on the published package and on legacy. Returns what the package gave. */
function compare(published: Published, name: Exclude<FunctionName, "share">, args: readonly unknown[]): unknown {
    const expected = outcomeOf(() => referenceCall(published, name, args))
    agree(
        name,
        expected,
        outcomeOf(() => call(name, args)),
    )
    return "returned" in expected ? expected.returned : undefined
}

/**
 * share() on the published package, with random bytes from `seed`, and on
 * legacy with the bytes the package drew for its coefficients: no more and
 * no fewer, after the 16 bytes with which legacy tests its source. Returns
 * the shares, if there were any.
 */
function compareShare(published: Published, args: readonly unknown[], seed: number): string[] | undefined {
    const [secret, numShares, threshold, options] = args
    const given = options as { bits?: unknown; padLength?: unknown } | undefined
    let reference: { shares: string[]; random: Uint8Array } | undefined
    const expected = outcomeOf(() => {
        reference = referenceShare(published, secret, numShares, threshold, given, byteStream(seed))
        return reference.shares
    })
    const random = reference?.random
    const found = outcomeOf(() =>
        random === undefined ? call("share", args) : withCoefficientBytes(random, () => call("share", args)),
    )
    agree("share", expected, found)
    return reference?.shares
}

// --- what fast-check makes ---

const HEX = [..."0123456789abcdefABCDEF"]
const hex = (maxLength: number, minLength = 0) => fc.string({ unit: fc.constantFrom(...HEX), minLength, maxLength })

const padLengths = fc.oneof(
    fc.constant(undefined),
    fc.constantFrom(0, 1, 2, 3, 4, 7, 8, 9, 16, 64, 127, 128, 129, 256, 1023, 1024),
    fc.integer({ min: 1, max: 1024 }),
)

/** Numbers of every kind: small ones, the edges of each range, fractions, and what is not a number at all. */
const numbers = fc.oneof(
    fc.integer({ min: -3, max: 40 }),
    fc.constantFrom(127, 128, 129, 254, 255, 256, 1023, 1024, 1025, 65535, 65536, 1048575, 1048576),
    fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -0, 0.5, 1.5, 2.5, 7.999, -0.5),
    fc.constantFrom(
        2 ** 31 - 1,
        2 ** 31,
        2 ** 32,
        2 ** 32 + 2,
        2 ** 53,
        1e21,
        -1e21,
        Number.MIN_VALUE,
        Number.MAX_VALUE,
    ),
    fc.double(),
)

/** A set to share, at one field size. */
function sets(bits: number) {
    const max = 2 ** bits - 1
    return fc
        .record({
            secret: hex(48),
            numShares: fc.integer({ min: 2, max: Math.min(max, 9) }),
            threshold: fc.nat(),
            padLength: padLengths,
            // 2.x at its default of 8 bits, asked for or not.
            named: fc.boolean(),
            seed: fc.integer({ min: 1, max: 2 ** 31 - 1 }),
        })
        .map(({ secret, numShares, threshold, padLength, named, seed }) => ({
            secret,
            numShares,
            threshold: 2 + (threshold % (numShares - 1)),
            options: {
                ...(bits === 8 && !named ? {} : { bits }),
                ...(padLength === undefined ? {} : { padLength }),
            },
            seed,
        }))
}

/** `count` of the pool, in an order that `picks` decides. */
function chosen<T>(pool: readonly T[], count: number, picks: readonly number[]): T[] {
    const rest = [...pool]
    const out: T[] = []
    for (let i = 0; i < count && rest.length > 0; i++) {
        out.push(...rest.splice((picks[i % picks.length] as number) % rest.length, 1))
    }
    return out
}

const idDigitsAt = (bits: number): number => (2 ** bits - 1).toString(16).length
const idOf = (text: string, bits: number): number => Number.parseInt(text.slice(1, 1 + idDigitsAt(bits)), 16)
const distinctIds = (shares: readonly string[], bits: number): number =>
    new Set(shares.map((text) => idOf(text, bits))).size

/** An id for newShare(), in each of the forms it takes. */
function ids(bits: number) {
    const max = 2 ** bits - 1
    const whole = fc.oneof(fc.integer({ min: 1, max: Math.min(max, 12) }), fc.integer({ min: 1, max }))
    return fc.oneof(
        whole,
        whole.map((id) => id.toString(16)),
        whole.map((id) => id.toString(16).toUpperCase().padStart(6, "0")),
        whole.map((id) => id + 0.75),
    )
}

/** Text that has the form of a share at this field size, or nearly. */
function shareLike(bits: number, length: number) {
    const max = 2 ** bits - 1
    const digits = idDigitsAt(bits)
    const id = fc.oneof(
        { weight: 6, arbitrary: fc.integer({ min: 1, max: Math.min(max, 4) }) },
        { weight: 2, arbitrary: fc.integer({ min: 1, max }) },
        { weight: 1, arbitrary: fc.constantFrom(0, max + 1, 16 ** digits - 1) },
    )
    const data = fc.oneof(
        { weight: 6, arbitrary: hex(length, length) },
        { weight: 2, arbitrary: hex(length + 3, Math.max(0, length - 2)) },
        // Zeros in front, which combine() allows at some field sizes and not at others.
        {
            weight: 3,
            arbitrary: fc
                .tuple(fc.integer({ min: 1, max: 4 }), hex(length, 1))
                .map(([zeros, rest]) => "0".repeat(zeros) + rest),
        },
        {
            weight: 1,
            arbitrary: fc.tuple(fc.integer({ min: 1, max: length }), hex(1, 1)).map(([n, d]) => "0".repeat(n) + d),
        },
    )
    const size = fc.oneof(
        { weight: 12, arbitrary: fc.constantFrom(bits.toString(36), bits.toString(36).toUpperCase()) },
        { weight: 1, arbitrary: fc.constantFrom(..."3456789abcdefghijkABCDEFGHIJK012lLzZ -") },
    )
    return fc
        .tuple(size, id, data)
        .map(([first, number, text]) => first + number.toString(16).padStart(digits, "0").slice(-digits) + text)
}

/** A change to one share of a list, or to the list. */
type Damage =
    | { readonly kind: "set" | "insert"; readonly share: number; readonly at: number; readonly text: string }
    | { readonly kind: "delete" | "cut" | "zeros"; readonly share: number; readonly at: number }
    | { readonly kind: "upper" | "lower" | "again" | "drop" | "other" | "add"; readonly share: number }
    | { readonly kind: "junk"; readonly share: number; readonly text: string }

const damages: fc.Arbitrary<Damage> = fc.oneof(
    fc.record({
        kind: fc.constantFrom("set" as const, "insert" as const),
        share: fc.nat(),
        at: fc.nat(),
        text: fc.oneof(
            fc.constantFrom(...HEX, "g", "G", "z", " ", "\n", "-", "+", ".", "x", "0x", "00"),
            fc.string({ maxLength: 2 }),
        ),
    }),
    fc.record({
        kind: fc.constantFrom("delete" as const, "cut" as const, "zeros" as const),
        share: fc.nat(),
        at: fc.nat(),
    }),
    fc.record({
        kind: fc.constantFrom(
            "upper" as const,
            "lower" as const,
            "again" as const,
            "drop" as const,
            "other" as const,
            "add" as const,
        ),
        share: fc.nat(),
    }),
    fc.record({ kind: fc.constant("junk" as const), share: fc.nat(), text: fc.string({ maxLength: 12 }) }),
)

/** Applies a change. `others` are shares of another secret. */
function damaged(shares: readonly string[], change: Damage, bits: number, others: readonly string[]): string[] {
    const list = [...shares]
    if (list.length === 0) return change.kind === "add" ? [others[0] as string] : list
    const index = change.share % list.length
    const text = list[index] as string
    const other = others[change.share % others.length] as string
    const at = "at" in change ? change.at % (text.length + 1) : 0
    const start = 1 + idDigitsAt(bits)
    switch (change.kind) {
        case "set":
            list[index] = text.slice(0, at) + change.text + text.slice(at + 1)
            break
        case "insert":
            list[index] = text.slice(0, at) + change.text + text.slice(at)
            break
        case "delete":
            list[index] = text.slice(0, at) + text.slice(at + 1)
            break
        case "cut":
            list[index] = text.slice(0, at)
            break
        case "zeros":
            list[index] = text.slice(0, start) + "0".repeat(1 + (change.at % 5)) + text.slice(start)
            break
        case "upper":
            list[index] = text.toUpperCase()
            break
        case "lower":
            list[index] = text.toLowerCase()
            break
        case "again":
            list.push(text)
            break
        case "drop":
            list.splice(index, 1)
            break
        case "other":
            list[index] = other
            break
        case "add":
            list.push(other)
            break
        case "junk":
            list[index] = change.text
            break
    }
    return list
}

/** A string of any UTF-16 code units, lone surrogates among them. */
const text = fc
    .array(fc.oneof(fc.integer({ min: 0, max: 0xff }), fc.integer({ min: 0, max: 0xffff })), { maxLength: 12 })
    .map((units) => String.fromCharCode(...units))

const charBytes = fc.oneof(fc.constant(undefined), fc.integer({ min: 0, max: 7 }), numbers)

// --- the properties ---

describe.each(REFERENCES)("legacy against the published $version", ({ published }) => {
    describe.each(ALL_BITS)("at %i bits", (bits) => {
        const max = 2 ** bits - 1

        it(
            "shares, combines and makes new shares over five generations as the published package does",
            async () => {
                await fc.assert(
                    fc.property(
                        sets(bits),
                        fc.array(ids(bits), { minLength: 5, maxLength: 5 }),
                        fc.array(fc.nat(), { minLength: 12, maxLength: 12 }),
                        (set, newIds, picks) => {
                            const { secret, numShares, threshold, options, seed } = set
                            const shares = compareShare(published, [secret, numShares, threshold, options], seed)
                            if (shares === undefined) throw new Error("the reference refused a set it should take")
                            expect(shares).toHaveLength(numShares)
                            const plain = secret.toLowerCase()

                            expect(compare(published, "combine", [shares])).toBe(plain)
                            expect(compare(published, "combine", [chosen(shares, threshold, picks)])).toBe(plain)
                            // One too few: a wrong result and no error, and the same wrong result.
                            compare(published, "combine", [chosen(shares, threshold - 1, picks.slice(1))])
                            for (const made of shares) compare(published, "extractShareComponents", [made])

                            // Each new share is made from shares of every generation before it.
                            const pool = [...shares]
                            for (const [generation, id] of newIds.entries()) {
                                const size = threshold + ((picks[generation] as number) % (pool.length - threshold + 1))
                                const from = chosen(pool, size, picks.slice(generation))
                                const made = compare(published, "newShare", [id, from])
                                if (typeof made !== "string") throw new Error("the reference refused good shares")
                                // The pool can hold a share twice. From too few different
                                // shares the new one is wrong, in the same way for both.
                                if (distinctIds(from, bits) < threshold) continue
                                const together = [made, ...chosen(from, threshold - 1, picks)]
                                const result = compare(published, "combine", [together])
                                if (distinctIds(together, bits) >= threshold) expect(result).toBe(plain)
                                pool.push(made)
                            }
                            expect(compare(published, "combine", [pool])).toBe(plain)
                            expect(
                                compare(published, "combine", [
                                    pool.slice(numShares).concat(shares.slice(0, threshold)),
                                ]),
                            ).toBe(plain)
                            // The new shares alone, which may be too few.
                            compare(published, "combine", [pool.slice(numShares)])
                            compare(published, "newShare", [1, pool.slice(numShares)])
                        },
                    ),
                    { numRuns: RUNS },
                )
            },
            TIMEOUT,
        )

        it("makes shares with the platform's random bytes that the published package combines", () => {
            const secret = "00c0ffee0123456789abcdef".slice(0, 4 + bits)
            const numShares = Math.min(max, 5)
            const shares = call("share", [secret, numShares, 3, { bits, padLength: 3 * bits + 1 }]) as string[]
            expect(referenceCall(published, "combine", [shares.slice(numShares - 3)])).toBe(secret)
            const made = referenceCall(published, "newShare", [max, shares.slice(0, 3)]) as string
            expect(call("combine", [[made, shares[1], shares[2]]])).toBe(secret)
            counted("share, made by legacy and combined by the reference")
        })

        it(
            "treats damaged, mixed and repeated shares as the published package does",
            async () => {
                await fc.assert(
                    fc.property(
                        sets(bits),
                        sets(bits),
                        fc.array(damages, { minLength: 1, maxLength: 3 }),
                        fc.oneof(ids(bits), numbers),
                        fc.boolean(),
                        (set, another, changes, id, sameLength) => {
                            const shares = compareShare(
                                published,
                                [set.secret, set.numShares, set.threshold, set.options],
                                set.seed,
                            ) as string[]
                            // Shares of another secret: of the same length, or of whatever length it has.
                            const others = compareShare(
                                published,
                                [
                                    sameLength ? set.secret : another.secret,
                                    another.numShares,
                                    another.threshold,
                                    sameLength ? set.options : another.options,
                                ],
                                another.seed,
                            ) as string[]
                            let list: string[] = shares
                            for (const change of changes) list = damaged(list, change, bits, others)
                            compare(published, "combine", [list])
                            compare(published, "newShare", [id, list])
                            for (const item of list) compare(published, "extractShareComponents", [item])
                        },
                    ),
                    { numRuns: RUNS },
                )
            },
            TIMEOUT,
        )

        it(
            "treats any text in the form of a share as the published package does",
            async () => {
                await fc.assert(
                    fc.property(
                        fc
                            .integer({ min: 1, max: 9 })
                            .chain((length) => fc.array(shareLike(bits, length), { maxLength: 6 })),
                        fc.oneof(
                            ids(bits),
                            numbers,
                            fc.constantFrom(max, max + 1, max.toString(16), (max + 1).toString(16)),
                        ),
                        (list, id) => {
                            compare(published, "combine", [list])
                            compare(published, "newShare", [id, list])
                            for (const item of list) compare(published, "extractShareComponents", [item])
                        },
                    ),
                    { numRuns: 4 * RUNS },
                )
            },
            TIMEOUT,
        )

        it(
            "takes and refuses the numbers of share() as the published package does",
            async () => {
                await fc.assert(
                    fc.property(
                        hex(12),
                        fc.oneof(fc.integer({ min: 0, max: 12 }), fc.constantFrom(max - 1, max, max + 1), numbers),
                        fc.oneof(fc.integer({ min: 0, max: 12 }), numbers),
                        fc.oneof(padLengths, numbers),
                        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
                        (secret, numShares, threshold, padLength, seed) => {
                            // A valid call for very many shares is correct and slow: 255 are tried at 8 bits.
                            fc.pre(!(Number.isInteger(numShares) && numShares > 300 && numShares <= max))
                            compareShare(published, [secret, numShares, threshold, { bits, padLength }], seed)
                        },
                    ),
                    { numRuns: 2 * RUNS },
                )
            },
            TIMEOUT,
        )
    })

    it(
        "takes and refuses a field size of any kind as the published package does",
        async () => {
            await fc.assert(
                fc.property(
                    fc.oneof(numbers, fc.integer({ min: 0, max: 22 })),
                    fc.integer({ min: 1, max: 2 ** 31 - 1 }),
                    (bits, seed) => {
                        compareShare(published, ["c0ffee", 3, 2, { bits }], seed)
                    },
                ),
                { numRuns: 4 * RUNS },
            )
        },
        TIMEOUT,
    )

    it(
        "converts text to hex and back as the published package does",
        async () => {
            await fc.assert(
                fc.property(text, charBytes, (str, bytesPerChar) => {
                    const made = compare(published, "str2hex", [str, bytesPerChar])
                    if (typeof made === "string") expect(compare(published, "hex2str", [made, bytesPerChar])).toBe(str)
                }),
                { numRuns: 20 * RUNS },
            )
            await fc.assert(
                fc.property(fc.oneof(hex(40), fc.string({ maxLength: 20 }), text), charBytes, (given, bytesPerChar) => {
                    compare(published, "hex2str", [given, bytesPerChar])
                }),
                { numRuns: 20 * RUNS },
            )
        },
        TIMEOUT,
    )

    it(
        "refuses a share that is not text in the form of a share, as the published package does",
        async () => {
            await fc.assert(
                fc.property(fc.oneof(fc.string(), text, hex(20)), (given) => {
                    compare(published, "extractShareComponents", [given])
                    compare(published, "combine", [[given]])
                    compare(published, "newShare", [1, [given]])
                }),
                { numRuns: 20 * RUNS },
            )
        },
        TIMEOUT,
    )

    // What the functions are declared to take is one thing, and what a caller
    // without TypeScript can pass is another. Where the published package
    // throws, legacy throws, whatever the values are. Where it returns a
    // value for something outside the declared types, legacy either returns
    // the same value or refuses the call: it does not coerce a list that is
    // not an array, or an id that is neither a number nor a string.
    describe("given values of any type", () => {
        const good = ["8011c0ffee", "8022c0ffee", "8033c0ffee"]
        const any = fc.anything({ withBigInt: true, withBoxedValues: true, withNullPrototype: true, withSet: true })
        const maybe = <T>(usual: fc.Arbitrary<T>) =>
            fc.oneof({ weight: 2, arbitrary: usual as fc.Arbitrary<unknown> }, any)

        function loosely(name: Exclude<FunctionName, "share">, args: readonly unknown[], declared: boolean): void {
            const expected = outcomeOf(() => referenceCall(published, name, args))
            const found = outcomeOf(() => call(name, args))
            if (declared || "threw" in expected || "returned" in found) {
                agree(name, expected, found)
                return
            }
            const error = found.threw
            if (!(error instanceof SecretsError) || !CODES.includes(error.code)) {
                throw new Error(`${name}: legacy threw ${String(error)}, not a SecretsError`)
            }
            counted(`${name}, outside the declared types: refused where the reference coerces`)
        }

        const isShare = (value: unknown): boolean => typeof value === "string" || value instanceof String
        const isList = (value: unknown): boolean => Array.isArray(value) && value.every(isShare)

        it(
            "combine() and newShare()",
            async () => {
                const lists = maybe(
                    fc.array(maybe(fc.constantFrom(...good, "", "8", "801", "80100", "A0011")), { maxLength: 4 }),
                )
                await fc.assert(
                    fc.property(
                        lists,
                        maybe(fc.oneof(fc.integer({ min: 0, max: 5 }), fc.constantFrom("4", "ff", ""))),
                        (list, id) => {
                            loosely("combine", [list], isList(list))
                            loosely(
                                "newShare",
                                [id, list],
                                isList(list) && (typeof id === "number" || typeof id === "string"),
                            )
                        },
                    ),
                    { numRuns: 40 * RUNS },
                )
            },
            TIMEOUT,
        )

        it(
            "extractShareComponents(), str2hex() and hex2str(), for which every value counts",
            async () => {
                await fc.assert(
                    fc.property(
                        maybe(fc.constantFrom(...good, "0061")),
                        maybe(fc.integer({ min: 0, max: 7 })),
                        (value, bytesPerChar) => {
                            compare(published, "extractShareComponents", [value])
                            compare(published, "str2hex", [value, bytesPerChar])
                            compare(published, "hex2str", [value, bytesPerChar])
                        },
                    ),
                    { numRuns: 40 * RUNS },
                )
            },
            TIMEOUT,
        )

        it(
            "share(), for which every value counts",
            async () => {
                await fc.assert(
                    fc.property(
                        maybe(fc.constantFrom("c0ffee", "", "0")),
                        maybe(fc.integer({ min: 0, max: 6 })),
                        maybe(fc.integer({ min: 0, max: 6 })),
                        maybe(fc.constantFrom(undefined, 3, 8, 12)),
                        maybe(fc.constantFrom(undefined, 0, 8, 128)),
                        fc.integer({ min: 1, max: 2 ** 31 - 1 }),
                        (secret, numShares, threshold, bits, padLength, seed) => {
                            compareShare(published, [secret, numShares, threshold, { bits, padLength }], seed)
                        },
                    ),
                    { numRuns: 40 * RUNS },
                )
            },
            TIMEOUT,
        )
    })

    // 2.x refuses a random source of zeros in two places. init() draws from
    // the source to test it, and refuses one that gives only zeros. And
    // since 2.0.1 share() counts the zero bits its coefficients hold in a
    // row, and refuses the source at 128. Legacy has no init(): each call of
    // share() makes the first test itself, on 16 bytes of its own, and
    // counts as 2.x does from nothing. So a call of legacy is compared with
    // a call of the published package that follows an init().
    describe("when the random source gives zeros", () => {
        // What a test leaves in the published package must not reach the next.
        afterEach(() => published.init(8))

        /** A source that gives these bytes, and zeros after them. */
        const from = (bytes: readonly number[]) => {
            let at = 0
            return (target: Uint8Array): void => {
                for (let i = 0; i < target.length; i++) target[i] = bytes[at++] ?? 0
            }
        }
        const zeros = (count: number, value = 0): number[] => Array.from({ length: count }, () => value)

        /**
         * share() with 2 of 3, on the published package after an init(), and
         * on legacy, with the same bytes for the coefficients. At 8 bits
         * there is one byte for each 8 bits of padLength. Says what both did.
         */
        function both(bytes: readonly number[], padLength: number, bits = 8): "shares" | "refused" {
            const options = { bits, padLength }
            published.init(bits)
            let reference: { shares: string[]; random: Uint8Array } | undefined
            const expected = outcomeOf(() => {
                reference = referenceShare(published, "c0ffee", 3, 2, options, from(bytes))
                return reference.shares
            })
            const drawn = reference?.random
            if (drawn !== undefined) {
                // The same shares, from 16 bytes more than the package drew.
                const found = outcomeOf(() =>
                    withCoefficientBytes(drawn, () => call("share", ["c0ffee", 3, 2, options])),
                )
                agree("share", expected, found)
                return "shares"
            }
            expect(String("threw" in expected && expected.threw)).toBe(
                "Error: Random number generator returned invalid data.",
            )
            // Legacy is given a test of its source that passes, and then the same bytes.
            const source = from([...PROBE, ...bytes])
            const found = outcomeOf(() => withRandomSource(source, () => call("share", ["c0ffee", 3, 2, options])))
            if ("returned" in found)
                throw new Error("the reference refuses its random source, and legacy returns shares")
            expect(found.threw).toBeInstanceOf(SecretsError)
            expect(found.threw).toMatchObject({ code: "ERR_NO_RANDOM" })
            counted("share, random source refused by both")
            return "refused"
        }

        it("refuses a source that fills nothing before it makes a share: in init(), and in the first share()", () => {
            const fillsNothing = (): void => {}
            for (const bits of ALL_BITS) {
                const refused = outcomeOf(() => withReferenceSource(fillsNothing, () => published.init(bits)))
                expect(String("threw" in refused && refused.threw), `${bits} bits`).toMatch(/Output is always zero/)
                for (const padLength of [1, 8, 128]) {
                    const asked: number[] = []
                    const found = outcomeOf(() =>
                        withRandomSource(
                            (bytes) => {
                                asked.push(bytes.length)
                            },
                            () => call("share", ["c0ffee", 3, 2, { bits, padLength }]),
                        ),
                    )
                    expect("threw" in found && found.threw, `${bits} bits`).toBeInstanceOf(SecretsError)
                    expect("threw" in found && found.threw).toMatchObject({ code: "ERR_NO_RANDOM" })
                    expect(asked).toEqual([16])
                    counted("share, random source refused by both")
                }
            }
        })

        it("refuses coefficients that are only zeros", () => {
            expect(both([], 128)).toBe("refused")
            expect(both([], 1024)).toBe("refused")
        })

        it("takes 127 zero bits and then a one, and refuses 128 zero bits", () => {
            expect(both([...zeros(15), 0x01], 128)).toBe("shares")
            expect(both([...zeros(15), 0x80], 128)).toBe("shares")
            expect(both(zeros(16), 128)).toBe("refused")
            // Fewer than 128 bits of coefficients in the whole call are never refused.
            expect(both(zeros(15), 120)).toBe("shares")
            expect(both([], 8)).toBe("shares")
        })

        it("refuses zeros that start part way through, once there are 128 bits of them", () => {
            // 32 coefficients: 5 that are not zero and 27 that are.
            expect(both([1, 2, 3, 4, 5], 256)).toBe("refused")
            // 17 and then 15 zeros, which are 120 bits: not yet.
            expect(both([...Array.from({ length: 17 }, (_, i) => i + 1)], 256)).toBe("shares")
            // Runs of 15 zeros with something else between them.
            expect(both([...zeros(15), 9, ...zeros(15), 9], 256)).toBe("shares")
        })

        it("judges the coefficient, not the bytes: bits of a byte that are not used do not count", () => {
            // At 3 bits the coefficient is in the first hex digit of each byte: 43 of them.
            expect(both(zeros(43, 0x0f), 129, 3)).toBe("refused")
            expect(both(zeros(43, 0x8f), 129, 3)).toBe("refused")
            expect(both(zeros(43, 0x10), 129, 3)).toBe("shares")
            // At 12 bits, in the first three hex digits of two bytes: 11 of them.
            const pairs = (second: number) => Array.from({ length: 22 }, (_, i) => (i % 2 === 0 ? 0 : second))
            expect(both(pairs(0x0f), 132, 12)).toBe("refused")
            expect(both(pairs(0x10), 132, 12)).toBe("shares")
        })

        it("counts whole coefficients at every field size", () => {
            for (const bits of ALL_BITS) {
                // One coefficient more than fit in 127 bits, each of them zero: refused at the last.
                const coefficients = Math.ceil(128 / bits)
                const bytesEach = Math.ceil(bits / 8)
                const before = zeros(bytesEach * (coefficients - 1))
                expect(both([...before, ...zeros(bytesEach)], bits * coefficients, bits), `${bits} bits`).toBe(
                    "refused",
                )
                expect(both([...before, ...zeros(bytesEach, 0xff)], bits * coefficients, bits), `${bits} bits`).toBe(
                    "shares",
                )
            }
        })
    })

    describe("on lists that are easy to get wrong", () => {
        it("counts the length of a share that is given again", () => {
            // The second share of id 1 is the first without a zero in front.
            expect(compare(published, "combine", [["8010abcd", "801abcd"]])).toBeUndefined()
            expect(compare(published, "combine", [["8010abcd", "802beef1", "801abcd"]])).toBeUndefined()
            expect(compare(published, "combine", [["3100a", "320bc", "310a"]])).toBe("d8")
            expect(compare(published, "combine", [["3100a", "32abc", "310a"]])).toBeUndefined()
            expect(compare(published, "newShare", [3, ["3100a", "320bc", "310a"]])).toBeTypeOf("string")
        })

        it("reads an array by its entries, whatever its own iterator gives", () => {
            const shares = ["8011c0ffee", "8022c0ffee"]
            const other = [...shares]
            Object.defineProperty(other, Symbol.iterator, {
                value: function* () {
                    yield "8011badbad"
                    yield "8022badbad"
                },
            })
            expect(compare(published, "combine", [other])).toBe(call("combine", [shares]))
            expect(compare(published, "newShare", [3, other])).toBe(call("newShare", [3, shares]))
        })
    })

    describe("where legacy differs from it on purpose", () => {
        it("zeros that build up over several calls are refused by the published package, and not by legacy", () => {
            // 2.x counts the zero bits of its coefficients from one call of
            // share() to the next, until init() or a coefficient that is not
            // zero. Legacy keeps nothing between calls: each call tests its
            // source, and counts from nothing.
            const options = { bits: 8, padLength: 128 }
            const endsInZeros = Uint8Array.from({ length: 16 }, (_, i) => (i < 4 ? 0xa5 : 0))
            const startsWithZeros = Uint8Array.from({ length: 16 }, (_, i) => (i < 4 ? 0 : 0x5a))
            const fill = (bytes: Uint8Array) => (target: Uint8Array) => target.set(bytes.subarray(0, target.length))
            const reference = (bytes: Uint8Array): Outcome => {
                let at = 0
                const source = (target: Uint8Array): void => {
                    fill(bytes.subarray(at))(target)
                    at += target.length
                }
                return outcomeOf(() => referenceShare(published, "c0ffee", 3, 2, options, source).shares)
            }
            const legacy = (bytes: Uint8Array): unknown =>
                withCoefficientBytes(bytes, () => call("share", ["c0ffee", 3, 2, options]))
            try {
                published.init(8)
                const first = reference(endsInZeros)
                // 96 zero bits at the end of one call and 32 at the start of the next.
                const second = reference(startsWithZeros)
                expect("returned" in first && first.returned).toEqual(legacy(endsInZeros))
                expect(String("threw" in second && second.threw)).toBe(
                    "Error: Random number generator returned invalid data.",
                )
                // What legacy returns is what the package returns for those bytes after an init().
                published.init(8)
                const afterInit = reference(startsWithZeros)
                expect("returned" in afterInit && afterInit.returned).toEqual(legacy(startsWithZeros))
            } finally {
                published.init(8)
            }
        })

        it("a String object is a share for both", () => {
            const objects = ["8011c0ffee", "8022c0ffee"].map((made) => new String(made))
            expect(compare(published, "combine", [objects])).toBe(call("combine", [["8011c0ffee", "8022c0ffee"]]))
            expect(compare(published, "newShare", [3, objects])).toBe(
                call("newShare", [3, ["8011c0ffee", "8022c0ffee"]]),
            )
            compare(published, "extractShareComponents", [objects[0]])
        })

        it("a list that is not an array is refused, where the published package reads it as one", () => {
            const likeAList = { length: 2, 0: "8011c0ffee", 1: "8022c0ffee" }
            expect(referenceCall(published, "combine", [likeAList])).toBe(
                call("combine", [["8011c0ffee", "8022c0ffee"]]),
            )
            expect(() => call("combine", [likeAList])).toThrow(SecretsError)
            expect(referenceCall(published, "combine", [""])).toBe("")
            expect(referenceCall(published, "combine", [7])).toBe("")
            expect(() => call("combine", [""])).toThrow(SecretsError)
            expect(() => call("combine", [7])).toThrow(SecretsError)
            expect(referenceCall(published, "newShare", [3, likeAList])).toBe(
                call("newShare", [3, ["8011c0ffee", "8022c0ffee"]]),
            )
            expect(() => call("newShare", [3, likeAList])).toThrow(SecretsError)
        })

        it("a list whose length is not a whole number is refused, where the published package reads what it can", () => {
            // Only an object that stands in for an array can have such a
            // length. The published package takes NaN and -1 for an empty
            // list, and 2.5 and "2" for a list of the entries below them.
            const shares = ["8011c0ffee", "8022c0ffee"]
            // Every index is answered with one of the two shares.
            const claiming = (length: unknown): string[] =>
                new Proxy([...shares], {
                    get: (target, key, receiver) => {
                        if (key === "length") return length
                        if (typeof key === "string" && /^\d+$/.test(key)) return shares[Number(key) % 2]
                        return Reflect.get(target, key, receiver) as unknown
                    },
                })
            const combined = call("combine", [shares])
            const third = call("newShare", [3, shares])
            expect(referenceCall(published, "combine", [claiming(Number.NaN)])).toBe("")
            expect(referenceCall(published, "combine", [claiming(-1)])).toBe("")
            expect(referenceCall(published, "combine", [claiming(2.5)])).toBe(combined)
            expect(referenceCall(published, "combine", [claiming("2")])).toBe(combined)
            expect(referenceCall(published, "newShare", [3, claiming("2")])).toBe(third)
            for (const length of [Number.NaN, -1, 2.5, "2"]) {
                expect(() => call("combine", [claiming(length)]), String(length)).toThrow(SecretsError)
                expect(() => call("newShare", [3, claiming(length)]), String(length)).toThrow(SecretsError)
            }
            // A hole in a real array is refused by both.
            // biome-ignore lint/suspicious/noSparseArray: the hole is the point
            const holed = [shares[0], , shares[1]]
            expect(() => referenceCall(published, "combine", [holed])).toThrow()
            expect(() => call("combine", [holed])).toThrow(SecretsError)
        })

        it("a list of 1,048,575 entries is read, and one of 1,048,576 is refused before any entry is", () => {
            // The most shares the largest field has. Both lists are empty
            // places only, so the one that is read is refused at its first.
            const tooMany = "shares must be an array of at most 1,048,575 shares"
            expect(() => call("combine", [new Array(1_048_575)])).toThrow(
                expect.objectContaining({ code: "ERR_SHARE_FORMAT", index: 0 }),
            )
            expect(() => call("newShare", [3, new Array(1_048_575)])).toThrow(
                expect.objectContaining({ code: "ERR_SHARE_FORMAT", index: 0 }),
            )
            expect(() => call("combine", [new Array(1_048_576)])).toThrow(
                expect.objectContaining({ code: "ERR_ARGUMENT", message: tooMany }),
            )
            expect(() => call("newShare", [3, new Array(1_048_576)])).toThrow(
                expect.objectContaining({ code: "ERR_ARGUMENT", message: tooMany }),
            )
        })

        it("an id that is neither a number nor a string is refused, where the published package converts it", () => {
            const shares = ["8011c0ffee", "8022c0ffee"]
            const third = call("newShare", [3, shares])
            expect(referenceCall(published, "newShare", [[3], shares])).toBe(third)
            expect(referenceCall(published, "newShare", [new String("3"), shares])).toBe(third)
            expect(() => call("newShare", [[3], shares])).toThrow(SecretsError)
            expect(() => call("newShare", [new String("3"), shares])).toThrow(SecretsError)
        })
    })
})
