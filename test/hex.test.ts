import { describe, expect, it } from "vitest"
import { hexCode, hexValue } from "../src/hex.ts"

// The hex digits of specification section 2.2: 22 ASCII characters and no
// other.
describe("hex digits", () => {
    it("have the values 0 to 15, in either case", () => {
        expect([..."0123456789abcdef"].map((digit) => hexValue(digit.charCodeAt(0)))).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
        ])
        expect([..."ABCDEF"].map((digit) => hexValue(digit.charCodeAt(0)))).toEqual([10, 11, 12, 13, 14, 15])
    })

    it("are 22 of the 65,536 character codes, and every other code gives -1", () => {
        let digits = 0
        for (let code = 0; code < 65536; code++) {
            const expected = /^[0-9a-fA-F]$/.test(String.fromCharCode(code))
                ? Number.parseInt(String.fromCharCode(code), 16)
                : -1
            expect(hexValue(code)).toBe(expected)
            if (expected >= 0) digits++
        }
        expect(digits).toBe(22)
    })

    it("are not the characters next to them, or ones that only look like them", () => {
        for (const other of "/:@G`g\u0000 \n-+xX\uff10\uff21\uff41\u0660\u017f\u212a") {
            expect(hexValue(other.charCodeAt(0)), JSON.stringify(other)).toBe(-1)
        }
    })

    it("are character codes: a number that is not one gives -1, whatever digit it is near", () => {
        // What charCodeAt() gives past the end of a string.
        expect(hexValue(Number.NaN)).toBe(-1)
        expect(hexValue("".charCodeAt(0))).toBe(-1)
        expect(hexValue("a".charCodeAt(1))).toBe(-1)
        for (const digit of "0123456789abcdefABCDEF") {
            const code = digit.charCodeAt(0)
            expect(hexValue(code)).toBeGreaterThanOrEqual(0)
            // A fraction, and numbers that are this code when cut to 32 bits.
            for (const other of [code + 0.5, code - 0.25, code + 2 ** 32, code - 2 ** 32, code + 2 ** 40, -code]) {
                expect(hexValue(other), `${digit} and ${other}`).toBe(-1)
            }
        }
        for (const other of [
            -1,
            -48,
            65536,
            2 ** 31,
            -(2 ** 31),
            2 ** 53,
            Number.POSITIVE_INFINITY,
            Number.NEGATIVE_INFINITY,
            -0,
        ]) {
            expect(hexValue(other), String(other)).toBe(-1)
        }
    })

    it("are written in lower case", () => {
        const codes = Array.from({ length: 16 }, (_, value) => hexCode(value))
        expect(String.fromCharCode(...codes)).toBe("0123456789abcdef")
        for (let value = 0; value < 16; value++) expect(hexValue(hexCode(value))).toBe(value)
    })
})
