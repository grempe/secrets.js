// Checks of the field arithmetic that every engine must pass (specification
// sections 2.5 and 7.1). Engines differ in how they hold 32-bit values, and
// the arithmetic works four bytes to a 32-bit word, so "it passed on Node"
// says nothing about another engine.
//
// This module is shared by the Vitest suite (test/field.test.ts and
// test/rows.test.ts), which runs on Node, in the browsers and in the Workers
// runtime, and by the plain script for runtimes that have no test framework
// (test/conformance/plain.ts): Deno, Bun and Hermes. So it uses nothing but
// the language. Each check throws on the first difference and returns how
// many cases it compared.
//
// The references here are written out again, on purpose, and share no code
// with src/: the multiplication of section 2.5 exactly as the specification
// gives it, and the log and exp tables that 1.x and 2.x multiply with.

import { type Field, field, GF256, invert, multiply } from "../../src/field.ts"
import { diffMul, mulAdd, type Row, rowBytes, toRow } from "../../src/rows.ts"

function fail(message: string): never {
    throw new Error(`field arithmetic: ${message}`)
}

const hex = (value: number): string => `0x${value.toString(16)}`

/** Multiplication in GF(2^8), as section 2.5 writes it. */
export function plainMul(a: number, b: number): number {
    let [r, x, y] = [0, a, b]
    for (let i = 0; i < 8; i++) {
        r = r ^ (x & (0 - (y & 1)))
        x = ((x << 1) ^ (0x1d & (0 - (x >> 7)))) & 0xff
        y = y >> 1
    }
    return r
}

/** The check values of section 2.5. */
export function checkValues(): number {
    const products: readonly (readonly [number, number, number])[] = [
        [0x02, 0x80, 0x1d],
        [0x53, 0xca, 0x8f],
        [0xff, 0xff, 0xe2],
    ]
    for (const [a, b, expected] of products) {
        const found = multiply(a, b, GF256)
        if (found !== expected) fail(`mul(${hex(a)}, ${hex(b)}) is ${hex(found)}, not ${hex(expected)}`)
    }
    const inverses: readonly (readonly [number, number])[] = [
        [0x02, 0x8e],
        [0xff, 0xfd],
    ]
    for (const [a, expected] of inverses) {
        const found = invert(a, GF256)
        if (found !== expected) fail(`the inverse of ${hex(a)} is ${hex(found)}, not ${hex(expected)}`)
    }
    return products.length + inverses.length
}

/** Every product in GF(2^8), against section 2.5: 65,536 of them. */
export function everyProduct(): number {
    let compared = 0
    for (let a = 0; a < 256; a++) {
        for (let b = 0; b < 256; b++) {
            const [found, expected] = [multiply(a, b, GF256), plainMul(a, b)]
            if (found !== expected) fail(`mul(${hex(a)}, ${hex(b)}) is ${hex(found)}, not ${hex(expected)}`)
            compared++
        }
    }
    return compared
}

/** Every inverse in GF(2^8): 255 of them, and zero. */
export function everyInverse(): number {
    if (invert(0, GF256) !== 0) fail("the result for zero is not zero")
    const seen = new Set<number>()
    for (let a = 1; a < 256; a++) {
        const inverse = invert(a, GF256)
        if (plainMul(a, inverse) !== 1) fail(`${hex(a)} times its inverse ${hex(inverse)} is not 1`)
        seen.add(inverse)
    }
    if (seen.size !== 255) fail(`${seen.size} different inverses, not 255`)
    return seen.size
}

/** The fields of 1.x and 2.x, as those versions build them: by tables. */
export type Tables = { readonly field: Field; readonly logs: Int32Array; readonly exps: Int32Array }

const PRIMITIVE = [0, 0, 1, 3, 3, 5, 3, 3, 29, 17, 9, 5, 83, 27, 43, 3, 45, 9, 39, 39, 9]

/** The log and exp tables of 2.1.0's `init(bits)`. */
export function tables(bits: number): Tables {
    const size = 2 ** bits
    const [logs, exps] = [new Int32Array(size), new Int32Array(size)]
    let x = 1
    for (let i = 0; i < size; i++) {
        exps[i] = x
        logs[x] = i
        x = x << 1
        if (x >= size) {
            x = x ^ (PRIMITIVE[bits] as number)
            x = x & (size - 1)
        }
    }
    return { field: field(bits), logs, exps }
}

/** A product as 1.x and 2.x compute it. */
export function tableMul(a: number, b: number, { field: f, logs, exps }: Tables): number {
    if (a === 0 || b === 0) return 0
    return exps[((logs[a] as number) + (logs[b] as number)) % f.max] as number
}

// Elements that a fault would most likely show on, then others spread over
// the field: a fixed list, the same on every engine and every run.
function sample(max: number, count: number): number[] {
    const picked = new Set<number>([0, 1, 2, 3, max, max - 1, max >>> 1, (max >>> 1) + 1])
    for (let bit = 1; bit <= max; bit *= 2) picked.add(bit)
    let state = 0x9e3779b9
    while (picked.size < count) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        picked.add(state % (max + 1))
    }
    return [...picked]
}

/**
 * One field of 1.x and 2.x against its tables. Every pair of elements up to
 * 8 bits, and 256 elements with each other above that. Then inverses, for
 * the same elements.
 */
export function fieldAgainstTables(bits: number): number {
    const reference = tables(bits)
    const f = reference.field
    const elements = bits <= 8 ? Array.from({ length: f.max + 1 }, (_, i) => i) : sample(f.max, 256)
    let compared = 0
    for (const a of elements) {
        for (const b of elements) {
            const [found, expected] = [multiply(a, b, f), tableMul(a, b, reference)]
            if (found !== expected) {
                fail(`${bits} bits: mul(${hex(a)}, ${hex(b)}) is ${hex(found)}, not ${hex(expected)}`)
            }
            compared++
        }
        const inverse = invert(a, f)
        const product = tableMul(a, inverse, reference)
        if (product !== (a === 0 ? 0 : 1)) fail(`${bits} bits: ${hex(a)} times its inverse is ${hex(product)}`)
        compared++
    }
    return compared
}

/** The field sizes of 1.x and 2.x. */
export const LEGACY_BITS: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

/** Every field of 1.x and 2.x against its tables. */
export function everyField(): number {
    let compared = 0
    for (const bits of LEGACY_BITS) compared += fieldAgainstTables(bits)
    return compared
}

// What the other three bytes of a word hold while one byte is tested: all
// zeros, all ones, and a mix that is different in each place.
const NEIGHBOURS: readonly ((index: number) => number)[] = [
    () => 0x00,
    () => 0xff,
    (index) => (index * 151 + 77) & 0xff,
]

/**
 * The word arithmetic against the byte arithmetic: every byte value, in
 * every position in a word, times every constant, for both row operations.
 * 256 values × 4 positions × 3 fillings of the rest of the word × 256
 * constants × 2 operations: 1,572,864 products, each compared.
 */
export function everyWordProduct(): number {
    const table = new Uint8Array(65536)
    for (let a = 0; a < 256; a++) for (let c = 0; c < 256; c++) table[a * 256 + c] = plainMul(a, c)

    // One row holds every case for one constant: 3 fillings × 4 positions ×
    // 256 values, a word for each.
    const bytes = new Uint8Array(3 * 4 * 256 * 4)
    let at = 0
    for (const neighbour of NEIGHBOURS) {
        for (let position = 0; position < 4; position++) {
            for (let value = 0; value < 256; value++) {
                for (let lane = 0; lane < 4; lane++) bytes[at + lane] = neighbour(at + lane)
                bytes[at + position] = value
                at += 4
            }
        }
    }
    const other = new Uint8Array(bytes.length)
    for (let i = 0; i < other.length; i++) other[i] = (i * 89 + 41) & 0xff

    let compared = 0
    for (let c = 0; c < 256; c++) {
        // acc = acc · c XOR d
        const acc = toRow(bytes)
        mulAdd(acc, c, toRow(other))
        const sums = rowBytes(acc, bytes.length)
        // out = (a XOR b) · c
        const out = toRow(bytes)
        diffMul(out, out, toRow(other), c)
        const differences = rowBytes(out, bytes.length)
        for (let i = 0; i < bytes.length; i++) {
            const [a, d] = [bytes[i] as number, other[i] as number]
            const sum = (table[a * 256 + c] as number) ^ d
            if (sums[i] !== sum)
                fail(`mulAdd: byte ${i}, ${hex(a)} · ${hex(c)} XOR ${hex(d)} is ${hex(sums[i] as number)}`)
            const difference = table[(a ^ d) * 256 + c] as number
            if (differences[i] !== difference) {
                fail(`diffMul: byte ${i}, (${hex(a)} XOR ${hex(d)}) · ${hex(c)} is ${hex(differences[i] as number)}`)
            }
        }
        // Every byte was compared, the fillings too. What is counted is the
        // cases: one for each word, for each of the two operations.
        compared += 2 * (bytes.length / 4)
    }
    return compared
}

/** Rows of these lengths: none, less than a word, and around whole words. */
export const ROW_LENGTHS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 15, 16, 17, 31, 32, 33, 61, 255, 1021]

function pattern(length: number, seed: number): Uint8Array {
    const bytes = new Uint8Array(length)
    let state = seed
    for (let i = 0; i < length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        bytes[i] = state >>> 24
    }
    return bytes
}

function sameBytes(what: string, found: Uint8Array, expected: Uint8Array): void {
    if (found.length !== expected.length) fail(`${what}: ${found.length} bytes, not ${expected.length}`)
    for (let i = 0; i < expected.length; i++) {
        if (found[i] !== expected[i]) fail(`${what}: byte ${i} is ${found[i]}, not ${expected[i]}`)
    }
}

/**
 * Rows whose length is not a whole number of words. For each length and
 * each of 8 constants: both row operations against the byte arithmetic, the
 * zero filling of the last word, and `diffMul` writing over either of its
 * inputs. Returns the number of bytes compared.
 */
export function everyRowLength(): number {
    let compared = 0
    for (const length of ROW_LENGTHS) {
        const [a, b] = [pattern(length, length + 1), pattern(length, length + 1000)]
        const words = Math.ceil(length / 4)

        const row: Row = toRow(a)
        if (row.length !== words) fail(`a row of ${length} bytes has ${row.length} words, not ${words}`)
        sameBytes(`the bytes of a row of ${length}`, rowBytes(row, length), a)
        const filled = rowBytes(row, 4 * words)
        for (let i = length; i < filled.length; i++) {
            if (filled[i] !== 0) fail(`a row of ${length} bytes is not filled up with zeros`)
        }

        for (const c of [0x00, 0x01, 0x02, 0x1d, 0x53, 0x80, 0x8e, 0xff]) {
            const sum = a.map((byte, i) => plainMul(byte, c) ^ (b[i] as number))
            const difference = a.map((byte, i) => plainMul(byte ^ (b[i] as number), c))

            const acc = toRow(a)
            mulAdd(acc, c, toRow(b))
            sameBytes(`mulAdd, ${length} bytes, constant ${hex(c)}`, rowBytes(acc, length), sum)

            const apart = new Int32Array(words).fill(-1)
            diffMul(apart, toRow(a), toRow(b), c)
            sameBytes(`diffMul, ${length} bytes, constant ${hex(c)}`, rowBytes(apart, length), difference)

            const overFirst = toRow(a)
            diffMul(overFirst, overFirst, toRow(b), c)
            sameBytes(`diffMul over its first row, ${length} bytes`, rowBytes(overFirst, length), difference)

            const overSecond = toRow(b)
            diffMul(overSecond, toRow(a), overSecond, c)
            sameBytes(`diffMul over its second row, ${length} bytes`, rowBytes(overSecond, length), difference)

            compared += 4 * length
        }
    }
    return compared
}

export type ArithmeticSummary = { readonly total: number; readonly lines: readonly string[] }

/** Runs every check above. */
export function checkArithmetic(): ArithmeticSummary {
    const counts: readonly (readonly [string, number])[] = [
        ["check values of section 2.5", checkValues()],
        ["products in GF(2^8), all of them", everyProduct()],
        ["inverses in GF(2^8), all of them", everyInverse()],
        ["products and inverses in the fields of 3 to 20 bits", everyField()],
        ["products four bytes at a time, against one at a time", everyWordProduct()],
        ["bytes in rows that are not a whole number of words", everyRowLength()],
    ]
    let total = 0
    for (const [, count] of counts) total += count
    return { total, lines: counts.map(([what, count]) => `${count} ${what}`) }
}
