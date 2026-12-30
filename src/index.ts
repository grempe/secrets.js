/**
 * secrets.js-grempe: Shamir's threshold secret sharing, share format 3.
 *
 * This is the main entry point. Shares made by versions 1.x and 2.x are
 * handled by the `secrets.js-grempe/legacy` entry point.
 *
 * @module
 */
import { byteLength, copyBytes, differ, isBytes, wipe } from "./bytes.ts"
import { SecretsError } from "./errors.ts"
import { GF256, invert } from "./field.ts"
import { fromHex, toHex } from "./hex.ts"
import { add } from "./lists.ts"
import { randomBytes } from "./random.ts"
import { anyBit, diffMul, mulAdd, type Row, rowBytes, toRow, zeroRow } from "./rows.ts"
import {
    build,
    CHECK,
    decode,
    HEADER,
    KEY,
    MAX_PAYLOAD,
    MAX_SHARE,
    MIN_SHARE,
    SECRET_AT,
    SET_ID,
    SET_ID_AT,
    TAG,
    THRESHOLD_AT,
    tagOf,
    VERSION,
    verify,
    write,
    wrongLength,
    wrongVersion,
} from "./share.ts"

export type { SecretsErrorCode, SecretsErrorDetails } from "./errors.ts"
export { SecretsError } from "./errors.ts"

// Working memory that is wiped before a function returns or throws
// (specification section 6.1).
type Memory = Uint8Array | Int32Array

function keep<T extends Memory>(used: Memory[], memory: T): T {
    add(used, memory)
    return memory
}

function wipeAll(used: readonly Memory[]): void {
    for (let i = 0; i !== used.length; i++) wipe(used[i] as Memory)
}

const TOO_LONG = "the secret is too long: with its padding it must fit in 65,536 bytes"

function refuse(message: string): never {
    throw new SecretsError("ERR_ARGUMENT", message)
}

function isWhole(value: unknown, min: number, max: number): value is number {
    return Number.isInteger(value) && (value as number) >= min && (value as number) <= max
}

function objectOf(options: unknown): object {
    if (typeof options !== "object" || options === null) refuse("options must be an object")
    return options
}

// An option is read once, and only as the object's own property, so that
// nothing planted on Object.prototype can set one (section 6.1).
function option(options: object, name: string): unknown {
    return Object.hasOwn(options, name) ? (options as Record<string, unknown>)[name] : undefined
}

function flag(options: object, name: string, otherwise: boolean): boolean {
    const value = option(options, name)
    if (value === undefined) return otherwise
    if (typeof value !== "boolean") refuse(`${name} must be true or false`)
    return value
}

// The `labels` option of the functions that write one share. No options at
// all is the default, the labelled form.
function labelsOf(options: unknown): boolean {
    if (options === undefined) return true
    return flag(objectOf(options), "labels", true)
}

/**
 * Splits a secret into shares, of which any `threshold` give it back and
 * fewer show nothing of it. Specification section 3.
 *
 * @param secret 1 to 65,520 bytes. It is not changed.
 * @param options `shares` is how many to make, from `threshold` to 255.
 *   `threshold` is how many are needed, from 2 to 255. `padTo` hides the
 *   secret's length up to the next multiple of it: 1 to 1024, by default
 *   16. `showThreshold` writes the threshold on each share, by default
 *   `false`. `labels` chooses the text form: `true`, the default, for the
 *   labelled form, `false` for bare hex.
 * @returns The shares, in the order of their ids, 1 to `shares`.
 * @throws SecretsError `ERR_ARGUMENT` for a wrong argument, before any
 *   random byte is drawn. `ERR_NO_RANDOM` if the platform has no
 *   `crypto.getRandomValues()`, or the first 11 bytes it gave were all zero.
 */
export function split(
    secret: Uint8Array,
    options: {
        shares: number
        threshold: number
        padTo?: number | undefined
        showThreshold?: boolean | undefined
        labels?: boolean | undefined
    },
): string[] {
    if (!isBytes(secret)) refuse("the secret must be a Uint8Array")
    // The secret is copied here, before any option is read. Reading an
    // option can run code of the caller's, and that code could take the
    // array's buffer away or make it smaller: the shares would then be of
    // another secret than the one that was given, with no error (section
    // 6.1). Its size is checked first, so that nothing longer than a secret
    // can be is copied.
    const size = byteLength(secret)
    if (size === 0) refuse("the secret must have at least one byte")
    if (size > MAX_PAYLOAD - SECRET_AT - 1) refuse(TOO_LONG)
    const copy = new Uint8Array(size)
    copyBytes(copy, 0, secret, size)
    const used: Memory[] = [copy]
    try {
        const given = objectOf(options)
        const count = option(given, "shares")
        const threshold = option(given, "threshold")
        const padOption = option(given, "padTo")
        const showThreshold = flag(given, "showThreshold", false)
        const labels = flag(given, "labels", true)
        if (!isWhole(threshold, 2, 255)) refuse("threshold must be a whole number from 2 to 255")
        if (!isWhole(count, threshold, 255)) refuse("shares must be a whole number from the threshold to 255")
        const padTo = padOption === undefined ? 16 : padOption
        if (!isWhole(padTo, 1, 1024)) refuse("padTo must be a whole number from 1 to 1024")
        // The tag, the key, the threshold, the secret and the byte 0x80,
        // filled up with zeros to a multiple of padTo (section 2.3).
        const length = padTo * Math.ceil((SECRET_AT + size + 1) / padTo)
        if (length > MAX_PAYLOAD) refuse(TOO_LONG)

        // The set id and the key. A source that fills nothing gives zeros,
        // and every share would then be the payload itself (section 3, step
        // 2).
        const seed = keep(used, randomBytes(SET_ID + KEY))
        let bits = 0
        for (let i = 0; i !== seed.length; i++) bits |= seed[i] as number
        if (bits === 0) throw new SecretsError("ERR_NO_RANDOM", "crypto.getRandomValues() returned only zeros")

        const shown = showThreshold ? threshold : 0
        const header = new Uint8Array(HEADER)
        copyBytes(header, SET_ID_AT, seed, SET_ID)
        const payload = keep(used, new Uint8Array(length))
        copyBytes(payload, TAG, seed.subarray(SET_ID), KEY)
        payload[THRESHOLD_AT] = threshold
        copyBytes(payload, SECRET_AT, copy, size)
        payload[SECRET_AT + size] = 0x80
        copyBytes(payload, 0, keep(used, tagOf(shown, header, payload)), TAG)

        // The random bytes come as a_1 to a_(t-1) for payload byte 0, then
        // for byte 1, and so on. Row m is given a_(m+1) of every byte.
        const degree = threshold - 1
        const stream = keep(used, randomBytes(length * degree))
        const coefficients: Row[] = []
        for (let m = 0; m !== degree; m++) {
            const row = keep(used, zeroRow(length))
            const bytes = rowBytes(row, length)
            for (let j = 0; j !== length; j++) bytes[j] = stream[j * degree + m] as number
            add(coefficients, row)
        }
        const constant = keep(used, toRow(payload))

        // Each share is the polynomials' values at its id, by Horner's
        // method from the highest coefficient down.
        const shares: string[] = []
        for (let id = 1; id <= count; id++) {
            const value = new Int32Array(coefficients[degree - 1] as Row)
            for (let m = degree - 2; m >= 0; m--) mulAdd(value, id, coefficients[m] as Row)
            mulAdd(value, id, constant)
            add(shares, write(build(shown, id, header, rowBytes(value, length)), labels))
        }
        return shares
    } finally {
        wipeAll(used)
    }
}

function mismatch(): never {
    throw new SecretsError("ERR_SHARE_MISMATCH", "the shares are not from the same split")
}

// Steps 0 to 3 of section 4: the bytes of the different shares of the list,
// in the order of their ids.
function load(shares: unknown): Uint8Array[] {
    const notAList = "shares must be an array of 1 to 255 shares"
    if (!Array.isArray(shares)) refuse(notAList)
    // The length is read once. The entries are then copied, each read once
    // and only as the list's own, before any is examined: a hole is not a
    // string, whatever a prototype holds at that index. The copy, like every
    // list made here, gets its entries by add(), so that it is read back
    // from itself and not from a prototype either.
    const count: unknown = shares.length
    if (!isWhole(count, 1, 255)) refuse(notAList)
    const entries: unknown[] = []
    for (let i = 0; i !== count; i++) add(entries, Object.hasOwn(shares, i) ? shares[i] : undefined)
    const decoded: Uint8Array[] = []
    for (let i = 0; i !== count; i++) add(decoded, decode(entries[i], { index: i }))

    // Where each id was first seen in the list, plus one. Zero is "not yet".
    const seenAt = new Int16Array(256)
    const first = decoded[0] as Uint8Array
    const size = first.length
    let different = 0
    for (let i = 0; i !== count; i++) {
        const bytes = decoded[i] as Uint8Array
        if (bytes.length !== size || bytes[1] !== first[1]) mismatch()
        if (differ(bytes.subarray(SET_ID_AT), first.subarray(SET_ID_AT), SET_ID) !== 0) mismatch()
        const id = bytes[2] as number
        const seen = seenAt[id] as number
        if (seen === 0) {
            seenAt[id] = i + 1
            different++
        } else if (differ(bytes, decoded[seen - 1] as Uint8Array, size) !== 0) {
            mismatch()
        }
    }

    const shown = first[1] as number
    if (different < shown) {
        throw new SecretsError(
            "ERR_TOO_FEW_SHARES",
            `the shares say that ${shown} are needed, and the number of different shares given is ${different}`,
            { needed: shown, given: different },
        )
    }
    if (different === 1) {
        throw new SecretsError("ERR_TOO_FEW_SHARES", "one share is not enough", { given: 1 })
    }
    const sorted: Uint8Array[] = []
    for (let id = 1; id !== 256; id++) {
        const seen = seenAt[id] as number
        if (seen !== 0) add(sorted, decoded[seen - 1] as Uint8Array)
    }
    return sorted
}

// The polynomials through the shares, one for each payload byte, in Newton
// form (section 4.3): row m holds the coefficient d_m of every byte.
type Curve = {
    /** The bytes of the share with the lowest id: its header is the set's. */
    readonly first: Uint8Array
    /** The ids of the shares, lowest first. */
    readonly ids: Uint8Array
    readonly rows: readonly Row[]
    /** The length of the payload. */
    readonly length: number
}

// The inverse of every element of the field but zero, worked out once when
// the module loads. It is only ever read at the difference of two share
// ids, which are public: no secret value is used as an index (section 2.5).
const INVERSE = new Uint8Array(256)
for (let a = 1; a !== 256; a++) INVERSE[a] = invert(a, GF256)

// Step 4 of section 4, by divided differences. The work depends only on the
// number of shares and their length: every divisor is built from ids, which
// are public, and the rows are only ever shifted, masked and XORed.
function newton(shares: readonly Uint8Array[], used: Memory[]): Curve {
    const k = shares.length
    const first = shares[0] as Uint8Array
    const length = first.length - HEADER - CHECK
    const ids = new Uint8Array(k)
    const rows: Row[] = []
    for (let i = 0; i !== k; i++) {
        const bytes = shares[i] as Uint8Array
        ids[i] = bytes[2] as number
        add(rows, keep(used, toRow(bytes.subarray(HEADER, HEADER + length))))
    }
    for (let m = 1; m !== k; m++) {
        // Downwards: each step needs the row below it as it was.
        for (let i = k - 1; i >= m; i--) {
            const divisor = (ids[i] as number) ^ (ids[i - m] as number)
            diffMul(rows[i] as Row, rows[i] as Row, rows[i - 1] as Row, INVERSE[divisor] as number)
        }
    }
    return { first, ids, rows, length }
}

// The value at x of every polynomial of the curve, by Horner's method.
function valueAt(curve: Curve, x: number, used: Memory[]): Uint8Array {
    const { ids, rows } = curve
    const k = rows.length
    const value = keep(used, new Int32Array(rows[k - 1] as Row))
    for (let i = k - 2; i >= 0; i--) mulAdd(value, x ^ (ids[i] as number), rows[i] as Row)
    return rowBytes(value, curve.length)
}

// Steps 5 to 8 of section 4, as one decision. Everything is computed, and
// nothing is decided until the end: the work is the same whatever the
// payload holds and whichever check fails (section 4.3). `x >> 31` is all
// ones for a negative x, and zero otherwise.
//
// Returns where the secret ends in the payload.
function accept(curve: Curve, payload: Uint8Array, used: Memory[]): number {
    const { first, rows, length } = curve
    const k = rows.length
    const shown = first[1] as number
    const threshold = payload[THRESHOLD_AT] as number

    // Step 5: the tag, all 7 bytes of it.
    let fault = differ(keep(used, tagOf(shown, first, payload)), payload, TAG)
    // Step 6: the threshold is at least 2, at most k, and the one shown.
    fault |= (threshold - 2) >> 31
    fault |= (k - threshold) >> 31
    fault |= shown === 0 ? 0 : shown ^ threshold
    // Step 7: no polynomial has a term of degree `threshold` or more. Every
    // row is looked at, and the threshold only makes the mask.
    for (let m = 1; m !== k; m++) fault |= anyBit(rows[m] as Row) & ((threshold - 1 - m) >> 31)
    // Step 8: the last byte that is not zero is 0x80, after at least one
    // byte of secret. Every byte from the secret's first on is read.
    let end = 0
    let marker = 0
    for (let i = SECRET_AT; i !== length; i++) {
        const byte = payload[i] as number
        // All ones when the byte is not zero: it is then the last so far.
        const notZero = (0 - byte) >> 31
        end = (end & ~notZero) | (i & notZero)
        marker = (marker & ~notZero) | (byte & notZero)
    }
    fault |= (end - SECRET_AT - 1) >> 31
    fault |= marker ^ 0x80

    if (fault !== 0) {
        throw new SecretsError(
            "ERR_COMBINE_FAILED",
            "the shares do not make a valid secret: there are too few of them, one was altered, or they do not belong together",
        )
    }
    return end
}

/**
 * Gives back the secret from its shares. Specification section 4.
 *
 * @param shares 1 to 255 shares, in either text form and in any order. A
 *   share may be given more than once.
 * @returns The secret, in an array of its own.
 * @throws SecretsError `ERR_ARGUMENT` if `shares` is not an array of 1 to
 *   255 entries. For an entry that is not a share of format 3, one of
 *   `ERR_SHARE_FORMAT`, `ERR_LEGACY_SHARE`, `ERR_SHARE_VERSION`,
 *   `ERR_SHARE_INCOMPLETE` and `ERR_SHARE_CHECKSUM`, with its position as
 *   `index`. `ERR_SHARE_MISMATCH` for shares of different splits.
 *   `ERR_TOO_FEW_SHARES` for fewer shares than they say are needed, or for
 *   one share. `ERR_COMBINE_FAILED` for shares that do not make a valid
 *   secret.
 */
export function combine(shares: readonly string[]): Uint8Array {
    const used: Memory[] = []
    try {
        const curve = newton(load(shares), used)
        const payload = valueAt(curve, 0, used)
        const end = accept(curve, payload, used)
        return payload.slice(SECRET_AT, end)
    } finally {
        wipeAll(used)
    }
}

/**
 * Makes another share of a set, or makes one of its shares again, from
 * enough of its shares. Specification section 4.2.
 *
 * @param id The id of the share to make: 1 to 255.
 * @param shares As for {@link combine}. Give every share at hand: a share
 *   made from fewer cannot be checked against the ones left out.
 * @param options `labels` chooses the text form: `true`, the default, for
 *   the labelled form, `false` for bare hex.
 * @throws SecretsError `ERR_ARGUMENT` for a wrong id or option, before the
 *   shares are looked at. Otherwise as {@link combine}.
 */
export function newShare(id: number, shares: readonly string[], options?: { labels?: boolean | undefined }): string {
    if (!isWhole(id, 1, 255)) refuse("id must be a whole number from 1 to 255")
    const labels = labelsOf(options)
    const used: Memory[] = []
    try {
        const curve = newton(load(shares), used)
        const payload = valueAt(curve, 0, used)
        // Before the decision, so that a call does the same work whether
        // the shares are accepted or not.
        const data = valueAt(curve, id, used)
        accept(curve, payload, used)
        return write(build(curve.first[1] as number, id, curve.first, data), labels)
    } finally {
        wipeAll(used)
    }
}

/**
 * What one share says about itself, after checking its form and its check.
 * Nothing here is verified against other shares: `threshold`, present only
 * when the share shows one, is what this share claims.
 *
 * @throws SecretsError As for an entry of the list given to
 *   {@link combine}, without `index`.
 */
export function inspect(share: string): {
    format: "v3"
    id: number
    setId: string
    threshold?: number
    dataBytes: number
} {
    const bytes = decode(share, undefined)
    const id = bytes[2] as number
    const threshold = bytes[1] as number
    const setId = toHex(bytes, SET_ID_AT, HEADER)
    const dataBytes = bytes.length - HEADER - CHECK
    // Two literals, and no property added afterwards: an assignment would
    // run a setter planted on Object.prototype.
    return threshold === 0 ? { format: "v3", id, setId, dataBytes } : { format: "v3", id, setId, threshold, dataBytes }
}

/**
 * One share, checked, in its canonical text: lower case, no ignored
 * characters, in the form asked for.
 *
 * @param options `labels`: `true`, the default, for the labelled form,
 *   `false` for bare hex.
 * @throws SecretsError `ERR_ARGUMENT` for a wrong option. Otherwise as
 *   {@link inspect}.
 */
export function normalizeShare(share: string, options?: { labels?: boolean | undefined }): string {
    const labels = labelsOf(options)
    return write(decode(share, undefined), labels)
}

/**
 * The bytes of one share (specification section 2.1), checked.
 *
 * @throws SecretsError As {@link inspect}.
 */
export function shareToBytes(share: string): Uint8Array {
    return decode(share, undefined)
}

/**
 * The text of one share, from its bytes, checked.
 *
 * @param options `labels`: `true`, the default, for the labelled form,
 *   `false` for bare hex.
 * @throws SecretsError `ERR_ARGUMENT` if `bytes` is not a `Uint8Array`, or
 *   for a wrong option. `ERR_SHARE_FORMAT` for fewer than 28 or more than
 *   65,547 bytes, `ERR_SHARE_VERSION`, `ERR_SHARE_CHECKSUM`, and
 *   `ERR_SHARE_FORMAT` for a shown threshold of 1 or an id of 0.
 */
export function bytesToShare(bytes: Uint8Array, options?: { labels?: boolean | undefined }): string {
    if (!isBytes(bytes)) refuse("bytes must be a Uint8Array")
    const labels = labelsOf(options)
    // The size is checked before anything is copied.
    const length = byteLength(bytes)
    if (length < MIN_SHARE || length > MAX_SHARE) wrongLength(undefined)
    const copy = new Uint8Array(length)
    copyBytes(copy, 0, bytes, length)
    if (copy[0] !== VERSION) wrongVersion(undefined)
    verify(copy, undefined)
    return write(copy, labels)
}

/**
 * The bytes that hex text stands for. The text must be hex digits and
 * nothing else, an even number of them: whitespace is not ignored.
 *
 * @throws SecretsError `ERR_ARGUMENT` otherwise.
 */
export function hexToBytes(hex: string): Uint8Array {
    if (typeof hex !== "string") refuse("hex must be a string")
    const digits = hex.length
    if (digits % 2 !== 0) refuse("hex must have an even number of digits")
    const bytes = new Uint8Array(digits / 2)
    if (fromHex(bytes, 0, hex, 0, digits / 2) < 0) refuse("hex must have no character that is not a hex digit")
    return bytes
}

/**
 * Bytes as hex text, in lower case.
 *
 * @throws SecretsError `ERR_ARGUMENT` if `bytes` is not a `Uint8Array`.
 */
export function bytesToHex(bytes: Uint8Array): string {
    if (!isBytes(bytes)) refuse("bytes must be a Uint8Array")
    return toHex(bytes, 0, byteLength(bytes))
}
