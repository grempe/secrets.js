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
 *
 * A number that is not a character code gives −1 too: `NaN`, which is what
 * `charCodeAt()` gives past the end of a string, a fraction, or a number
 * outside 0 to 65,535.
 */
export function hexValue(code: number): number {
    // The code as a 32-bit integer, and all ones where that is another
    // number than the one given: for NaN, a fraction, or a number that does
    // not fit. A comparison turned into a mask, like the two below.
    const whole = code | 0
    const isOther = 0 - Number(whole !== code)
    // 0 to 9 for "0" to "9".
    const digit = whole - 48
    // 0 to 5 for "a" to "f", and for "A" to "F", which differ from them only
    // in the bit that 32 sets.
    const letter = (whole | 32) - 97
    // All ones where the number is in its range: neither it nor its distance
    // from the top of the range is negative.
    const isDigit = ~((digit | (9 - digit)) >> 31)
    const isLetter = ~((letter | (5 - letter)) >> 31)
    return (digit & isDigit) | ((letter + 10) & isLetter) | ~(isDigit | isLetter) | isOther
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

// How many bytes are turned into text at a time: twice as many character
// codes are handed to String.fromCharCode() in one call, and engines limit
// how many arguments a call may have.
const AT_A_TIME = 2048

/**
 * The hex text of the bytes from position `from` up to, not including,
 * `to`: two digits a byte, in lower case.
 */
export function toHex(bytes: Uint8Array, from: number, to: number): string {
    let text = ""
    let at = from
    while (at !== to) {
        const end = Math.min(at + AT_A_TIME, to)
        const codes = new Uint8Array(2 * (end - at))
        for (let i = at; i !== end; i++) {
            const byte = bytes[i] as number
            codes[2 * (i - at)] = hexCode(byte >> 4)
            codes[2 * (i - at) + 1] = hexCode(byte & 15)
        }
        // apply() reads the codes by index. Spreading them would ask the
        // array for an iterator.
        text += String.fromCharCode.apply(null, codes as unknown as number[])
        at = end
    }
    return text
}

/**
 * Reads `count` bytes from hex text, two digits a byte from position `from`
 * of the text, into `out` from position `at`.
 *
 * Returns a negative number if any of the characters was not a hex digit,
 * and what is in `out` is then of no use. Every character is looked at
 * first: the answer does not come sooner for a bad digit near the start.
 */
export function fromHex(out: Uint8Array, at: number, text: string, from: number, count: number): number {
    let all = 0
    for (let i = 0; i !== count; i++) {
        const high = hexValue(text.charCodeAt(from + 2 * i))
        const low = hexValue(text.charCodeAt(from + 2 * i + 1))
        all |= high | low
        out[at + i] = (high << 4) | low
    }
    return all
}
