/**
 * secrets.js-grempe/legacy: reads and writes the shares of versions 1.x and
 * 2.x. Specification section 6.3.
 *
 * For the same arguments, and for `share()` the same random bytes for its
 * coefficients as 2.1.0 draws under Node, each function returns what version
 * 2.1.0 returns, and throws where 2.1.0 throws. Tests hold it to that,
 * against the published 2.1.0 and 1.2.0. What differs from 2.x:
 *
 * - `bits` and `padLength` are options of `share()`. There is no `init()`,
 *   and nothing is kept between calls.
 * - Every error the library throws is a `SecretsError`. An error that is
 *   not the library's passes through: one that an object of the caller's
 *   throws when it is read, one that `crypto.getRandomValues()` itself
 *   throws, and the engine's own for a result too long to hold.
 * - Random bytes come only from `crypto.getRandomValues()`. There is no
 *   `setRNG()`, `random()` or `getConfig()`. The test of the random source
 *   that 2.x makes in `init()` is made by each call of `share()`.
 * - The field arithmetic does not branch on, or index a table by, a secret
 *   value.
 *
 * The share format of 1.x and 2.x has no check of any kind. A wrong,
 * damaged or missing share gives a wrong secret, and no error. The main
 * entry point, `secrets.js-grempe`, makes shares that are checked.
 *
 * @module
 */
import { SecretsError, type SecretsErrorDetails } from "./errors.ts"
import { type Field, field, invert, multiply } from "./field.ts"
import { hexCode, hexValue } from "./hex.ts"
import { add } from "./lists.ts"
import { randomBytes } from "./random.ts"

/** A whole number from `min` to `max`. */
function isWhole(value: unknown, min: number, max: number): value is number {
    return Number.isInteger(value) && (value as number) >= min && (value as number) <= max
}

function refuse(message: string): never {
    throw new SecretsError("ERR_ARGUMENT", message)
}

// 2.x treats every value that counts as false as "not given": 0 and NaN as
// well as undefined. So do the three functions below.

function fieldOf(bits: unknown): Field {
    const chosen = bits || 8
    if (!isWhole(chosen, 3, 20)) refuse("bits must be a whole number from 3 to 20")
    return field(chosen)
}

function padLengthOf(padLength: unknown): number {
    const chosen = padLength || 128
    if (!isWhole(chosen, 1, 1024)) refuse("padLength must be a whole number from 0 to 1024")
    return chosen
}

function charBytesOf(bytesPerChar: unknown): number {
    const chosen = bytesPerChar || 2
    if (!isWhole(chosen, 1, 6)) refuse("bytesPerChar must be a whole number from 1 to 6")
    return chosen
}

// The numbers that 1.x and 2.x work on are long: a secret or a share's data
// read as one number. Such a number is held here as its digits, lowest digit
// first, in one of two bases: 16, a hex digit to a place, as it is written;
// and 2^bits, a field element to a place, as it is shared.

/**
 * The hex digits of a text as numbers, last digit first. A character that is
 * not a hex digit gives −1.
 */
function digitsOf(text: string): Int8Array {
    const count = text.length
    const digits = new Int8Array(count)
    for (let i = 0; i !== count; i++) digits[i] = hexValue(text.charCodeAt(count - 1 - i))
    return digits
}

/** Whether every character was a hex digit. Looks at all of them. */
function allHex(digits: Int8Array): boolean {
    let all = 0
    for (let i = 0; i !== digits.length; i++) all |= digits[i] as number
    return all >= 0
}

/** The text of a number's hex digits, in lower case. */
function textOf(digits: ArrayLike<number>): string {
    let text = ""
    for (let i = digits.length; i !== 0; i--) text += String.fromCharCode(hexCode(digits[i - 1] as number))
    return text
}

/**
 * How many digits a number has without the zeros at its front. It stops at
 * the lowest digit, because what is before that is not a zero.
 */
function significant(digits: ArrayLike<number>): number {
    let size = digits.length
    while (digits[size - 1] === 0) size--
    return size
}

/**
 * The lowest `bits` bits of a number, moved from digits of `from` bits each
 * to `count` digits of `to` bits each.
 */
function regroup(source: ArrayLike<number>, from: number, bits: number, to: number, count: number): Int32Array {
    const out = new Int32Array(count)
    for (let k = 0; k !== bits; k++) {
        const bit = ((source[Math.floor(k / from)] as number) >> (k % from)) & 1
        const place = Math.floor(k / to)
        out[place] = (out[place] as number) | (bit << (k % to))
    }
    return out
}

/** A number's hex text, from its field elements. */
function hexOf(parts: Int32Array, f: Field, bits: number = f.bits * parts.length): string {
    return textOf(regroup(parts, f.bits, bits, 4, Math.ceil(bits / 4)))
}

/** How many hex digits a share's id takes, which depends on the field. */
function idDigits(f: Field): number {
    return f.max.toString(16).length
}

/** A share's text: the field size in base 36, the id in hex, then the data. */
function shareText(f: Field, id: number, parts: Int32Array): string {
    return f.bits.toString(36).toUpperCase() + id.toString(16).padStart(idDigits(f), "0") + hexOf(parts, f)
}

type Parsed = {
    readonly bits: number
    readonly id: number
    /** The data as it was written. */
    readonly data: string
    /** The data's hex digits, last first. */
    readonly digits: Int8Array
}

// 2.x accepts a String object for a share, as well as a string. This gives
// the text of either, and of nothing else. An object cannot fake it.
function stringOf(value: unknown): string | undefined {
    try {
        return String.prototype.valueOf.call(value)
    } catch {
        // Neither a string nor a String object.
    }
    return undefined
}

const NEW_FORMAT =
    "not a share made by version 1.x or 2.x: it starts as a share of the new format does, which the main entry point of secrets.js-grempe reads"

/** Reads one share. `where` holds its position in a list, if it came in one. */
function parse(share: unknown, where?: SecretsErrorDetails): Parsed {
    const text = stringOf(share)
    if (text !== undefined) {
        const bits = Number.parseInt(text.charAt(0), 36)
        if (isWhole(bits, 3, 20)) {
            const f = field(bits)
            const idEnd = 1 + idDigits(f)
            const id = Number.parseInt(text.slice(1, idEnd), 16)
            const data = text.slice(idEnd)
            // Every character after the first must be a hex digit. The id is
            // checked this way too, because parseInt() stops at the first
            // character it cannot read.
            const digits = digitsOf(text.slice(1))
            if (data !== "" && allHex(digits) && isWhole(id, 1, f.max)) {
                return { bits, id, data, digits: digits.subarray(0, data.length) }
            }
        }
    }
    // A share of the new format starts "v3_", or "03" when it is written as
    // hex. No old share starts either way, so the message can say where such
    // a text belongs, as ERR_LEGACY_SHARE does in the other direction. The
    // share itself is left out of the message: it is secret material.
    const isNew = text !== undefined && (text.slice(0, 3) === "v3_" || text.slice(0, 2) === "03")
    throw new SecretsError("ERR_SHARE_FORMAT", isNew ? NEW_FORMAT : "not a share made by version 1.x or 2.x", where)
}

// The most entries a list of shares may have. The largest field, of 20
// bits, has this many ids, so a longer list could only hold shares it holds
// already.
const MAX_LIST = 1_048_575

// A list of shares is read as specification section 6.1 has the main entry
// read one. Its length is read once, and must be a whole number. Its
// entries are then copied, each read once and only as the list's own,
// before any is examined: a hole is not a share, whatever a prototype holds
// at that index. The array's iterator is not used. The copy gets its
// entries by add(), so that it is read back from itself and not from a
// prototype either.
function listOf(shares: unknown): unknown[] {
    if (!Array.isArray(shares)) refuse("shares must be an array")
    const count: unknown = shares.length
    if (!isWhole(count, 0, MAX_LIST)) refuse("shares must be an array of at most 1,048,575 shares")
    const entries: unknown[] = []
    for (let i = 0; i !== count; i++) add(entries, Object.hasOwn(shares, i) ? shares[i] : undefined)
    return entries
}

function mismatch(message: string): never {
    throw new SecretsError("ERR_SHARE_MISMATCH", message)
}

/**
 * What each share's data is multiplied by to give the value at `at`: the
 * value there of the polynomial that is 1 at this share's id and 0 at every
 * other one's. It is built from ids alone, which are public.
 */
function weights(ids: readonly number[], at: number, f: Field): Int32Array {
    const count = ids.length
    const result = new Int32Array(count)
    for (let i = 0; i !== count; i++) {
        let over = 1
        let under = 1
        for (let j = 0; j !== count; j++) {
            if (j !== i) {
                over = multiply(over, at ^ (ids[j] as number), f)
                under = multiply(under, (ids[i] as number) ^ (ids[j] as number), f)
            }
        }
        result[i] = multiply(over, invert(under, f), f)
    }
    return result
}

/**
 * The value at `at` of the polynomial through the shares, for each field
 * element of their data: the secret's number at 0, another share's data at
 * its id. `first` is the first share of the list, already read, and gives
 * the field. The others are read here, one at a time, and a share that
 * repeats one already seen is not kept.
 */
function interpolate(list: readonly unknown[], count: number, first: Parsed, at: number): Int32Array {
    const f = field(first.bits)
    const ids: number[] = []
    const rows: Int8Array[] = []
    // For each id, its data without the zeros at the front, in lower case.
    const seen = new Map<number, string>()
    let shortest = Number.POSITIVE_INFINITY
    let longest = 0
    let mostSignificant = 0
    let widest = 0

    const take = (share: Parsed): void => {
        if (share.bits !== first.bits) mismatch("the shares were made with different bits settings")
        const size = significant(share.digits)
        const written = textOf(share.digits.subarray(0, size))
        shortest = Math.min(shortest, share.digits.length)
        longest = Math.max(longest, share.digits.length)
        mostSignificant = Math.max(mostSignificant, size)
        const known = seen.get(share.id)
        if (known === undefined) {
            seen.set(share.id, written)
            add(ids, share.id)
            add(rows, share.digits)
            widest = Math.max(widest, share.digits.length)
        } else if (known !== written) {
            // The same share twice is fine. Two that differ cannot both
            // belong to the secret.
            mismatch("two shares have the same id and different data")
        }
    }
    take(first)
    for (let i = 1; i !== count; i++) take(parse(list[i], { index: i }))

    // Shares of one secret hold the same number of digits. Where bits is not
    // a multiple of 4, newShare() can put zeros at the front of a share, so
    // there a share may be longer than the shortest if the extra digits are
    // all zeros. This is the rule of 2.1.0, no stricter and no looser.
    if (mostSignificant > shortest || (f.bits % 4 === 0 && longest !== shortest)) {
        mismatch("the shares have different lengths")
    }

    // A repeated share adds nothing, so it does not make the result longer.
    const places = Math.ceil((4 * widest) / f.bits)
    const result = new Int32Array(places)
    const weight = weights(ids, at, f)
    for (let i = 0; i !== rows.length; i++) {
        const digits = rows[i] as Int8Array
        const parts = regroup(digits, 4, 4 * digits.length, f.bits, places)
        for (let p = 0; p !== places; p++) {
            result[p] = (result[p] as number) ^ multiply(parts[p] as number, weight[i] as number, f)
        }
    }
    return result
}

// A random source that gives nothing but zeros is broken, and every share
// made from it would be the secret itself. A working source gives 128 zero
// bits in a row once in 2^128 times.
function onlyZeros(): never {
    throw new SecretsError("ERR_NO_RANDOM", "crypto.getRandomValues() returned only zeros, 128 zero bits in a row")
}

function ownOption(options: object, name: string): unknown {
    return Object.hasOwn(options, name) ? (options as Record<string, unknown>)[name] : undefined
}

/**
 * Splits a secret into shares, in the format of versions 1.x and 2.x.
 *
 * @param secretHex The secret, as hex digits. It may be empty.
 * @param numShares How many shares to make: 2 to `2^bits − 1`.
 * @param threshold How many shares are needed to get the secret back: 2 to
 *   `numShares`.
 * @param options `bits` is the field size, 3 to 20, by default 8. `padLength`
 *   hides the secret's length: the secret is padded with zeros to a multiple
 *   of this many bits, 1 to 1024, by default 128. As in 2.x, 0 means the
 *   default.
 * @returns The shares, in id order from 1.
 * @throws SecretsError `ERR_ARGUMENT` for a wrong argument, `ERR_NO_RANDOM`
 *   if the platform has no `crypto.getRandomValues()`, or if it gives only
 *   zeros: 16 zero bytes when the call tests it, or 128 zero bits in a row
 *   as coefficients.
 */
export function share(
    secretHex: string,
    numShares: number,
    threshold: number,
    options?: { bits?: number | undefined; padLength?: number | undefined },
): string[] {
    // Each option is read once, and only as the object's own property, so
    // that nothing planted on Object.prototype can set one.
    if (options !== undefined && (typeof options !== "object" || options === null)) {
        refuse("options must be an object")
    }
    const f = fieldOf(options && ownOption(options, "bits"))
    const padLength = padLengthOf(options && ownOption(options, "padLength"))
    if (typeof secretHex !== "string") refuse("the secret must be a string of hex digits")
    if (!isWhole(numShares, 2, f.max)) refuse(`numShares must be a whole number from 2 to ${f.max}, at ${f.bits} bits`)
    if (!isWhole(threshold, 2, numShares)) refuse("threshold must be a whole number from 2 to numShares")

    // The number that is shared: the secret's digits with a 1 in front of
    // them, which marks where the secret starts, since zeros in front of a
    // number would otherwise be lost. Zeros are then put before the marker,
    // up to a multiple of padLength bits.
    const secret = digitsOf(secretHex)
    if (!allHex(secret)) refuse("the secret must be a string of hex digits")
    const marked = new Int8Array(secret.length + 1)
    marked.set(secret)
    marked[secret.length] = 1
    const length = 4 * secret.length + 1
    const count = Math.ceil((padLength * Math.ceil(length / padLength)) / f.bits)
    const parts = regroup(marked, 4, length, f.bits, count)

    // 2.x tests its random source in init(), before any share is made, and
    // refuses one that gives 128 zero bits. Here each call makes that test,
    // on 16 bytes that are used for nothing else. They are not secret, but
    // there is no reason to stop at the first that is not zero.
    const probe = randomBytes(16)
    let anyBit = 0
    for (let i = 0; i !== 16; i++) anyBit |= probe[i] as number
    if (anyBit === 0) onlyZeros()

    // 2.x under Node draws each coefficient as whole bytes, reads them as
    // hex digits, and uses the first digits that hold `bits` bits. Where
    // that is not all of them, the last digit is not used. (In a browser 2.x
    // draws four bytes for each coefficient. That is not followed here.)
    const bytesEach = Math.ceil(f.bits / 8)
    const unused = 8 * bytesEach - 4 * Math.ceil(f.bits / 4)

    const values: Int32Array[] = []
    for (let s = 0; s !== numShares; s++) add(values, new Int32Array(count))
    const coefficients = new Int32Array(threshold)
    // How many zero bits the coefficients of this call have held in a row.
    // 2.x since 2.0.1 refuses the source at 128, and so does this. Zero is a
    // coefficient like any other, and is used like any other. A coefficient
    // is a secret value, so the count is kept with masks: the one branch is
    // on the count reaching 128, which is the error itself and says nothing
    // about a secret (specification section 2.5).
    let zeroBits = 0
    // In the order 2.x draws in: the lowest field element first, and for
    // each one the coefficients from the lowest power up.
    for (let p = 0; p !== count; p++) {
        const random = randomBytes((threshold - 1) * bytesEach)
        coefficients[0] = parts[p] as number
        for (let c = 1; c !== threshold; c++) {
            let drawn = 0
            for (let b = 0; b !== bytesEach; b++) drawn = (drawn << 8) | (random[(c - 1) * bytesEach + b] as number)
            const coefficient = (drawn >> unused) & f.max
            // All ones for a coefficient of zero, and zero for any other.
            const isZero = ~((coefficient | (0 - coefficient)) >> 31)
            zeroBits = (zeroBits + f.bits) & isZero
            if (zeroBits >= 128) onlyZeros()
            coefficients[c] = coefficient
        }
        // The polynomial's value at each share's id, by Horner's method. The
        // id is public; the coefficients and the value are not.
        for (let s = 0; s !== numShares; s++) {
            let y = 0
            for (let c = threshold; c !== 0; c--) y = multiply(y, s + 1, f) ^ (coefficients[c - 1] as number)
            ;(values[s] as Int32Array)[p] = y
        }
    }
    const shares: string[] = []
    for (let s = 0; s !== numShares; s++) add(shares, shareText(f, s + 1, values[s] as Int32Array))
    return shares
}

/**
 * Combines shares of versions 1.x and 2.x into the secret they were made
 * from.
 *
 * Nothing in these shares can be checked. Too few shares, a share of
 * another secret, or a share that was changed, give a wrong result and no
 * error. An empty list gives an empty string, as in 2.x.
 *
 * @param shares The shares, in any order. A share given twice counts once.
 * @returns The secret, as hex digits.
 * @throws SecretsError `ERR_ARGUMENT` if `shares` is not an array, or has
 *   more than 1,048,575 entries,
 *   `ERR_SHARE_FORMAT` (with `index`) for something that is not a share, and
 *   `ERR_SHARE_MISMATCH` for shares that cannot belong together: different
 *   `bits`, different lengths, or one id with two different data.
 */
export function combine(shares: readonly string[]): string {
    const list = listOf(shares)
    const count = list.length
    if (count === 0) return ""
    const first = parse(list[0], { index: 0 })
    const f = field(first.bits)
    const parts = interpolate(list, count, first, 0)
    // The secret is what follows the marker: the digits below the highest
    // bit that is set. With no bit set there is no marker, and 2.x gives
    // the zeros back.
    const size = significant(parts)
    if (size === 0) return hexOf(parts, f)
    return hexOf(parts, f, f.bits * (size - 1) + 31 - Math.clz32(parts[size - 1] as number))
}

/**
 * Makes another share for an existing set, from at least the threshold
 * number of its shares.
 *
 * @param id The new share's id: a whole number from 1 to `2^bits − 1`, or a
 *   string holding one in hex. As in 2.x, the fraction of a number is
 *   dropped. Giving the id of one of the shares returns that share written
 *   anew: in lower case, and with zeros in front up to a whole number of
 *   field elements, which can make it longer than it was.
 * @param shares Shares of the set.
 * @returns The new share.
 * @throws SecretsError As `combine()`, and `ERR_ARGUMENT` for a wrong id or
 *   an empty list.
 */
export function newShare(id: number | string, shares: readonly string[]): string {
    const given: unknown = typeof id === "string" ? Number.parseInt(id, 16) : id
    if (typeof given !== "number") refuse("id must be a number, or a string holding one in hex")
    const list = listOf(shares)
    const count = list.length
    if (count === 0) refuse("shares must hold at least one share")
    const first = parse(list[0], { index: 0 })
    const f = field(first.bits)
    const at = Math.trunc(given)
    if (!isWhole(at, 1, f.max)) refuse(`id must be from 1 to ${f.max} for shares made at ${f.bits} bits`)
    return shareText(f, at, interpolate(list, count, first, at))
}

/**
 * Reads the parts of a share of versions 1.x and 2.x.
 *
 * @returns `bits`, the field size the share was made with; `id`, its number;
 *   and `data`, its hex digits as they were written.
 * @throws SecretsError `ERR_SHARE_FORMAT` for something that is not a share.
 */
export function extractShareComponents(share: string): { bits: number; id: number; data: string } {
    const { bits, id, data } = parse(share)
    return { bits, id, data }
}

/**
 * Converts a string to hex: each UTF-16 code unit becomes `bytesPerChar`
 * bytes, and the last character comes first, as in 2.x.
 *
 * @param bytesPerChar 1 to 6, by default 2.
 * @throws SecretsError `ERR_ARGUMENT` for a wrong argument, and for a
 *   character that does not fit in one byte when `bytesPerChar` is 1.
 */
export function str2hex(str: string, bytesPerChar?: number): string {
    if (typeof str !== "string") refuse("str must be a string")
    const width = 2 * charBytesOf(bytesPerChar)
    const max = 16 ** width - 1
    let hex = ""
    for (let i = 0; i !== str.length; i++) {
        const code = str.charCodeAt(i)
        if (code > max) refuse("a character does not fit in bytesPerChar bytes")
        hex = code.toString(16).padStart(width, "0") + hex
    }
    return hex
}

/**
 * Converts hex made by `str2hex()` back to the string.
 *
 * As in 2.x, the hex is not checked: it is read with `parseInt()`, group by
 * group, and a group that is not a number becomes the character U+0000.
 *
 * @param bytesPerChar 1 to 6, by default 2.
 * @throws SecretsError `ERR_ARGUMENT` for a wrong argument.
 */
export function hex2str(hex: string, bytesPerChar?: number): string {
    if (typeof hex !== "string") refuse("hex must be a string")
    const width = 2 * charBytesOf(bytesPerChar)
    const padded = "0".repeat((width - (hex.length % width)) % width) + hex
    let str = ""
    for (let i = 0; i !== padded.length; i += width) {
        str = String.fromCharCode(Number.parseInt(padded.slice(i, i + width), 16)) + str
    }
    return str
}
