import { describe, expect, it } from "vitest"
import { diffMul, mulAdd, rowBytes, toRow } from "../src/rows.ts"
import { everyRowLength, everyWordProduct, plainMul, ROW_LENGTHS } from "./conformance/arithmetic.ts"

// The four-bytes-at-a-time arithmetic of specification section 7.1. The
// checks themselves are in test/conformance/arithmetic.ts, which the plain
// conformance script also runs, so that Deno, Bun and Hermes do exactly what
// is done here.
// The checks of every case take a fraction of a second. On the instrumented
// code of the mutation tests, or on a busy machine, they have taken more
// than the 5 seconds a test gets by default.
const EXHAUSTIVE = 120_000

describe("a row", () => {
    it("is a copy of the bytes, filled up to a whole number of words with zeros", () => {
        const bytes = Uint8Array.of(1, 2, 3, 4, 5)
        const row = toRow(bytes)
        expect(row).toBeInstanceOf(Int32Array)
        expect(row.length).toBe(2)
        expect([...rowBytes(row, 8)]).toEqual([1, 2, 3, 4, 5, 0, 0, 0])
        bytes[0] = 99
        expect(rowBytes(row, 5)[0]).toBe(1)
    })

    it("has no words when there are no bytes", () => {
        expect(toRow(new Uint8Array(0)).length).toBe(0)
        expect(rowBytes(toRow(new Uint8Array(0)), 0).length).toBe(0)
    })

    it("gives its bytes as a view of its own memory, not a copy", () => {
        const row = toRow(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8))
        const bytes = rowBytes(row, 6)
        expect(bytes.length).toBe(6)
        expect(bytes.buffer).toBe(row.buffer)
        row.fill(0)
        expect([...bytes]).toEqual([0, 0, 0, 0, 0, 0])
    })

    it("gives the right bytes when it is part of a longer row", () => {
        const whole = toRow(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12))
        expect([...rowBytes(whole.subarray(1), 7)]).toEqual([5, 6, 7, 8, 9, 10, 11])
    })
})

describe("the row operations", () => {
    it("mulAdd: acc becomes acc times the constant, plus d", () => {
        const acc = toRow(Uint8Array.of(0x02, 0x53, 0xff, 0x00, 0x01))
        mulAdd(acc, 0x80, toRow(Uint8Array.of(0x00, 0x01, 0xff, 0x07, 0x00)))
        expect([...rowBytes(acc, 5)]).toEqual([
            0x1d,
            plainMul(0x53, 0x80) ^ 0x01,
            plainMul(0xff, 0x80) ^ 0xff,
            0x07,
            0x80,
        ])
    })

    it("diffMul: out becomes the difference of two rows, times the constant", () => {
        const out = new Int32Array(2)
        const [a, b] = [
            toRow(Uint8Array.of(0x03, 0x53, 0xff, 0x10, 0x09)),
            toRow(Uint8Array.of(0x01, 0x00, 0x00, 0x10, 0x08)),
        ]
        diffMul(out, a, b, 0x80)
        expect([...rowBytes(out, 8)]).toEqual([0x1d, plainMul(0x53, 0x80), plainMul(0xff, 0x80), 0x00, 0x80, 0, 0, 0])
        // The rows it reads are left as they were.
        expect([...rowBytes(a, 5)]).toEqual([0x03, 0x53, 0xff, 0x10, 0x09])
        expect([...rowBytes(b, 5)]).toEqual([0x01, 0x00, 0x00, 0x10, 0x08])
    })

    it("leave d as it was, and do nothing to an empty row", () => {
        const d = toRow(Uint8Array.of(9, 8, 7, 6))
        mulAdd(toRow(Uint8Array.of(1, 2, 3, 4)), 0xca, d)
        expect([...rowBytes(d, 4)]).toEqual([9, 8, 7, 6])
        const empty = new Int32Array(0)
        mulAdd(empty, 0xff, empty)
        diffMul(empty, empty, empty, 0xff)
        expect(empty.length).toBe(0)
    })

    it("work on the first words only, when the row written is shorter than the rows read", () => {
        const acc = toRow(Uint8Array.of(1, 1, 1, 1))
        mulAdd(acc, 2, toRow(Uint8Array.of(0, 0, 0, 0, 5, 5, 5, 5)))
        expect([...rowBytes(acc, 4)]).toEqual([2, 2, 2, 2])
        const out = new Int32Array(1)
        diffMul(out, toRow(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8)), toRow(new Uint8Array(8)), 1)
        expect([...rowBytes(out, 4)]).toEqual([1, 2, 3, 4])
    })

    it(
        "multiply every byte value, in every position in a word, by every constant",
        () => {
            expect(everyWordProduct()).toBe(1572864)
        },
        EXHAUSTIVE,
    )

    it(
        "work on rows that are not a whole number of words",
        () => {
            expect(ROW_LENGTHS.filter((length) => length % 4 !== 0).length).toBeGreaterThan(10)
            let bytes = 0
            for (const length of ROW_LENGTHS) bytes += length
            expect(everyRowLength()).toBe(4 * 8 * bytes)
        },
        EXHAUSTIVE,
    )
})
