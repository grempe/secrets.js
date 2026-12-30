import { describe, expect, it } from "vitest"
import { SecretsError } from "../src/errors.ts"
import { combine, extractShareComponents, hex2str, newShare, share, str2hex } from "../src/legacy.ts"
import {
    call,
    checkCombine,
    checkExtract,
    checkLegacy,
    checkNewShare,
    checkRefused,
    checkShare,
    checkText,
    FORMAT,
    type FunctionName,
    type LegacyVectors,
    SOURCE,
    VECTORS,
    withCoefficientBytes,
} from "./conformance/legacy.ts"
import { withoutCrypto, withoutGetRandomValues, withRandomSource } from "./conformance/random.ts"
import { withProperty } from "./planted.ts"

// The legacy entry point: the API of versions 1.x and 2.x (specification
// section 6.3).
//
// What it must do is what 2.1.0 does. The published 2.1.0 only loads under
// Node, so it is compared with directly there (test/node/legacy-*.test.ts).
// Here, on every platform, the comparison is with what 2.1.0 gave when it
// was asked: test/fixtures/legacy-vectors.json. The rest of this file is
// what a recorded case cannot hold: the errors' messages, values that JSON
// cannot carry, and shares made with the platform's own random bytes.

function thrownBy(fn: () => unknown): unknown {
    try {
        fn()
    } catch (error) {
        return error
    }
    throw new Error("nothing was thrown")
}

/** The error of a call that must be refused, as its code, message and index. */
function refusal(name: FunctionName, ...args: unknown[]): { code: string; message: string; index?: number } {
    const error = thrownBy(() => call(name, args))
    if (!(error instanceof SecretsError)) throw new Error(`threw ${String(error)}, not a SecretsError`)
    const { code, message, index } = error
    return { code, message, ...(index === undefined ? {} : { index }) }
}

const argument = (message: string) => ({ code: "ERR_ARGUMENT", message })
const notAShare = (index?: number) => ({
    code: "ERR_SHARE_FORMAT",
    message: "not a share made by version 1.x or 2.x",
    ...(index === undefined ? {} : { index }),
})
const mismatch = (message: string) => ({ code: "ERR_SHARE_MISMATCH", message })

/** The data of a share, without its field size and id. */
const dataOf = (text: string): string => extractShareComponents(text).data

const ALL_BITS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

describe("what 2.1.0 gave, as recorded", () => {
    it("is the file this suite expects", () => {
        expect(VECTORS.format).toBe(FORMAT)
        expect(VECTORS.source).toBe(SOURCE)
        expect(FORMAT).toBe("secrets.js-grempe shares of versions 1.x and 2.x")
        expect(SOURCE).toBe("secrets.js-grempe 2.1.0")
    })

    it("names every case, and no two in a list alike", () => {
        const lists = [
            VECTORS.share,
            VECTORS.combine,
            VECTORS.newShare,
            VECTORS.extractShareComponents,
            VECTORS.str2hex,
            VECTORS.hex2str,
            VECTORS.refused,
        ]
        for (const list of lists) {
            const names = list.map(({ name }) => name)
            expect(names.every((name) => name.length > 0)).toBe(true)
            expect(new Set(names).size).toBe(names.length)
        }
    })

    it("has cases at every field size, in each list where the size matters", () => {
        const sizes = (shares: readonly string[]) => new Set(shares.map((text) => Number.parseInt(text.charAt(0), 36)))
        const all = new Set(ALL_BITS)
        expect(new Set(VECTORS.share.map(({ options }) => options?.bits ?? 8))).toEqual(new Set([0, ...ALL_BITS]))
        expect(sizes(VECTORS.combine.flatMap(({ shares }) => shares.slice(0, 1)))).toEqual(all)
        expect(sizes(VECTORS.newShare.map((entry) => entry.share))).toEqual(all)
        expect(sizes(VECTORS.extractShareComponents.map((entry) => entry.share))).toEqual(all)
    })

    it("share(): the same shares from the same random bytes", () => {
        expect(checkShare()).toBe(60)
    })

    it("combine(): the same result, the secret or not", () => {
        expect(checkCombine()).toBe(318)
    })

    it("newShare(): the same share", () => {
        expect(checkNewShare()).toBe(166)
    })

    it("extractShareComponents(): the same parts", () => {
        expect(checkExtract()).toBe(59)
    })

    it("str2hex() and hex2str(): the same text", () => {
        expect(checkText()).toBe(36)
    })

    it("what 2.1.0 refuses is refused, with a SecretsError", () => {
        expect(checkRefused()).toBe(281)
    })

    it("is 920 cases in all", () => {
        expect(checkLegacy()).toEqual({
            total: 920,
            lines: [
                "60 share() with chosen random bytes",
                "318 combine()",
                "166 newShare()",
                "59 extractShareComponents()",
                "36 str2hex() and hex2str()",
                "281 calls that are refused",
            ],
        })
    })

    describe("a difference is reported, not passed over", () => {
        const first = <T>(list: readonly T[]): T => list[0] as T
        const altered = (change: Partial<LegacyVectors>): LegacyVectors => ({ ...VECTORS, ...change })

        it("another file", () => {
            expect(() => checkLegacy(altered({ format: "something else" }))).toThrow(/^legacy-vectors\.json: not the/)
            expect(() => checkLegacy(altered({ source: "secrets.js-grempe 2.0.0" }))).toThrow(
                /^legacy-vectors\.json: not the/,
            )
        })

        it("other shares", () => {
            const entry = first(VECTORS.share)
            const shares = [...entry.shares.slice(1), "801ab"]
            expect(() => checkShare(altered({ share: [{ ...entry, shares }] }))).toThrow(
                /^legacy share, "defaults: 8 bits, padded to 128 bits": expected \["802/,
            )
        })

        it("random bytes that are not all used", () => {
            const entry = first(VECTORS.share)
            expect(() => checkShare(altered({ share: [{ ...entry, random: `${entry.random}00` }] }))).toThrow(
                "80 random bytes were drawn, and the test supplies 81",
            )
        })

        it("another result", () => {
            const entry = first(VECTORS.combine)
            expect(() => checkCombine(altered({ combine: [{ ...entry, result: "00" }] }))).toThrow(
                'legacy combine, "defaults: the first 3 of 5": expected "00" and found "000102030405060708090a0b0c0d0e0f"',
            )
        })

        it("another new share", () => {
            const entry = first(VECTORS.newShare)
            expect(() => checkNewShare(altered({ newShare: [{ ...entry, share: "3511" }] }))).toThrow(
                /^legacy newShare, "3 bits: share 5, from 3 originals": expected "3511" and found "35/,
            )
        })

        it("other parts", () => {
            const entry = first(VECTORS.extractShareComponents)
            const components = { ...entry.components, id: 2 }
            expect(() => checkExtract(altered({ extractShareComponents: [{ ...entry, components }] }))).toThrow(
                /^legacy extractShareComponents, "3 bits: share 1": expected \{"bits":3,"id":2,/,
            )
        })

        it("other text", () => {
            expect(() => checkText(altered({ str2hex: [{ name: "one", str: "a", hex: "61" }] }))).toThrow(
                'legacy str2hex, "one": expected "61" and found "0061"',
            )
            expect(() => checkText(altered({ hex2str: [{ name: "two", hex: "0061", str: "b" }] }))).toThrow(
                'legacy hex2str, "two": expected "b" and found "a"',
            )
        })

        it("a call that is not refused, or is refused in another way", () => {
            const refused = (entry: LegacyVectors["refused"][number]) => () =>
                checkRefused(altered({ refused: [entry] }))
            expect(refused({ name: "one", function: "str2hex", arguments: ["a"], code: "ERR_ARGUMENT" })).toThrow(
                'legacy refused, "one": returned "0061"',
            )
            expect(refused({ name: "two", function: "str2hex", arguments: [5], code: "ERR_SHARE_FORMAT" })).toThrow(
                'legacy refused, "two": expected {"code":"ERR_SHARE_FORMAT"} and found {"code":"ERR_ARGUMENT"}',
            )
            expect(
                refused({ name: "three", function: "combine", arguments: [["8"]], code: "ERR_SHARE_FORMAT" }),
            ).toThrow(
                'legacy refused, "three": expected {"code":"ERR_SHARE_FORMAT"} and found {"code":"ERR_SHARE_FORMAT","index":0}',
            )
            // Something that is not one of the six functions fails with a TypeError.
            const missing = { name: "four", function: "init" as FunctionName, arguments: [8], code: "ERR_ARGUMENT" }
            expect(refused(missing)).toThrow(/^legacy refused, "four": threw TypeError: .*, not a SecretsError$/)
        })
    })
})

describe("share()", () => {
    it("refuses a wrong argument, and says which", () => {
        const bits = argument("bits must be a whole number from 3 to 20")
        expect(refusal("share", "ab", 3, 2, { bits: 2 })).toEqual(bits)
        expect(refusal("share", "ab", 3, 2, { bits: 21 })).toEqual(bits)
        expect(refusal("share", "ab", 3, 2, { bits: 8.5 })).toEqual(bits)
        expect(refusal("share", "ab", 3, 2, { bits: "8" })).toEqual(bits)
        expect(refusal("share", "ab", 3, 2, { bits: Number.POSITIVE_INFINITY })).toEqual(bits)

        const padLength = argument("padLength must be a whole number from 0 to 1024")
        expect(refusal("share", "ab", 3, 2, { padLength: -1 })).toEqual(padLength)
        expect(refusal("share", "ab", 3, 2, { padLength: 1025 })).toEqual(padLength)
        expect(refusal("share", "ab", 3, 2, { padLength: 1.5 })).toEqual(padLength)
        expect(refusal("share", "ab", 3, 2, { padLength: "128" })).toEqual(padLength)

        const secret = argument("the secret must be a string of hex digits")
        expect(refusal("share", 1234, 3, 2)).toEqual(secret)
        expect(refusal("share", undefined, 3, 2)).toEqual(secret)
        expect(refusal("share", ["ab"], 3, 2)).toEqual(secret)
        expect(refusal("share", "xyz", 3, 2)).toEqual(secret)
        expect(refusal("share", "12 34", 3, 2)).toEqual(secret)
        expect(refusal("share", "0x12", 3, 2)).toEqual(secret)
        expect(refusal("share", "12\n", 3, 2)).toEqual(secret)

        expect(refusal("share", "ab", 1, 2)).toEqual(
            argument("numShares must be a whole number from 2 to 255, at 8 bits"),
        )
        expect(refusal("share", "ab", 256, 2)).toEqual(
            argument("numShares must be a whole number from 2 to 255, at 8 bits"),
        )
        expect(refusal("share", "ab", 2.5, 2)).toEqual(
            argument("numShares must be a whole number from 2 to 255, at 8 bits"),
        )
        expect(refusal("share", "ab", "3", 2)).toEqual(
            argument("numShares must be a whole number from 2 to 255, at 8 bits"),
        )
        expect(refusal("share", "ab", undefined, 2)).toEqual(
            argument("numShares must be a whole number from 2 to 255, at 8 bits"),
        )
        expect(refusal("share", "ab", Number.NaN, 2)).toEqual(
            argument("numShares must be a whole number from 2 to 255, at 8 bits"),
        )
        expect(refusal("share", "ab", 8, 2, { bits: 3 })).toEqual(
            argument("numShares must be a whole number from 2 to 7, at 3 bits"),
        )
        expect(refusal("share", "ab", 1048576, 2, { bits: 20 })).toEqual(
            argument("numShares must be a whole number from 2 to 1048575, at 20 bits"),
        )

        const threshold = argument("threshold must be a whole number from 2 to numShares")
        expect(refusal("share", "ab", 3, 1)).toEqual(threshold)
        expect(refusal("share", "ab", 3, 4)).toEqual(threshold)
        expect(refusal("share", "ab", 3, 2.5)).toEqual(threshold)
        expect(refusal("share", "ab", 3, "2")).toEqual(threshold)
        expect(refusal("share", "ab", 3, undefined)).toEqual(threshold)
        expect(refusal("share", "ab", 3, Number.NaN)).toEqual(threshold)
    })

    it("checks its arguments in a fixed order: options, secret type, numShares, threshold, secret digits", () => {
        expect(refusal("share", 5, 1, 1, { bits: 2, padLength: -1 }).message).toMatch(/^bits must/)
        expect(refusal("share", 5, 1, 1, { padLength: -1 }).message).toMatch(/^padLength must/)
        expect(refusal("share", 5, 1, 1).message).toMatch(/^the secret must/)
        expect(refusal("share", "xyz", 1, 1).message).toMatch(/^numShares must/)
        expect(refusal("share", "xyz", 3, 1).message).toMatch(/^threshold must/)
        expect(refusal("share", "xyz", 3, 2).message).toMatch(/^the secret must/)
    })

    it("takes its numbers at their limits", () => {
        expect(share("ab", 2, 2)).toHaveLength(2)
        expect(share("ab", 255, 255, { padLength: 8 })).toHaveLength(255)
        expect(share("ab", 7, 2, { bits: 3 })).toHaveLength(7)
        expect(share("ab", 3, 3, { bits: 20, padLength: 1 })).toHaveLength(3)
        expect(share("ab", 2, 2, { padLength: 1 })).toHaveLength(2)
        expect(share("ab", 2, 2, { padLength: 1024 })).toHaveLength(2)
    })

    it("takes options that are not given, in any of the ways 2.x does", () => {
        const random = Uint8Array.from({ length: 16 }, (_, i) => 17 * i + 3)
        const made = (options?: unknown) => withCoefficientBytes(random, () => call("share", ["c0ffee", 3, 2, options]))
        const expected = made()
        expect(expected).toHaveLength(3)
        expect(made({})).toEqual(expected)
        expect(made({ bits: 8, padLength: 128 })).toEqual(expected)
        expect(made({ bits: undefined, padLength: undefined })).toEqual(expected)
        expect(made({ bits: 0, padLength: 0 })).toEqual(expected)
        expect(made({ bits: Number.NaN, padLength: Number.NaN })).toEqual(expected)
        expect(made({ bits: null, padLength: null })).toEqual(expected)
        expect(made({ bits: false, padLength: "" })).toEqual(expected)
        expect(made({ bits: "", padLength: false })).toEqual(expected)
        expect(made({ other: 3, BITS: 10 })).toEqual(expected)
        expect(made([])).toEqual(expected)
    })

    it("refuses options that are not an object", () => {
        const options = argument("options must be an object")
        expect(refusal("share", "ab", 3, 2, null)).toEqual(options)
        expect(refusal("share", "ab", 3, 2, 128)).toEqual(options)
        expect(refusal("share", "ab", 3, 2, "bits")).toEqual(options)
        expect(refusal("share", "ab", 3, 2, true)).toEqual(options)
        expect(refusal("share", "ab", 3, 2, false)).toEqual(options)
        expect(refusal("share", "ab", 3, 2, 0)).toEqual(options)
        expect(refusal("share", "ab", 3, 2, () => ({ bits: 10 }))).toEqual(options)
        // Before anything else is looked at.
        expect(refusal("share", 5, 1, 1, null)).toEqual(options)
    })

    it("reads an option only as the object's own property, and once", () => {
        const prototype = Object.prototype as { bits?: number; padLength?: number }
        const random = Uint8Array.from({ length: 16 }, (_, i) => 5 * i + 1)
        const expected = withCoefficientBytes(random, () => share("c0ffee", 3, 2))
        prototype.bits = 10
        prototype.padLength = 8
        try {
            expect(withCoefficientBytes(random, () => share("c0ffee", 3, 2))).toEqual(expected)
            expect(withCoefficientBytes(random, () => share("c0ffee", 3, 2, {}))).toEqual(expected)
            expect(withCoefficientBytes(random, () => share("c0ffee", 3, 2, Object.create({ bits: 12 })))).toEqual(
                expected,
            )
        } finally {
            delete prototype.bits
            delete prototype.padLength
        }

        const reads: string[] = []
        const options = {
            get bits() {
                reads.push("bits")
                return 10
            },
            get padLength() {
                reads.push("padLength")
                return 16
            },
        }
        const shares = share("c0ffee", 3, 2, options)
        expect(reads).toEqual(["bits", "padLength"])
        expect(shares.map((text) => text.slice(0, 4))).toEqual(["A001", "A002", "A003"])
        // 25 bits of secret and marker, padded to 32, in four elements of 10 bits: 10 hex digits.
        expect(shares.map((text) => text.length)).toEqual([14, 14, 14])
    })

    it("keeps no setting between calls", () => {
        expect(share("ab", 2, 2, { bits: 12, padLength: 4 }).map((text) => text.slice(0, 4))).toEqual(["C001", "C002"])
        expect(share("ab", 2, 2).map((text) => text.slice(0, 3))).toEqual(["801", "802"])
    })

    it("writes the field size in upper case, the id in as many hex digits as the highest id, and data in lower case", () => {
        const expected: readonly (readonly [number, string])[] = [
            [3, "37"],
            [4, "4f"],
            [5, "51f"],
            [8, "8ff"],
            [9, "90ff"],
            [10, "A0ff"],
            [12, "C0ff"],
            [13, "D00ff"],
            [16, "G00ff"],
            [17, "H000ff"],
            [20, "K000ff"],
        ]
        for (const [bits, start] of expected) {
            const count = Math.min(255, 2 ** bits - 1)
            const shares = share("ABCDEF", count, 2, { bits })
            const last = shares[count - 1] as string
            expect(last.slice(0, start.length)).toBe(start)
            expect(last.slice(1)).toMatch(/^[0-9a-f]+$/)
        }
    })

    it("makes shares as long as the padding says, whatever the secret is", () => {
        // Id digits apart: the padded number of bits, in whole field elements, in whole hex digits.
        const length = (secret: string, options?: { bits?: number; padLength?: number }) =>
            dataOf(share(secret, 2, 2, options)[0] as string).length
        expect(length("")).toBe(32)
        expect(length("ab")).toBe(32)
        expect(length("ab".repeat(15))).toBe(32)
        // 31 digits and the marker bit are 125 bits: the last that fit in 128.
        expect(length("f".repeat(31))).toBe(32)
        expect(length("f".repeat(32))).toBe(64)
        expect(length("ab", { padLength: 1 })).toBe(4)
        expect(length("ab", { padLength: 8 })).toBe(4)
        expect(length("ab", { padLength: 9 })).toBe(4)
        expect(length("ab", { padLength: 17 })).toBe(6)
        expect(length("ab", { padLength: 1024 })).toBe(256)
        expect(length("ab", { bits: 3, padLength: 1 })).toBe(3)
        expect(length("ab", { bits: 3 })).toBe(33)
        expect(length("ab", { bits: 20 })).toBe(35)
        expect(length("", { bits: 20, padLength: 1 })).toBe(5)
        expect(length("", { bits: 3, padLength: 1 })).toBe(1)
    })

    it("draws whole bytes for each coefficient, and uses the first hex digits that hold the field's bits", () => {
        // An empty secret that is not padded is the number 1, in one field
        // element. With 2 of 2, share 1 is that 1 with the one coefficient
        // added to it.
        const coefficient = (bits: number, bytes: number[]): number => {
            const shares = withCoefficientBytes(Uint8Array.from(bytes), () => share("", 2, 2, { bits, padLength: 1 }))
            return Number.parseInt(dataOf(shares[0] as string), 16) ^ 1
        }
        expect(coefficient(8, [0xab])).toBe(0xab)
        expect(coefficient(8, [0x00])).toBe(0)
        expect(coefficient(7, [0xff])).toBe(0x7f)
        expect(coefficient(5, [0xe0])).toBe(0)
        expect(coefficient(5, [0x95])).toBe(0x15)
        // One hex digit holds the bits: the second digit is not used.
        expect(coefficient(4, [0xa5])).toBe(0xa)
        expect(coefficient(3, [0xff])).toBe(7)
        expect(coefficient(3, [0x5f])).toBe(5)
        expect(coefficient(3, [0x8f])).toBe(0)
        // Three digits of four.
        expect(coefficient(12, [0xab, 0xcd])).toBe(0xabc)
        expect(coefficient(9, [0xff, 0xf0])).toBe(0x1ff)
        expect(coefficient(9, [0x80, 0x0f])).toBe(0)
        expect(coefficient(11, [0x12, 0x34])).toBe(0x123)
        // All four.
        expect(coefficient(16, [0xab, 0xcd])).toBe(0xabcd)
        expect(coefficient(13, [0xff, 0xff])).toBe(0x1fff)
        expect(coefficient(13, [0xe0, 0x01])).toBe(1)
        // Five digits of six.
        expect(coefficient(20, [0x12, 0x34, 0x56])).toBe(0x12345)
        expect(coefficient(17, [0xff, 0xff, 0xf0])).toBe(0x1ffff)
        expect(coefficient(17, [0x00, 0x00, 0x1f])).toBe(1)
    })

    it("draws for every field element of the padded secret, threshold − 1 coefficients each", () => {
        const drawn = (threshold: number, options: { bits?: number; padLength?: number }): number[] => {
            const calls: number[] = []
            withRandomSource(
                (bytes) => {
                    calls.push(bytes.length)
                    bytes.fill(0x5a)
                },
                () => share("abcdef", 5, threshold, options),
            )
            return calls
        }
        // First the 16 bytes that test the source, at every setting.
        expect(drawn(2, {})).toEqual([16, ...Array.from({ length: 16 }, () => 1)])
        expect(drawn(5, {})).toEqual([16, ...Array.from({ length: 16 }, () => 4)])
        expect(drawn(3, { padLength: 8 })).toEqual([16, 2, 2, 2, 2])
        expect(drawn(3, { bits: 3, padLength: 1 })).toEqual([16, ...Array.from({ length: 9 }, () => 2)])
        expect(drawn(3, { bits: 12, padLength: 1 })).toEqual([16, 4, 4, 4])
        expect(drawn(4, { bits: 20, padLength: 1 })).toEqual([16, 9, 9])
    })

    describe("and a random source that gives only zeros", () => {
        const onlyZeros = {
            code: "ERR_NO_RANDOM",
            message: "crypto.getRandomValues() returned only zeros, 128 zero bits in a row",
        }
        /** A source that returns without filling anything, as a broken stub does. */
        const fillsNothing = (): void => {}
        const zeros = (count: number, value = 0): number[] => Array.from({ length: count }, () => value)
        /** The bytes 2.x under Node would draw for these coefficients, with the bits it does not use set. */
        const bytesOf = (bits: number, coefficients: readonly number[]): Uint8Array => {
            const each = Math.ceil(bits / 8)
            const unused = 8 * each - 4 * Math.ceil(bits / 4)
            const bytes = new Uint8Array(each * coefficients.length)
            coefficients.forEach((coefficient, c) => {
                let value = coefficient * 2 ** unused + (2 ** unused - 1)
                for (let b = each; b !== 0; b--) {
                    bytes[c * each + b - 1] = value % 256
                    value = Math.floor(value / 256)
                }
            })
            return bytes
        }
        /** share() of an empty secret, 2 of 2, which draws exactly these coefficients, one for each field element. */
        const drawing = (coefficients: readonly number[], bits = 8): string[] =>
            withCoefficientBytes(bytesOf(bits, coefficients), () =>
                share("", 2, 2, { bits, padLength: bits * coefficients.length }),
            )

        describe("tests its source with 16 bytes that it uses for nothing else", () => {
            it.each(ALL_BITS)("and refuses one that fills nothing, on the first call, at %i bits", (bits) => {
                for (const padLength of [1, 8, 128]) {
                    const asked: number[] = []
                    const refused = withRandomSource(
                        (bytes) => {
                            asked.push(bytes.length)
                            fillsNothing()
                        },
                        () => refusal("share", "c0ffee", 3, 2, { bits, padLength }),
                    )
                    expect(refused, `padLength ${padLength}`).toEqual(onlyZeros)
                    // Refused on those 16 bytes: no coefficient was drawn.
                    expect(asked).toEqual([16])
                }
            })

            it("and takes one that gives a single one bit, wherever it is", () => {
                const coefficients = Uint8Array.of(0xab, 0xcd, 0xef, 0x12)
                const expected = withCoefficientBytes(coefficients, () => share("c0ffee", 3, 2, { padLength: 16 }))
                expect(expected).toHaveLength(3)
                for (let bit = 0; bit < 128; bit++) {
                    const probe = new Uint8Array(16)
                    probe[bit >> 3] = 1 << (bit & 7)
                    const made = withCoefficientBytes(
                        coefficients,
                        () => share("c0ffee", 3, 2, { padLength: 16 }),
                        probe,
                    )
                    // The same shares whatever those 16 bytes are: they are not used.
                    expect(made, `bit ${bit}`).toEqual(expected)
                }
                const full = new Uint8Array(16).fill(0xff)
                expect(
                    withCoefficientBytes(coefficients, () => share("c0ffee", 3, 2, { padLength: 16 }), full),
                ).toEqual(expected)
            })

            it("after the arguments are checked, and before any coefficient is drawn", () => {
                expect(withRandomSource(fillsNothing, () => refusal("share", "xyz", 3, 2)).code).toBe("ERR_ARGUMENT")
                expect(withRandomSource(fillsNothing, () => refusal("share", "ab", 3, 4)).code).toBe("ERR_ARGUMENT")
                expect(withRandomSource(fillsNothing, () => refusal("share", "ab", 3, 2)).code).toBe("ERR_NO_RANDOM")
            })
        })

        // The rule of 2.x since 2.0.1. A coefficient of zero is used like any
        // other, and 128 zero bits in a row are refused.
        describe("counts the zero bits its coefficients hold in a row", () => {
            it("and refuses the 128th, and not the 127th", () => {
                // 15 zero coefficients of 8 bits, and one that is not zero: 127 zero bits and a one.
                const shares = drawing([...zeros(15), 0x01])
                expect(shares.map(dataOf)).toEqual([
                    "01000000000000000000000000000001",
                    "02000000000000000000000000000001",
                ])
                expect(() => drawing(zeros(16))).toThrow(SecretsError)
                expect(thrownBy(() => drawing(zeros(16)))).toMatchObject(onlyZeros)
            })

            it.each(ALL_BITS)("in whole coefficients, at %i bits", (bits) => {
                // As many zero coefficients as stay under 128 bits.
                const most = Math.ceil(128 / bits) - 1
                expect(thrownBy(() => drawing(zeros(most + 1), bits))).toMatchObject(onlyZeros)
                expect(drawing([...zeros(most), 1], bits)).toHaveLength(2)
                // A coefficient with any one bit set is not zero, and starts the count again.
                for (let bit = 0; bit < bits; bit++) {
                    const made = drawing([...zeros(most), 2 ** bit, ...zeros(most)], bits)
                    expect(made, `bit ${bit}`).toHaveLength(2)
                    expect(thrownBy(() => drawing([2 ** bit, ...zeros(most + 1)], bits))).toMatchObject(onlyZeros)
                }
            })

            it("by the coefficient, not by the bytes: bits of a byte that are not used do not count", () => {
                // At 3 bits the coefficient is in the first hex digit of a byte.
                const at3 = (byte: number) =>
                    withCoefficientBytes(new Uint8Array(43).fill(byte), () =>
                        share("", 2, 2, { bits: 3, padLength: 129 }),
                    )
                expect(thrownBy(() => at3(0x0f))).toMatchObject(onlyZeros)
                // The highest bit of a hex digit is above a field of 3 bits.
                expect(thrownBy(() => at3(0x8f))).toMatchObject(onlyZeros)
                expect(at3(0x20)).toHaveLength(2)
            })

            it("in the order they are drawn, when a field element has more than one", () => {
                // 3 of 3 at 8 bits: two coefficients for each of 9 field elements.
                const made = (bytes: number[]) =>
                    withCoefficientBytes(Uint8Array.from(bytes), () => share("a".repeat(17), 3, 3, { padLength: 8 }))
                // One, then 16 zeros in a row, then a one.
                expect(thrownBy(() => made([1, 0, ...zeros(14), 0, 1]))).toMatchObject(onlyZeros)
                // Zero, a one, 14 zeros, a one, a zero: no 16 in a row.
                expect(made([0, 1, ...zeros(14), 1, 0])).toHaveLength(3)
            })

            it("and starts again at any coefficient that is not zero", () => {
                expect(drawing([...zeros(15), 0x80, ...zeros(15), 0x01, ...zeros(15), 0xff])).toHaveLength(2)
                expect(drawing([...zeros(15), 0x02, ...zeros(15)])).toHaveLength(2)
                // At 20 bits: five zeros, the highest bit alone, and two more zeros.
                expect(drawing([0, 0, 0, 0, 0, 0x80000, 0, 0], 20)).toHaveLength(2)
            })

            it("and starts at nothing in every call: nothing is kept between calls", () => {
                // 15 zero coefficients at the end of one call, and 15 more at the start of the next.
                expect(drawing([0x07, ...zeros(15)])).toHaveLength(2)
                expect(drawing([...zeros(15), 0x07])).toHaveLength(2)
                expect(drawing([0x00])).toHaveLength(2)
                // A call that was refused leaves nothing behind either.
                expect(thrownBy(() => drawing(zeros(16)))).toMatchObject(onlyZeros)
                expect(drawing(zeros(15))).toHaveLength(2)
            })
        })
    })

    // The README and the guide name the errors that are not the library's
    // and pass through as they are. These are two of the three kinds. The
    // third is the engine's own for a result too long to hold. No test here
    // makes one: the smallest call that does, str2hex() of 44,800,000
    // characters at 6 bytes each, takes 3 GB and gives the RangeError
    // "Invalid string length" under Node.js.
    it("lets the random source's own error through, and the error of the caller's own getter", () => {
        const sources = new TypeError("the random source's own")
        const thrown = thrownBy(() =>
            withRandomSource(
                () => {
                    throw sources
                },
                () => share("ab", 3, 2),
            ),
        )
        expect(thrown).toBe(sources)

        const callers = new RangeError("the caller's own")
        const options = {
            get bits(): number {
                throw callers
            },
        }
        expect(thrownBy(() => share("ab", 3, 2, options))).toBe(callers)
        const list = new Proxy(share("ab", 3, 2), {
            get() {
                throw callers
            },
        })
        expect(thrownBy(() => combine(list))).toBe(callers)
        expect(thrownBy(() => newShare(4, list))).toBe(callers)
    })

    it("throws ERR_NO_RANDOM on a platform with no random source, after it has checked its arguments", () => {
        const noRandom = {
            code: "ERR_NO_RANDOM",
            message: "crypto.getRandomValues() is not available on this platform",
        }
        expect(withoutCrypto(() => refusal("share", "ab", 3, 2))).toEqual(noRandom)
        expect(withoutGetRandomValues(() => refusal("share", "ab", 3, 2, { bits: 20 }))).toEqual(noRandom)
        expect(withoutCrypto(() => refusal("share", "ab", 3, 4)).code).toBe("ERR_ARGUMENT")
        expect(withoutCrypto(() => refusal("share", "xyz", 3, 2)).code).toBe("ERR_ARGUMENT")
    })

    it.each(ALL_BITS)(
        "at %i bits, makes shares that combine to the secret, with the platform's random bytes",
        (bits) => {
            const max = 2 ** bits - 1
            const secret = "00f1e2d3c4b5a6978".slice(0, 1 + (bits % 17))
            const numShares = Math.min(max, 6)
            const threshold = Math.min(numShares, 2 + (bits % 3))
            const shares = share(secret, numShares, threshold, { bits, padLength: 1 + 7 * bits })
            expect(shares).toHaveLength(numShares)
            expect(new Set(shares).size).toBe(numShares)
            for (const [index, text] of shares.entries()) {
                expect(extractShareComponents(text)).toEqual({ bits, id: index + 1, data: dataOf(text) })
            }
            expect(combine(shares)).toBe(secret)
            expect(combine(shares.slice(numShares - threshold))).toBe(secret)
            expect(combine(shares.slice(0, threshold).reverse())).toBe(secret)

            // Other shares of the same secret differ, and combine with these.
            const others = share(secret, numShares, threshold, { bits, padLength: 1 + 7 * bits })
            expect(others).not.toEqual(shares)
            expect(combine(others.slice(0, threshold))).toBe(secret)

            // New shares, and new shares made from new shares.
            const first = newShare(max, shares.slice(0, threshold))
            const second = newShare((max - 1).toString(16), [first, ...shares.slice(1, threshold)])
            expect(extractShareComponents(first).id).toBe(max)
            expect(extractShareComponents(second).id).toBe(max - 1)
            expect(combine([first, second, ...shares.slice(2, threshold)])).toBe(secret)
            expect(newShare(1, [first, ...shares.slice(1, threshold)])).toBe(shares[0])
        },
    )
})

describe("combine() and newShare()", () => {
    // 3 of 5 at the defaults, and 2 of 3 at 10 bits, from the recorded cases.
    const recorded = (name: string) => VECTORS.share.find((entry) => entry.name === name)?.shares as unknown
    const five = recorded("defaults: 8 bits, padded to 128 bits") as [string, string, string, string, string]
    const secret = "000102030405060708090a0b0c0d0e0f"
    const ten = recorded("10 bits: shares to mix with others") as [string, string, string]

    it("refuses a list that is not an array", () => {
        const shares = argument("shares must be an array")
        expect(refusal("combine", five[0])).toEqual(shares)
        expect(refusal("combine", undefined)).toEqual(shares)
        expect(refusal("combine", null)).toEqual(shares)
        expect(refusal("combine", "")).toEqual(shares)
        expect(refusal("combine", 0)).toEqual(shares)
        expect(refusal("combine", {})).toEqual(shares)
        expect(refusal("combine", { length: 3, 0: five[0], 1: five[1], 2: five[2] })).toEqual(shares)
        expect(refusal("combine", new Set(five))).toEqual(shares)
        expect(refusal("newShare", 9, five[0])).toEqual(shares)
        expect(refusal("newShare", 9, undefined)).toEqual(shares)
        expect(refusal("newShare", 9, { length: 3, 0: five[0], 1: five[1], 2: five[2] })).toEqual(shares)
    })

    it("refuses what is not a share, and says where in the list it is", () => {
        expect(refusal("combine", [five[0], "8", five[2]])).toEqual(notAShare(1))
        expect(refusal("combine", ["", five[1], five[2]])).toEqual(notAShare(0))
        expect(refusal("combine", [five[0], five[1], five[2], `${five[3]} `])).toEqual(notAShare(3))
        expect(refusal("combine", [five[0], five[1], undefined])).toEqual(notAShare(2))
        expect(refusal("combine", [five[0], 801, five[2]])).toEqual(notAShare(1))
        expect(refusal("combine", [five[0], [five[1]], five[2]])).toEqual(notAShare(1))
        expect(refusal("combine", [five[0], { toString: () => five[1], valueOf: () => five[1] }])).toEqual(notAShare(1))
        expect(refusal("combine", [five[0], five[1], "junk", ""])).toEqual(notAShare(2))
        expect(refusal("newShare", 9, [five[0], five[1], "801"])).toEqual(notAShare(2))
        expect(refusal("newShare", 9, [null])).toEqual(notAShare(0))
        // A place in the list that was never filled is a missing share, not one to skip.
        const holes: unknown[] = [five[0], five[1], five[2]]
        holes[5] = five[3]
        expect(refusal("combine", holes)).toEqual(notAShare(3))
        expect(refusal("newShare", 9, holes)).toEqual(notAShare(3))
    })

    it("takes a String object for a share, as 2.x does", () => {
        const objects = five.slice(0, 3).map((text) => new String(text))
        expect(call("combine", [objects])).toBe(secret)
        expect(call("combine", [[five[0], objects[1], five[2]]])).toBe(secret)
        expect(call("newShare", [4, objects])).toBe(five[3])
        expect(call("extractShareComponents", [objects[0]])).toEqual(extractShareComponents(five[0]))
    })

    it("refuses shares that cannot belong together, and says why", () => {
        const bits = mismatch("the shares were made with different bits settings")
        expect(refusal("combine", [five[0], ten[0]])).toEqual(bits)
        expect(refusal("combine", [ten[0], ten[1], five[0]])).toEqual(bits)
        expect(refusal("newShare", 9, [five[0], five[1], ten[2]])).toEqual(bits)

        const twice = mismatch("two shares have the same id and different data")
        const changed = `${five[0].slice(0, -1)}${five[0].endsWith("0") ? "1" : "0"}`
        expect(refusal("combine", [five[0], five[1], changed])).toEqual(twice)
        expect(refusal("combine", [changed, five[0]])).toEqual(twice)
        expect(refusal("newShare", 9, [five[0], five[1], five[2], changed])).toEqual(twice)

        const lengths = mismatch("the shares have different lengths")
        expect(refusal("combine", [five[0], five[1].slice(0, -2), five[2]])).toEqual(lengths)
        expect(refusal("combine", [five[0].slice(0, -2), five[1], five[2]])).toEqual(lengths)
        expect(refusal("combine", [five[0], five[1], `80300${five[2].slice(3)}`])).toEqual(lengths)
        expect(refusal("newShare", 9, [five[0], five[1], five[2].slice(0, -2)])).toEqual(lengths)
        // The same share again with zeros in front: its id is known, and at 8 bits its length is still wrong.
        expect(refusal("combine", [five[0], five[1], five[2], `80100${five[0].slice(3)}`])).toEqual(lengths)
        // And again without a zero that it had in front: shorter than the first.
        expect(refusal("combine", ["8010abcd", "801abcd"])).toEqual(lengths)
        expect(refusal("combine", ["8010abcd", "802beef1", "801abcd"])).toEqual(lengths)
        expect(refusal("newShare", 3, ["8010abcd", "802beef1", "801abcd"])).toEqual(lengths)

        // Shares are read in order, and each is judged as it is read: the first fault in the list is the one reported.
        expect(refusal("combine", [five[0], ten[0], "junk"])).toEqual(bits)
        expect(refusal("combine", [five[0], changed, "junk"])).toEqual(twice)
        expect(refusal("combine", [five[0], "junk", ten[0]])).toEqual(notAShare(1))
        // The lengths are compared when all have been read.
        expect(refusal("combine", [five[0], five[1].slice(0, -2), "junk"])).toEqual(notAShare(2))
    })

    it("where bits is not a multiple of 4, takes zeros in front of a share and nothing else", () => {
        const [a, b] = ten
        const longer = (text: string, digits: string) => `${text.slice(0, 4)}${digits}${text.slice(4)}`
        expect(combine([a, b])).toBe("abcd")
        expect(combine([longer(a, "000"), b])).toBe("abcd")
        expect(combine([a, longer(b, "0")])).toBe("abcd")
        expect(combine([a, b, longer(a, "00000000")])).toBe("abcd")
        expect(refusal("combine", [longer(a, "1"), b])).toEqual(mismatch("the shares have different lengths"))
        expect(refusal("combine", [a, longer(b, "001")])).toEqual(mismatch("the shares have different lengths"))
        // A share given again with other digits in front is another share under the same id.
        expect(refusal("combine", [a, b, longer(a, "1")])).toEqual(
            mismatch("two shares have the same id and different data"),
        )
        // At 3 bits. A repeated share counts toward the shortest length like any other.
        expect(combine(["3100a", "320bc", "310a"])).toBe("d8")
        expect(refusal("combine", ["3100a", "32abc", "310a"])).toEqual(mismatch("the shares have different lengths"))
    })

    it("counts a share once however often it is given, in either case", () => {
        const upper = five.map((text) => text.toUpperCase())
        expect(combine([five[0], five[0], five[1], five[2], five[1]])).toBe(secret)
        expect(combine([five[0], upper[0] as string, five[1], upper[2] as string])).toBe(secret)
        expect(combine(upper.slice(1, 4))).toBe(secret)
        expect(newShare(5, [upper[0] as string, five[1], five[0], upper[2] as string])).toBe(five[4])
        // Twice the same share is still one share: too few, and a wrong result.
        expect(combine([five[0], five[0], five[1], five[1]])).not.toBe(secret)
    })

    it("gives a wrong result and no error for too few shares, in the form 2.x gives it", () => {
        const few = combine(five.slice(0, 2))
        expect(few).not.toBe(secret)
        expect(few).toMatch(/^[0-9a-f]*$/)
        expect(combine(five.slice(0, 1))).toMatch(/^[0-9a-f]*$/)
        expect(combine([])).toBe("")
    })

    it("gives back the zeros of shares that hold no marker, as 2.x does", () => {
        expect(combine(["80100", "80200"])).toBe("00")
        // 5 digits are 20 bits, which take 7 elements of 3 bits: 21 bits, and so 6 digits.
        expect(combine(["3100000", "3200000"])).toBe("000000")
        expect(combine(["K000010000000000", "K000020000000000"])).toBe("0000000000")
        expect(combine(["80101", "80201"])).toBe("")
        expect(combine(["80103", "80203"])).toBe("1")
        expect(combine(["801ff", "802ff"])).toBe("7f")
        // The marker is the highest bit that is set, in whichever field element it is.
        expect(combine(["K0000100001fffff", "K0000200001fffff"])).toBe("fffff")
        expect(combine(["K0000100002abcde", "K0000200002abcde"])).toBe("0abcde")
        expect(combine(["K000018000000000", "K000028000000000"])).toBe("0000000000")
    })

    it("reads the list by its length and its entries, each of them once, and not through its iterator", () => {
        const good = five.slice(0, 3)
        // An array whose own iterator gives other shares, and one whose iterator never ends.
        const other = [...good]
        Object.defineProperty(other, Symbol.iterator, {
            value: function* () {
                yield ten[0]
                yield ten[1]
            },
        })
        expect(combine(other)).toBe(secret)
        expect(newShare(4, other)).toBe(five[3])
        const endless = [...good]
        Object.defineProperty(endless, Symbol.iterator, {
            value: function* () {
                for (;;) yield five[0]
            },
        })
        expect(combine(endless)).toBe(secret)
        expect(newShare(5, endless)).toBe(five[4])

        const reads: string[] = []
        const watched = new Proxy([...good], {
            get(target, key, receiver) {
                if (typeof key === "string") reads.push(key)
                return Reflect.get(target, key, receiver) as unknown
            },
        })
        expect(combine(watched)).toBe(secret)
        expect(reads).toEqual(["length", "0", "1", "2"])
        reads.length = 0
        expect(newShare(4, watched)).toBe(five[3])
        expect(reads).toEqual(["length", "0", "1", "2"])
        // A list that is empty when its length is read is empty, whatever it holds.
        reads.length = 0
        const empty = new Proxy([...good], {
            get(target, key, receiver) {
                if (typeof key === "string") reads.push(key)
                return key === "length" ? 0 : (Reflect.get(target, key, receiver) as unknown)
            },
        })
        expect(combine(empty)).toBe("")
        expect(refusal("newShare", 4, empty)).toEqual(argument("shares must hold at least one share"))
        expect(reads).toEqual(["length", "length"])
    })

    // Specification section 6.1, as the main entry point reads a list: a
    // place that was never filled is not a share, and nothing on a
    // prototype can stand in for it.
    it("has no share where the list has a hole, whatever a prototype has at that position", () => {
        // biome-ignore lint/suspicious/noSparseArray: the hole is the point
        const holed = [five[0], , five[2]] as string[]
        const refused = { code: "ERR_SHARE_FORMAT", index: 1 }
        // Without anything planted, and first: see planted-entries.test.ts.
        expect(refusal("combine", holed)).toEqual(notAShare(1))
        expect(refusal("newShare", 4, holed)).toEqual(notAShare(1))
        for (const target of [Array.prototype, Object.prototype]) {
            // The missing share of the set, and a share of another secret.
            for (const planted of [five[1], ten[0]]) {
                const thrown = withProperty(target, "1", { value: planted, writable: true }, () => [
                    thrownBy(() => combine(holed)),
                    thrownBy(() => newShare(4, holed)),
                ])
                expect(thrown[0]).toBeInstanceOf(SecretsError)
                expect(thrown[0]).toMatchObject(refused)
                expect(thrown[1]).toMatchObject(refused)
            }
            // A getter there is never asked, so what it throws never comes out.
            let asked = 0
            const getter = {
                get(): never {
                    asked++
                    throw new RangeError("planted")
                },
            }
            const thrown = withProperty(target, "1", getter, () => [
                thrownBy(() => combine(holed)),
                thrownBy(() => newShare(4, holed)),
            ])
            expect(thrown[0]).toMatchObject(refused)
            expect(thrown[1]).toMatchObject(refused)
            expect(asked).toBe(0)
        }
        // With the place filled, the same plants change nothing.
        const whole = [five[0], five[1], five[2]]
        const results = withProperty(Array.prototype, "1", { value: ten[0], writable: true }, () => [
            combine(whole),
            newShare(4, whole),
        ])
        expect(results).toEqual([secret, five[3]])
    })

    it("refuses a list whose length is not a whole number of shares there can be, and reads nothing more of it", () => {
        const refused = argument("shares must be an array of at most 1,048,575 shares")
        // A real array has none of these lengths but the last two. An object
        // that stands in for one can claim any, and a list that long, or
        // one without an end, would never be read to its end.
        const lengths = [Number.NaN, 2.5, -1, "2", Number.POSITIVE_INFINITY, 4_294_967_295, 1_048_576]
        for (const length of lengths) {
            const reads: string[] = []
            const list = new Proxy([five[0], five[1], five[2]], {
                get(_target, key) {
                    if (typeof key === "string") reads.push(key)
                    return key === "length" ? length : five[Number(key) % 3]
                },
            })
            expect(refusal("combine", list), String(length)).toEqual(refused)
            expect(refusal("newShare", 4, list), String(length)).toEqual(refused)
            expect(reads, String(length)).toEqual(["length", "length"])
        }
        // An array that long with nothing in it is refused the same.
        expect(refusal("combine", new Array(1_048_576))).toEqual(refused)
        // A list far longer than the number of its different shares is fine.
        const repeated = Array.from({ length: 600 }, (_, i) => five[i % 3] as string)
        expect(combine(repeated)).toBe(secret)
        expect(newShare(4, repeated)).toBe(five[3])
    })

    it("does not change the list it is given", () => {
        const given = [five[4], five[0], five[2], five[0]]
        const copy = [...given]
        expect(combine(given)).toBe(secret)
        expect(newShare(2, given)).toBe(five[1])
        expect(given).toEqual(copy)
        expect(combine(Object.freeze([...five]))).toBe(secret)
    })

    describe("newShare()", () => {
        it("takes the id as a number without its fraction, or as hex text", () => {
            const good = five.slice(0, 3)
            expect(newShare(4, good)).toBe(five[3])
            expect(newShare(4.9, good)).toBe(five[3])
            expect(newShare("4", good)).toBe(five[3])
            expect(newShare("04", good)).toBe(five[3])
            expect(newShare(" 4.9", good)).toBe(five[3])
            expect(newShare("0x4", good)).toBe(five[3])
            expect(newShare(1.999, good)).toBe(five[0])
            expect(newShare("ff", good).slice(0, 3)).toBe("8ff")
            expect(newShare("FF", good)).toBe(newShare(255, good))
            expect(newShare(255.5, good)).toBe(newShare(255, good))
            expect(newShare("10", good)).toBe(newShare(16, good))
        })

        it("for the id of a share it was given, returns that share written anew", () => {
            // In lower case.
            expect(newShare(1, ["801ABCD", "802beef"])).toBe("801abcd")
            // With zeros in front up to a whole number of field elements: two of 10 bits, and six of 3.
            expect(newShare(1, ["A001abc", "A002def"])).toBe("A00100abc")
            expect(newShare(1, ["31000a", "3200b"])).toBe("310000a")
            expect(newShare(2, ["31000a", "3200b"])).toBe("320000b")
        })

        it("refuses an id that is neither a number nor a string, before it looks at the shares", () => {
            const id = argument("id must be a number, or a string holding one in hex")
            const good = five.slice(0, 3)
            expect(refusal("newShare", undefined, good)).toEqual(id)
            expect(refusal("newShare", null, good)).toEqual(id)
            expect(refusal("newShare", true, good)).toEqual(id)
            expect(refusal("newShare", false, good)).toEqual(id)
            expect(refusal("newShare", [5], good)).toEqual(id)
            expect(refusal("newShare", { valueOf: () => 5 }, good)).toEqual(id)
            expect(refusal("newShare", new String("5"), good)).toEqual(id)
            expect(refusal("newShare", BigInt(5), good)).toEqual(id)
            expect(refusal("newShare", null, "not a list")).toEqual(id)
        })

        it("refuses an id outside the field, which the first share gives, before it reads the others", () => {
            const good = five.slice(0, 3)
            const eight = argument("id must be from 1 to 255 for shares made at 8 bits")
            expect(refusal("newShare", 0, good)).toEqual(eight)
            expect(refusal("newShare", 256, good)).toEqual(eight)
            expect(refusal("newShare", -1, good)).toEqual(eight)
            expect(refusal("newShare", 0.9, good)).toEqual(eight)
            expect(refusal("newShare", -0.9, good)).toEqual(eight)
            expect(refusal("newShare", Number.NaN, good)).toEqual(eight)
            expect(refusal("newShare", Number.POSITIVE_INFINITY, good)).toEqual(eight)
            expect(refusal("newShare", "", good)).toEqual(eight)
            expect(refusal("newShare", "zz", good)).toEqual(eight)
            expect(refusal("newShare", "100", good)).toEqual(eight)
            expect(refusal("newShare", 1024, ten)).toEqual(
                argument("id must be from 1 to 1023 for shares made at 10 bits"),
            )
            expect(newShare(1023, ten).slice(0, 4)).toBe("A3ff")
            expect(refusal("newShare", 0, ["junk", five[0]])).toEqual(notAShare(0))
            expect(refusal("newShare", 0, [five[0], "junk"])).toEqual(eight)
            expect(refusal("newShare", 1, [five[0], "junk"])).toEqual(notAShare(1))
            // Whether the shares belong together is looked at as they are read.
            expect(refusal("newShare", 0, [five[0], ten[0]])).toEqual(eight)
            expect(refusal("newShare", 1, [five[0], ten[0]]).code).toBe("ERR_SHARE_MISMATCH")
        })

        it("refuses an empty list", () => {
            expect(refusal("newShare", 5, [])).toEqual(argument("shares must hold at least one share"))
            expect(refusal("newShare", 0, [])).toEqual(argument("shares must hold at least one share"))
        })
    })
})

// A program can change the objects of the language itself. Where the library
// would then give a wrong result with no error, it does not depend on them:
// it does not use the iterator of an array, of a typed array or of a plain
// object, which a value planted on a prototype can replace.
describe("with iterators planted on the prototypes of the language", () => {
    const recorded = VECTORS.share.find((entry) => entry.name === "defaults: 8 bits, padded to 128 bits")
    const five = recorded?.shares as [string, string, string, string, string]
    const secret = "000102030405060708090a0b0c0d0e0f"
    // 3 of 5 for a secret that pads to 32 field elements: two coefficients for each.
    const coefficients = Uint8Array.from({ length: 64 }, (_, i) => 7 * i + 1)
    const made = (): string[] => withCoefficientBytes(coefficients, () => share(secret, 5, 3))

    const codeOf = (fn: () => unknown): string => {
        try {
            fn()
        } catch (error) {
            return error instanceof SecretsError ? error.code : String(error)
        }
        return "nothing was thrown"
    }

    /** What the entry point returns for calls that are right, and the code it refuses others with. */
    const results = (): unknown[] => [
        made(),
        codeOf(() => share("xyz", 3, 2)),
        codeOf(() => combine([five[0], "801zz"])),
        codeOf(() => combine([five[0], five[1].slice(0, -2)])),
        codeOf(() => combine([five[0], `${five[0].slice(0, -1)}${five[0].endsWith("0") ? "1" : "0"}`])),
        codeOf(() => extractShareComponents("80")),
        combine([five[4], five[0], five[2]]),
        combine([five[1], five[1], five[3], five[0]]),
        newShare(5, [five[0], five[1], five[2]]),
        extractShareComponents(five[0]),
        str2hex("héllo"),
        hex2str("0068006900e9"),
    ]

    function planted<T>(target: object, value: unknown, fn: () => T): T {
        const before = Object.getOwnPropertyDescriptor(target, Symbol.iterator)
        Object.defineProperty(target, Symbol.iterator, { value, configurable: true, writable: true })
        try {
            return fn()
        } finally {
            if (before === undefined) delete (target as { [Symbol.iterator]?: unknown })[Symbol.iterator]
            else Object.defineProperty(target, Symbol.iterator, before)
        }
    }
    const nothing = function* (): Generator<never> {}
    const one = function* (): Generator<number> {
        yield 1
    }
    const typedArrayPrototype = Object.getPrototypeOf(Int8Array.prototype) as object

    // Nothing but the library runs while an iterator is replaced: the test
    // framework needs them too.
    it.each([
        ["Object.prototype, where there is none: one that gives nothing", Object.prototype, nothing],
        ["Object.prototype: one that gives one value", Object.prototype, one],
        ["Array.prototype: one that gives nothing", Array.prototype, nothing],
        ["Array.prototype: one that gives one value", Array.prototype, one],
        ["the prototype of the typed arrays: one that gives nothing", typedArrayPrototype, nothing],
        ["the prototype of the typed arrays: one that gives one value", typedArrayPrototype, one],
    ])("gives the same results with an iterator planted on %s", (_, target, iterator) => {
        const expected = results()
        expect(expected.slice(0, 9)).toEqual([
            expect.any(Array),
            "ERR_ARGUMENT",
            "ERR_SHARE_FORMAT",
            "ERR_SHARE_MISMATCH",
            "ERR_SHARE_MISMATCH",
            "ERR_SHARE_FORMAT",
            secret,
            secret,
            five[4],
        ])
        expect(expected[0]).toHaveLength(5)
        const found = planted(target, iterator, results)
        expect(found).toEqual(expected)
    })
})

describe("extractShareComponents()", () => {
    it("gives the field size, the id and the data as written", () => {
        expect(extractShareComponents("801aBcDeF")).toEqual({ bits: 8, id: 1, data: "aBcDeF" })
        expect(extractShareComponents("8ff0")).toEqual({ bits: 8, id: 255, data: "0" })
        expect(extractShareComponents("371")).toEqual({ bits: 3, id: 7, data: "1" })
        expect(extractShareComponents("A3ff00")).toEqual({ bits: 10, id: 1023, data: "00" })
        expect(extractShareComponents("a3FF00")).toEqual({ bits: 10, id: 1023, data: "00" })
        expect(extractShareComponents("Kfffff0")).toEqual({ bits: 20, id: 1048575, data: "0" })
        expect(extractShareComponents("k0000a12")).toEqual({ bits: 20, id: 10, data: "12" })
        expect(Object.keys(extractShareComponents("80112"))).toEqual(["bits", "id", "data"])
    })

    it("refuses what is not a share, with no index", () => {
        for (const text of [
            "",
            "8",
            "80",
            "801",
            "800ab",
            "8g1ab",
            "81gab",
            "801ag",
            "801 ab",
            " 801ab",
            "801ab ",
            "801ab\n",
            "\t801ab",
            "201ab",
            "L00001ab",
            "-01ab",
            "38ab",
            "30ab",
            "520ab",
            "A400ab",
            "K00000ab",
            "8010xab",
            "801-ab",
            "801+ab",
            "801a.b",
            undefined,
            null,
            80112,
            ["801ab"],
            { share: "801ab" },
        ]) {
            expect(refusal("extractShareComponents", text), JSON.stringify(text)).toEqual(notAShare())
        }
    })

    it("refuses a share of format 3, and says that the main entry point reads it", () => {
        const bare = "03000157108747c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9"
        const labelled = `v3_set57108747_share1_${bare.slice(16)}_end`
        const newFormat = (index?: number) => ({
            code: "ERR_SHARE_FORMAT",
            message:
                "not a share made by version 1.x or 2.x: it starts as a share of the new format does, which the main entry point of secrets.js-grempe reads",
            ...(index === undefined ? {} : { index }),
        })
        expect(refusal("extractShareComponents", bare)).toEqual(newFormat())
        expect(refusal("extractShareComponents", labelled)).toEqual(newFormat())
        expect(refusal("combine", [bare, bare])).toEqual(newFormat(0))
        expect(refusal("newShare", 5, ["8011c0ffee", labelled])).toEqual(newFormat(1))
        // It goes by how the text starts, and by nothing more: "v3_", or "03".
        expect(refusal("extractShareComponents", "v3_")).toEqual(newFormat())
        expect(refusal("extractShareComponents", "03")).toEqual(newFormat())
        expect(refusal("extractShareComponents", new String(labelled))).toEqual(newFormat())
        // Anything else that is not an old share gets the message it always got.
        for (const other of ["v3", "v3-set", "V3_set", " v3_set", "0", "3", "003", "13ab", "v", "", 3, 30, ["03"]]) {
            expect(refusal("extractShareComponents", other), JSON.stringify(other)).toEqual(notAShare())
        }
    })

    it("never puts the share in the error", () => {
        const text = "801c0ffeec0ffeeg"
        const error = thrownBy(() => extractShareComponents(text)) as SecretsError
        expect(error).toBeInstanceOf(SecretsError)
        expect(JSON.stringify([error.message, { ...error }])).not.toContain("c0ffee")
        expect(Object.keys(error)).toEqual(["code"])
        const listed = thrownBy(() => combine([text])) as SecretsError
        expect(Object.keys(listed)).toEqual(["code", "index"])
    })
})

describe("str2hex() and hex2str()", () => {
    it("turn text into hex and back, last character first", () => {
        expect(str2hex("abc")).toBe("006300620061")
        expect(hex2str("006300620061")).toBe("abc")
        expect(str2hex("")).toBe("")
        expect(hex2str("")).toBe("")
        expect(str2hex("a\u00ff", 1)).toBe("ff61")
        expect(hex2str("ff61", 1)).toBe("a\u00ff")
        expect(str2hex("\u2713", 3)).toBe("002713")
        expect(str2hex("a", 6)).toBe("000000000061")
        expect(hex2str("000000000061", 6)).toBe("a")
        for (const bytesPerChar of [undefined, 0, 2, 3, 4, 5, 6]) {
            const text = "p\u00e4ssw\u00f6rd \u2713 \u79d8\u5bc6 \ud83d\ude00\uffff\u0000"
            expect(hex2str(str2hex(text, bytesPerChar), bytesPerChar)).toBe(text)
        }
    })

    it("fill up hex that is too short with zeros in front", () => {
        expect(hex2str("61")).toBe("a")
        expect(hex2str("161")).toBe("\u0161")
        expect(hex2str("16100")).toBe("\u6100\u0001")
        expect(hex2str("1000041000042", 3)).toBe("B\u0041\u0001")
        expect(hex2str("7", 1)).toBe("\u0007")
    })

    it("read hex as 2.x does, without checking it", () => {
        expect(hex2str("zzzz0061")).toBe("a\u0000")
        expect(hex2str("6g1x0062")).toBe("b\u0006")
        expect(hex2str("0x41")).toBe("A")
        expect(hex2str("-001")).toBe("\uffff")
        expect(hex2str("0061004A")).toBe("Ja")
    })

    it("refuse a wrong argument, and say which", () => {
        const bytesPerChar = argument("bytesPerChar must be a whole number from 1 to 6")
        for (const name of ["str2hex", "hex2str"] as const) {
            expect(refusal(name, "61", 7)).toEqual(bytesPerChar)
            expect(refusal(name, "61", -1)).toEqual(bytesPerChar)
            expect(refusal(name, "61", 1.5)).toEqual(bytesPerChar)
            expect(refusal(name, "61", "2")).toEqual(bytesPerChar)
            expect(refusal(name, "61", true)).toEqual(bytesPerChar)
            expect(refusal(name, "61", Number.POSITIVE_INFINITY)).toEqual(bytesPerChar)
        }
        const str = argument("str must be a string")
        expect(refusal("str2hex", 1234)).toEqual(str)
        expect(refusal("str2hex", undefined)).toEqual(str)
        expect(refusal("str2hex", null, 7)).toEqual(str)
        expect(refusal("str2hex", ["a"])).toEqual(str)
        expect(refusal("str2hex", new String("a"))).toEqual(str)
        const hex = argument("hex must be a string")
        expect(refusal("hex2str", 1234)).toEqual(hex)
        expect(refusal("hex2str", undefined)).toEqual(hex)
        expect(refusal("hex2str", null, 7)).toEqual(hex)
        expect(refusal("hex2str", ["61"])).toEqual(hex)
        expect(refusal("hex2str", new String("61"))).toEqual(hex)
    })

    it("take the default for bytesPerChar in any of the ways 2.x does", () => {
        for (const none of [undefined, 0, Number.NaN, null, false, ""]) {
            expect(call("str2hex", ["a", none])).toBe("0061")
            expect(call("hex2str", ["0061", none])).toBe("a")
        }
    })

    it("refuse a character that does not fit in the bytes given, which can only be so for 1 byte", () => {
        const fit = argument("a character does not fit in bytesPerChar bytes")
        expect(str2hex("\u00ff", 1)).toBe("ff")
        expect(refusal("str2hex", "\u0100", 1)).toEqual(fit)
        expect(refusal("str2hex", "\u0101", 1)).toEqual(fit)
        expect(refusal("str2hex", "abc\u2713", 1)).toEqual(fit)
        expect(str2hex("\uffff", 2)).toBe("ffff")
        expect(str2hex("\uffff", 3)).toBe("00ffff")
    })
})
