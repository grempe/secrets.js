import { describe, expect, it } from "vitest"
import { fromHex, hexCode, hexValue } from "../src/hex.ts"
import { countedText, each } from "./counted.ts"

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

describe("fromHex", () => {
    it("reads two digits a byte, from the place asked for, to the place asked for", () => {
        const out = new Uint8Array(5).fill(0xee)
        expect(fromHex(out, 1, "xx00ff1Abcyy", 2, 3)).toBeGreaterThanOrEqual(0)
        expect(Array.from(out)).toEqual([0xee, 0x00, 0xff, 0x1a, 0xee])
        expect(fromHex(out, 0, "", 0, 0)).toBe(0)
    })

    it("is negative for a character that is not a hex digit, wherever it is", () => {
        const good = "00ff1abc"
        for (let at = 0; at < good.length; at++) {
            for (const bad of ["g", " ", "-", "\u0660"]) {
                const text = good.slice(0, at) + bad + good.slice(at + 1)
                expect(fromHex(new Uint8Array(4), 0, text, 0, 4), text).toBeLessThan(0)
            }
        }
        expect(fromHex(new Uint8Array(4), 0, good, 0, 4)).toBeGreaterThanOrEqual(0)
    })

    // A conversion that returned at the first bad digit would give the same
    // answers, and would say by its time where that digit is. So the reads
    // are counted (specification section 2.5).
    it("reads every character once, wherever the first one is that is not a hex digit", () => {
        const texts: readonly (readonly [name: string, text: string, good: boolean])[] = [
            ["hex digits only", "zz00ff1abc9dzz", true],
            ["a first digit that is bad", "zzg0ff1abc9dzz", false],
            ["a second digit that is bad", "zz0gff1abc9dzz", false],
            ["a digit in the middle that is bad", "zz00ff1-bc9dzz", false],
            ["a last digit that is bad", "zz00ff1abc9gzz", false],
            ["no hex digit at all", "zzqrstuvwxyzzz", false],
        ]
        for (const [name, plain, good] of texts) {
            const { text, reads } = countedText(plain)
            const out = new Uint8Array(5)
            expect(fromHex(out, 0, text, 2, 5) >= 0, name).toBe(good)
            // The 10 characters asked for, and not the two on either side.
            expect(reads, name).toEqual([0, 0, ...each(10), 0, 0])
        }
    })
})
