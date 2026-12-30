/**
 * GF(2^8) arithmetic on whole rows of bytes, four bytes at a time
 * (specification section 7.1). Internal: the package exports nothing from
 * this module.
 *
 * A row holds one byte for each payload byte: a share's data, a row of
 * coefficients, or a result. Every multiplication in splitting and in
 * combining is a row times one constant, and the constant is built from
 * share ids, which are public. The bytes of the rows are secret. They are
 * only ever shifted, masked and XORed, so no branch and no index depends on
 * them (section 2.5), and the work depends only on the length of the row
 * (section 4.3). The constant is used only to build masks, so the work does
 * not depend on it either.
 *
 * The four bytes of a word are worked on side by side and never mix, so the
 * byte order of the platform does not matter.
 *
 * @module
 */

/**
 * A row of bytes held as 32-bit words, four bytes to a word. The last word
 * is filled up with zero bytes.
 */
export type Row = Int32Array

/** A copy of `bytes` as a row. */
export function toRow(bytes: Uint8Array): Row {
    const padded = new Uint8Array(4 * Math.ceil(bytes.length / 4))
    padded.set(bytes)
    return new Int32Array(padded.buffer)
}

/** A row of `length` zero bytes. */
export function zeroRow(length: number): Row {
    return new Int32Array(Math.ceil(length / 4))
}

/**
 * Zero when every byte of the row is zero, and another number when one is
 * not. Every word is looked at.
 */
export function anyBit(row: Row): number {
    let bits = 0
    const words = row.length
    for (let w = 0; w !== words; w++) bits |= row[w] as number
    return bits
}

/**
 * The first `length` bytes of a row. This is a view of the row's own memory,
 * not a copy: it changes when the row does, and wiping either wipes both.
 */
export function rowBytes(row: Row, length: number): Uint8Array {
    return new Uint8Array(row.buffer, row.byteOffset, length)
}

// Each of the four bytes of v, doubled. The low seven bits of each byte move
// up one place. Where a byte's top bit was set, the low terms of the
// reduction polynomial, 0x1D, are added to that byte. The product is at most
// 0x1D1D1D1D, so it is exact on every engine.
function double(v: number): number {
    return ((v & 0x7f7f7f7f) << 1) ^ (((v >> 7) & 0x01010101) * 0x1d)
}

// Each of the four bytes of v, multiplied by one constant. m0 to m7 are the
// constant's bits as masks, lowest first: all ones where the bit is set.
function scale(
    v: number,
    m0: number,
    m1: number,
    m2: number,
    m3: number,
    m4: number,
    m5: number,
    m6: number,
    m7: number,
): number {
    let r = v & m0
    let t = double(v)
    r ^= t & m1
    t = double(t)
    r ^= t & m2
    t = double(t)
    r ^= t & m3
    t = double(t)
    r ^= t & m4
    t = double(t)
    r ^= t & m5
    t = double(t)
    r ^= t & m6
    t = double(t)
    r ^= t & m7
    return r
}

// The loops below end on `!==`, not `<`. Reading or writing a typed array
// past its end does nothing, so a loop that ran one word too far would give
// the same result, and no test could tell.

/**
 * `acc = acc · c XOR d`, for every byte of the rows. `c` is a field element,
 * 0 to 255, and must not be secret. `d` must be at least as long as `acc`.
 *
 * This is one step of evaluating a polynomial by Horner's method.
 */
export function mulAdd(acc: Row, c: number, d: Row): void {
    const m0 = 0 - (c & 1)
    const m1 = 0 - ((c >> 1) & 1)
    const m2 = 0 - ((c >> 2) & 1)
    const m3 = 0 - ((c >> 3) & 1)
    const m4 = 0 - ((c >> 4) & 1)
    const m5 = 0 - ((c >> 5) & 1)
    const m6 = 0 - ((c >> 6) & 1)
    const m7 = 0 - ((c >> 7) & 1)
    const words = acc.length
    for (let w = 0; w !== words; w++) {
        acc[w] = scale(acc[w] as number, m0, m1, m2, m3, m4, m5, m6, m7) ^ (d[w] as number)
    }
}

/**
 * `out = (a XOR b) · c`, for every byte of the rows. `c` is a field element,
 * 0 to 255, and must not be secret. `a` and `b` must be at least as long as
 * `out`, and `out` may be `a` or `b` itself.
 *
 * This is one step of a divided difference, where `c` is the inverse of the
 * XOR of two share ids (section 4.3).
 */
export function diffMul(out: Row, a: Row, b: Row, c: number): void {
    const m0 = 0 - (c & 1)
    const m1 = 0 - ((c >> 1) & 1)
    const m2 = 0 - ((c >> 2) & 1)
    const m3 = 0 - ((c >> 3) & 1)
    const m4 = 0 - ((c >> 4) & 1)
    const m5 = 0 - ((c >> 5) & 1)
    const m6 = 0 - ((c >> 6) & 1)
    const m7 = 0 - ((c >> 7) & 1)
    const words = out.length
    for (let w = 0; w !== words; w++) {
        out[w] = scale((a[w] as number) ^ (b[w] as number), m0, m1, m2, m3, m4, m5, m6, m7)
    }
}
