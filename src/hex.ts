/**
 * Hex digits to numbers and back, with no branch on, and no table indexed
 * by, the digit (specification section 2.5). Internal: the package exports
 * nothing from this module.
 *
 * Share data and secrets are written in hex, so a digit is as sensitive as
 * the value it stands for. Both functions do a few comparisons, turned into
 * masks.
 *
 * @module
 */

/**
 * The value of a hex digit, from its character code: 0 to 15 for `0` to `9`,
 * `a` to `f` and `A` to `F`, and −1 for every other code. Only these 22
 * ASCII characters are hex digits.
 */
export function hexValue(code: number): number {
    // 0 to 9 for "0" to "9".
    const digit = code - 48
    // 0 to 5 for "a" to "f", and for "A" to "F", which differ from them only
    // in the bit that 32 sets.
    const letter = (code | 32) - 97
    // All ones where the number is in its range: neither it nor its distance
    // from the top of the range is negative.
    const isDigit = ~((digit | (9 - digit)) >> 31)
    const isLetter = ~((letter | (5 - letter)) >> 31)
    return (digit & isDigit) | ((letter + 10) & isLetter) | ~(isDigit | isLetter)
}

/**
 * The character code of the hex digit for a value from 0 to 15, in lower
 * case.
 */
export function hexCode(value: number): number {
    // "0" is 48, and "a" is 87 + 10. The 39 between them is added for values
    // above 9, where 9 − value is negative.
    return value + 48 + (39 & ((9 - value) >> 31))
}
