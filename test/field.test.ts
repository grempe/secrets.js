import { describe, expect, it } from "vitest"
import { field, GF256, invert, multiply } from "../src/field.ts"
import {
    checkValues,
    everyField,
    everyInverse,
    everyProduct,
    fieldAgainstTables,
    LEGACY_BITS,
    plainMul,
    tableMul,
    tables,
} from "./conformance/arithmetic.ts"

// The field arithmetic of specification section 2.5, and of the field sizes
// that 1.x and 2.x have. The checks themselves are in
// test/conformance/arithmetic.ts, which the plain conformance script also
// runs, so that Deno, Bun and Hermes do exactly what is done here.
// The checks of every case take a fraction of a second. On the instrumented
// code of the mutation tests, or on a busy machine, they have taken more
// than the 5 seconds a test gets by default.
const EXHAUSTIVE = 120_000

describe("GF(2^8), the field of share format 3", () => {
    it("has the check values of section 2.5", () => {
        expect(multiply(0x02, 0x80, GF256)).toBe(0x1d)
        expect(multiply(0x53, 0xca, GF256)).toBe(0x8f)
        expect(multiply(0xff, 0xff, GF256)).toBe(0xe2)
        expect(invert(0x02, GF256)).toBe(0x8e)
        expect(invert(0xff, GF256)).toBe(0xfd)
        expect(checkValues()).toBe(5)
    })

    it("is 8 bits wide, with the polynomial 0x11D", () => {
        expect(GF256).toEqual({ bits: 8, top: 7, max: 255, low: 0x1d })
    })

    it(
        "multiplies every pair of bytes as section 2.5 does",
        () => {
            expect(everyProduct()).toBe(65536)
        },
        EXHAUSTIVE,
    )

    it("inverts every byte but zero, and gives zero for zero", () => {
        expect(everyInverse()).toBe(255)
        expect(invert(0, GF256)).toBe(0)
        expect(invert(1, GF256)).toBe(1)
    })

    it("is a field: one and zero, both orders, and sums", () => {
        for (let a = 0; a < 256; a++) {
            expect(multiply(a, 1, GF256)).toBe(a)
            expect(multiply(1, a, GF256)).toBe(a)
            expect(multiply(a, 0, GF256)).toBe(0)
            expect(multiply(0, a, GF256)).toBe(0)
        }
        for (const [a, b, c] of [
            [0x02, 0x80, 0x1d],
            [0x53, 0xca, 0xff],
            [0xfe, 0x01, 0x8e],
            [0xa7, 0x3c, 0x61],
        ] as const) {
            expect(multiply(a, b, GF256)).toBe(multiply(b, a, GF256))
            expect(multiply(a, b ^ c, GF256)).toBe(multiply(a, b, GF256) ^ multiply(a, c, GF256))
            expect(multiply(multiply(a, b, GF256), c, GF256)).toBe(multiply(a, multiply(b, c, GF256), GF256))
        }
    })
})

describe("the fields of 1.x and 2.x", () => {
    it("have the sizes and polynomials those versions use", () => {
        expect(LEGACY_BITS).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
        const low = [3, 3, 5, 3, 3, 29, 17, 9, 5, 83, 27, 43, 3, 45, 9, 39, 39, 9]
        for (const [index, bits] of LEGACY_BITS.entries()) {
            expect(field(bits)).toEqual({ bits, top: bits - 1, max: 2 ** bits - 1, low: low[index] })
        }
        expect(field(3)).toEqual({ bits: 3, top: 2, max: 7, low: 3 })
        expect(field(20)).toEqual({ bits: 20, top: 19, max: 1048575, low: 9 })
    })

    it("double an element as the polynomial says", () => {
        // x times the top element wraps round to the low terms.
        expect(multiply(0b100, 2, field(3))).toBe(0b011)
        expect(multiply(0b1000, 2, field(4))).toBe(0b0011)
        expect(multiply(0x80000, 2, field(20))).toBe(9)
        expect(multiply(0xfffff, 0xfffff, field(20))).toBe(tableMul(0xfffff, 0xfffff, tables(20)))
    })

    it.each(LEGACY_BITS)(
        "multiply and invert as the tables of 2.1.0 do, at %i bits",
        (bits) => {
            const elements = bits <= 8 ? 2 ** bits : 256
            expect(fieldAgainstTables(bits)).toBe(elements * elements + elements)
        },
        EXHAUSTIVE,
    )

    it(
        "are checked on 877,368 products and inverses in all",
        () => {
            expect(everyField()).toBe(877368)
        },
        EXHAUSTIVE,
    )

    it("at 8 bits are the field of share format 3", () => {
        const reference = tables(8)
        for (let a = 0; a < 256; a += 5) {
            for (let b = 0; b < 256; b += 3) expect(tableMul(a, b, reference)).toBe(plainMul(a, b))
        }
    })
})
