import { describe, expect, it } from "vitest"
import { combine, inspect, SecretsError, split } from "../src/index.ts"
import { withoutCrypto, withRandomBytes, withRandomSource } from "./conformance/random.ts"
import { thrownBy } from "./planted.ts"
import { bytesFromHex, hex, THREE_OF_FIVE, TWO_OF_THREE } from "./samples.ts"

type Options = Parameters<typeof split>[1]

const secret = bytesFromHex("00c0ffee")

// For the tests at the size limits. They take a fraction of a second, and
// many times that when the mutation tests run them on instrumented code.
const LONG = 120_000
const good = { shares: 3, threshold: 2 }

/** Calls split() with a random source that counts what is drawn, and gives ones. */
function drawn(fn: () => unknown): { thrown: unknown; bytes: number } {
    let bytes = 0
    const thrown = withRandomSource(
        (target) => {
            bytes += target.length
            target.fill(1)
        },
        () => thrownBy(fn),
    )
    return { thrown, bytes }
}

function expectRefused(fn: () => unknown, message: string): void {
    const { thrown, bytes } = drawn(fn)
    expect(thrown).toBeInstanceOf(SecretsError)
    expect({ ...(thrown as SecretsError) }).toEqual({ code: "ERR_ARGUMENT" })
    expect((thrown as SecretsError).message).toBe(message)
    // Section 3: refused before any random byte is drawn.
    expect(bytes).toBe(0)
}

describe("split", () => {
    it("gives the shares of the worked example of specification section 5", () => {
        const v = TWO_OF_THREE
        const options = { shares: v.shares, threshold: v.threshold }
        expect(withRandomBytes(bytesFromHex(v.random), () => split(bytesFromHex(v.secret), options))).toEqual(
            v.labelled,
        )
        expect(v.labelled[0]).toBe(
            "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end",
        )
    })

    it("returns as many shares as asked for, with the ids 1 to that number, in order", () => {
        for (const [shares, threshold] of [
            [2, 2],
            [3, 2],
            [7, 7],
            [255, 2],
            [255, 255],
        ] as const) {
            const made = split(secret, { shares, threshold, padTo: 1 })
            expect(made.map((share) => inspect(share).id)).toEqual(Array.from({ length: shares }, (_, i) => i + 1))
            expect(Array.isArray(made)).toBe(true)
            expect(hex(combine(made.slice(shares - threshold)))).toBe("00c0ffee")
        }
    })

    it("writes the labelled form unless labels is false", () => {
        expect(split(secret, good)[0]).toMatch(/^v3_set[0-9a-f]{8}_share1_[0-9a-f]{72}_end$/)
        expect(split(secret, { ...good, labels: true })[1]).toMatch(/^v3_set[0-9a-f]{8}_share2_[0-9a-f]{72}_end$/)
        expect(split(secret, { ...good, labels: false })[2]).toMatch(/^030003[0-9a-f]{80}$/)
    })

    it("shows the threshold only when showThreshold is true", () => {
        expect(inspect(split(secret, good)[0] as string)).not.toHaveProperty("threshold")
        expect(inspect(split(secret, { ...good, showThreshold: false })[0] as string)).not.toHaveProperty("threshold")
        const shown = split(secret, { shares: 5, threshold: 4, showThreshold: true })
        expect(shown.map((share) => inspect(share).threshold)).toEqual([4, 4, 4, 4, 4])
        expect(shown[4]).toMatch(/^v3_set[0-9a-f]{8}_share5_need4_[0-9a-f]{72}_end$/)
        expect(split(secret, { shares: 5, threshold: 4, showThreshold: true, labels: false })[0]).toMatch(/^030401/)
    })

    // The payload is the secret and 16 bytes more, filled up to a multiple of padTo.
    it.each([
        [1, undefined, 32],
        [16, undefined, 32],
        [17, undefined, 48],
        [48, 16, 64],
        [49, 16, 80],
        [1, 1, 17],
        [2, 1, 18],
        [1, 17, 17],
        [2, 17, 34],
        [1, 1024, 1024],
        [1008, 1024, 1024],
        [1009, 1024, 2048],
        [3, 5, 20],
    ])("pads a secret of %i bytes with padTo %s to a payload of %i bytes", (size, padTo, expected) => {
        const options = padTo === undefined ? good : { ...good, padTo }
        const shares = split(new Uint8Array(size).fill(7), options)
        expect(inspect(shares[0] as string).dataBytes).toBe(expected)
        expect(hex(combine(shares))).toBe("07".repeat(size))
    })

    it("takes the largest secret, 65,520 bytes, and no larger", { timeout: LONG }, () => {
        const largest = new Uint8Array(65_520).fill(0xa5)
        const shares = split(largest, { shares: 2, threshold: 2 })
        expect(inspect(shares[0] as string).dataBytes).toBe(65_536)
        expect(combine(shares)).toEqual(largest)
        expect(split(largest, { shares: 2, threshold: 2, padTo: 1 })[0]?.length).toBe(131_106)
        const tooLong = "the secret is too long: with its padding it must fit in 65,536 bytes"
        expectRefused(() => split(new Uint8Array(65_521), good), tooLong)
        expectRefused(() => split(new Uint8Array(65_521), { ...good, padTo: 1 }), tooLong)
        // 64,985 bytes fit by themselves, and not when padded to a multiple of 1,000.
        expect(split(new Uint8Array(64_985), { ...good, padTo: 1 }).length).toBe(3)
        expectRefused(() => split(new Uint8Array(64_985), { ...good, padTo: 1000 }), tooLong)
    })

    it("does not change the secret it is given, and is not changed by what happens to it afterwards", () => {
        const mine = bytesFromHex("0102030405")
        const shares = split(mine, good)
        expect(hex(mine)).toBe("0102030405")
        mine.fill(0)
        expect(hex(combine(shares))).toBe("0102030405")
    })

    it("takes a whole number written as 2.0, a view of a larger buffer, and a subclass of Uint8Array", () => {
        class Sub extends Uint8Array {}
        const whole = bytesFromHex("ffff00c0ffeeffff")
        expect(hex(combine(split(whole.subarray(2, 6), { shares: 3.0, threshold: 2.0, padTo: 16.0 })))).toBe("00c0ffee")
        expect(hex(combine(split(Sub.from([1, 2, 3]), good)))).toBe("010203")
    })

    it("ignores options it does not know", () => {
        const options = { ...good, bits: 8, padLength: 128, random: () => 0 }
        expect(split(secret, options).length).toBe(3)
    })

    describe("refuses, before any random byte is drawn,", () => {
        it.each([
            ["an array", [1, 2, 3]],
            ["hex text", "00c0ffee"],
            ["nothing", undefined],
            ["null", null],
            ["an ArrayBuffer", new ArrayBuffer(4)],
            ["a Uint8ClampedArray", new Uint8ClampedArray(4)],
            ["a Uint16Array", new Uint16Array(4)],
            ["a proxy of a Uint8Array", new Proxy(new Uint8Array(4), {})],
            [
                "an object that looks like one",
                { length: 4, 0: 1, 1: 2, 2: 3, 3: 4, [Symbol.toStringTag]: "Uint8Array" },
            ],
        ])("a secret that is %s", (_, value) => {
            expectRefused(() => split(value as Uint8Array, good), "the secret must be a Uint8Array")
        })

        it("an empty secret", () => {
            expectRefused(() => split(new Uint8Array(0), good), "the secret must have at least one byte")
        })

        it.each([
            ["missing", undefined],
            ["null", null],
            ["a number", 3],
            ["text", "3 of 5"],
            ["a function", () => good],
        ])("options that are %s", (_, options) => {
            expectRefused(() => split(secret, options as unknown as Options), "options must be an object")
        })

        it.each([
            ["missing", undefined],
            ["null", null],
            ["1", 1],
            ["0", 0],
            ["-2", -2],
            ["256", 256],
            ["2.5", 2.5],
            ["text", "2"],
            ["not a number", Number.NaN],
            ["infinite", Number.POSITIVE_INFINITY],
            ["a BigInt", 2n],
            ["true", true],
        ])("a threshold that is %s", (_, threshold) => {
            expectRefused(
                () => split(secret, { shares: 255, threshold } as unknown as Options),
                "threshold must be a whole number from 2 to 255",
            )
        })

        it.each([
            ["missing", undefined],
            ["null", null],
            ["below the threshold", 2],
            ["256", 256],
            ["3.5", 3.5],
            ["text", "3"],
            ["not a number", Number.NaN],
            ["infinite", Number.POSITIVE_INFINITY],
        ])("shares that is %s", (_, shares) => {
            expectRefused(
                () => split(secret, { shares, threshold: 3 } as unknown as Options),
                "shares must be a whole number from the threshold to 255",
            )
        })

        it.each([
            ["null", null],
            ["0", 0],
            ["-16", -16],
            ["1025", 1025],
            ["1.5", 1.5],
            ["text", "16"],
            ["not a number", Number.NaN],
            ["false", false],
        ])("a padTo that is %s", (_, padTo) => {
            expectRefused(
                () => split(secret, { ...good, padTo } as unknown as Options),
                "padTo must be a whole number from 1 to 1024",
            )
        })

        it.each([
            ["null", null],
            ["text", "yes"],
            ["1", 1],
            ["0", 0],
            ["an object", {}],
        ])("a showThreshold or a labels that is %s", (_, value) => {
            expectRefused(
                () => split(secret, { ...good, showThreshold: value } as unknown as Options),
                "showThreshold must be true or false",
            )
            expectRefused(
                () => split(secret, { ...good, labels: value } as unknown as Options),
                "labels must be true or false",
            )
        })
    })

    it("takes the smallest and the largest of each number", () => {
        expect(split(secret, { shares: 2, threshold: 2, padTo: 1 }).length).toBe(2)
        expect(split(secret, { shares: 255, threshold: 255, padTo: 1 }).length).toBe(255)
        expect(split(secret, { shares: 3, threshold: 2, padTo: 1024 }).length).toBe(3)
    })

    it("takes an option that is undefined as one that is absent", () => {
        const options = { ...good, padTo: undefined, showThreshold: undefined, labels: undefined } as unknown as Options
        const shares = split(secret, options)
        expect(shares[0]).toMatch(/^v3_set[0-9a-f]{8}_share1_[0-9a-f]{72}_end$/)
    })

    describe("and the random source", () => {
        const noRandom = (fn: () => unknown): unknown => thrownBy(fn)

        it("throws ERR_NO_RANDOM when the platform has none", () => {
            const thrown = withoutCrypto(() => noRandom(() => split(secret, good))) as SecretsError
            expect(thrown).toBeInstanceOf(SecretsError)
            expect(thrown.code).toBe("ERR_NO_RANDOM")
            expect(thrown.message).toBe("crypto.getRandomValues() is not available on this platform")
        })

        it("throws ERR_NO_RANDOM when the set id and the key are all zero, and draws nothing more", () => {
            let bytes = 0
            const thrown = withRandomSource(
                (target) => {
                    bytes += target.length
                },
                () => noRandom(() => split(secret, good)),
            ) as SecretsError
            expect(thrown).toBeInstanceOf(SecretsError)
            expect({ ...thrown }).toEqual({ code: "ERR_NO_RANDOM" })
            expect(thrown.message).toBe("crypto.getRandomValues() returned only zeros")
            expect(bytes).toBe(11)
        })

        // One bit anywhere in the 11 bytes is enough: each of them is looked at.
        it.each([0, 1, 3, 4, 5, 9, 10])("accepts a set id and key whose only bit is in byte %i", (at) => {
            const random = new Uint8Array(11 + 32)
            random[at] = 0x80
            const shares = withRandomBytes(random, () => split(secret, good))
            // With all coefficients zero, every share's data is the payload.
            expect(hex(combine(shares))).toBe("00c0ffee")
            expect(inspect(shares[0] as string).setId).toBe(hex(random.subarray(0, 4)))
        })

        it("draws 11 bytes, and then threshold - 1 for each byte of the payload", () => {
            for (const [threshold, size, expected] of [
                [2, 4, 11 + 32],
                [3, 4, 11 + 2 * 32],
                [5, 17, 11 + 4 * 48],
            ] as const) {
                const { thrown, bytes } = drawn(() => {
                    split(new Uint8Array(size), { shares: 6, threshold })
                    throw new Error("done")
                })
                expect((thrown as Error).message).toBe("done")
                expect(bytes).toBe(expected)
            }
        })

        it("uses a coefficient of zero as it is, and does not draw another", () => {
            const v = THREE_OF_FIVE
            const random = bytesFromHex(v.random)
            random.fill(0, 11, 11 + 20)
            const shares = withRandomBytes(random, () =>
                split(bytesFromHex(v.secret), { shares: 5, threshold: 3, showThreshold: true }),
            )
            expect(hex(combine(shares.slice(1, 4)))).toBe(v.secret)
        })
    })
})
