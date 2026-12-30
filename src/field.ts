/**
 * Arithmetic in the binary fields GF(2^3) to GF(2^20). Internal: the package
 * exports nothing from this module.
 *
 * GF(2^8) is the field of share format 3 (specification section 2.5). The
 * other sizes are the `bits` settings of versions 1.x and 2.x, which the
 * legacy entry point reads and writes (section 6.3). At 8 bits the two are
 * the same field, so they share this code and its tests.
 *
 * Neither function branches on its operands or uses one as an index
 * (section 2.5), so both may be given secret values. They do the same work
 * for every pair of operands of a field.
 *
 * @module
 */

/** A field size, and the numbers its arithmetic needs. */
export interface Field {
    /** Bits in an element: 3 to 20. */
    readonly bits: number
    /** `bits − 1`: the position of an element's top bit. */
    readonly top: number
    /** The largest element, `2^bits − 1`, which is also the mask of an element. */
    readonly max: number
    /** The reduction polynomial without its `x^bits` term. */
    readonly low: number
}

// The reduction polynomial of each size from 3 to 20 bits, without its top
// term. These are the polynomials 1.x and 2.x use, and all are primitive.
// At 8 bits it is x^8 + x^4 + x^3 + x^2 + 1, 0x11D.
const POLYNOMIALS: readonly number[] = [3, 3, 5, 3, 3, 29, 17, 9, 5, 83, 27, 43, 3, 45, 9, 39, 39, 9]

/** The field of `bits` bits. `bits` must be a whole number from 3 to 20. */
export function field(bits: number): Field {
    return { bits, top: bits - 1, max: 2 ** bits - 1, low: POLYNOMIALS[bits - 3] as number }
}

/** The field of share format 3, and of 1.x and 2.x at their default setting. */
export const GF256: Field = field(8)

/**
 * `a · b`. Both must be elements of the field: whole numbers from 0 to
 * `f.max`.
 *
 * The bits of `b` are taken from the top down. At each one the result so far
 * is doubled, and `a` is added where the bit is set. Section 2.5 gives the
 * same product with the bits taken from the bottom up.
 */
export function multiply(a: number, b: number, f: Field): number {
    let r = 0
    for (let i = f.top; i >= 0; i--) {
        // Double r. Its top bit, if set, is replaced by the low terms of the
        // reduction polynomial.
        r = ((r << 1) ^ (f.low & (0 - (r >> f.top)))) & f.max
        // `0 - x`, not `-x`: section 2.5 explains why.
        r ^= a & (0 - ((b >> i) & 1))
    }
    return r
}

/**
 * `1 / a`: the element that gives 1 when multiplied by `a`. It is `a` to the
 * power `2^bits − 2`, the product of `a^2`, `a^4` and so on up to
 * `a^(2^(bits − 1))`.
 *
 * Zero has no inverse, and the result for zero is zero. Callers never ask:
 * every divisor is the XOR of two different share ids.
 */
export function invert(a: number, f: Field): number {
    let square = a
    let r = 1
    for (let i = 0; i < f.top; i++) {
        square = multiply(square, square, f)
        r = multiply(r, square, f)
    }
    return r
}
