/**
 * The encoding of a share in format 3: its bytes, its check, its two text
 * forms, and the tag of a payload (specification section 2). Internal: the
 * package exports nothing from this module.
 *
 * @module
 */
import { copyBytes, differ, wipe } from "./bytes.ts"
import { SecretsError, type SecretsErrorDetails } from "./errors.ts"
import { fromHex, toHex } from "./hex.ts"
import { hmacSha256 } from "./hmac.ts"
import { sha256 } from "./sha256.ts"

/** The version byte, the first byte of every share. */
export const VERSION = 3
/** Bytes before a share's data: version, shown threshold, id, and 4 of set id. */
export const HEADER = 7
/** Where the set id starts in a share's bytes. */
export const SET_ID_AT = 3
/** The bytes of a set id. */
export const SET_ID = 4
/** Bytes of a share's check, after its data. */
export const CHECK = 4
/** Bytes of the tag, at the start of the payload. Bytes of the key, after it. */
export const TAG = 7
export const KEY = 7
/** Where the threshold is in the payload, and where the secret starts. */
export const THRESHOLD_AT = 14
export const SECRET_AT = 15
/** The longest payload. The shortest is a tag, a key, a threshold, one secret byte and 0x80. */
export const MAX_PAYLOAD = 65_536
const MIN_PAYLOAD = 17
/** The shortest and the longest share, in bytes. */
export const MIN_SHARE: number = HEADER + MIN_PAYLOAD + CHECK
export const MAX_SHARE: number = HEADER + MAX_PAYLOAD + CHECK
// The longest text that is read: twice the longest bare share, to leave
// room for ignored characters. Counted in code points.
const MAX_TEXT = 262_188

function ascii(text: string): Uint8Array {
    const bytes = new Uint8Array(text.length)
    for (let i = 0; i !== text.length; i++) bytes[i] = text.charCodeAt(i)
    return bytes
}

// What the check and the tag are computed over starts with these, so that
// neither can be mistaken for the other, or for a hash made elsewhere.
const CHECK_LABEL = ascii("secrets.js/v3/share")
const TAG_LABEL = ascii("secrets.js/v3/secret")

// The 43 characters that are removed from a share's text before anything
// else is looked at (section 2.2): the 25 with the Unicode White_Space
// property, the 12 with Bidi_Control, the 2 with Join_Control, and U+00AD,
// U+200B, U+2060 and U+FEFF.
const IGNORED = /[\t-\r \u0085\u00a0\u00ad\u061c\u1680\u2000-\u200f\u2028-\u202f\u205f\u2060\u2066-\u2069\u3000\ufeff]/g

// None of these has the "i" or the "u" flag: only ASCII letters and digits
// count (section 2.2), and with those flags U+017F would match "s" and
// U+212A would match "k".
//
// A share of 1.x or 2.x starts with its bits setting, 3 to 20, as one
// base-36 digit.
const LEGACY = /^[3-9a-kA-K]/
const LABEL_VERSION = /^[vV](0|[1-9][0-9]{0,2})_/
const LABEL_END = /_[eE][nN][dD]$/
// The data part is matched only as "no underscore". Its digits are checked
// when they are read, by code that does not branch on them.
const LABEL =
    /^[vV]3_[sS][eE][tT]([0-9a-fA-F]{8})_[sS][hH][aA][rR][eE]([1-9][0-9]{0,2})(?:_[nN][eE][eE][dD]([1-9][0-9]{0,2}))?_([^_]*)_[eE][nN][dD]$/

function malformed(message: string, where: SecretsErrorDetails | undefined): never {
    throw new SecretsError("ERR_SHARE_FORMAT", message, where)
}

const NOT_A_SHARE = "the text is not a share"

// How many characters a text has, counted as Unicode code points: a pair of
// surrogates is one, and a surrogate without its partner is one.
function codePoints(text: string): number {
    const length = text.length
    let count = 0
    for (let at = 0; at < length; count++) at += (text.codePointAt(at) as number) > 0xffff ? 2 : 1
    return count
}

/** The 32 bytes that a share's check is the first 4 of (section 2.4). */
function checkOf(bytes: Uint8Array, length: number): Uint8Array {
    const labelled = new Uint8Array(CHECK_LABEL.length + length)
    labelled.set(CHECK_LABEL)
    labelled.set(bytes.subarray(0, length), CHECK_LABEL.length)
    return sha256(labelled)
}

/**
 * The bytes of a share: its header, its data and its check (section 2.1).
 * `setId` is read from position `SET_ID_AT` of `header`, which may be the
 * bytes of another share of the set.
 */
export function build(shown: number, id: number, header: Uint8Array, data: Uint8Array): Uint8Array {
    const end = HEADER + data.length
    const bytes = new Uint8Array(end + CHECK)
    bytes[0] = VERSION
    bytes[1] = shown
    bytes[2] = id
    copyBytes(bytes, SET_ID_AT, header.subarray(SET_ID_AT), SET_ID)
    bytes.set(data, HEADER)
    copyBytes(bytes, end, checkOf(bytes, end), CHECK)
    return bytes
}

/**
 * Checks 7 and 8 of section 4, step 1, on the bytes of a share whose length
 * and version are already known to be right: its check, then the two header
 * values that no share has.
 */
export function verify(bytes: Uint8Array, where: SecretsErrorDetails | undefined): void {
    const end = bytes.length - CHECK
    if (differ(checkOf(bytes, end), bytes.subarray(end), CHECK) !== 0) {
        throw new SecretsError(
            "ERR_SHARE_CHECKSUM",
            "the check of the share does not match: the share was damaged or mistyped",
            where,
        )
    }
    if (bytes[1] === 1 || bytes[2] === 0) malformed("a share cannot show a threshold of 1 or have the id 0", where)
}

/** An error for bytes or text of a version other than 3. */
export function wrongVersion(where: SecretsErrorDetails | undefined): never {
    throw new SecretsError("ERR_SHARE_VERSION", "the share is of a version this library does not know", where)
}

/** An error for bytes that are too few or too many to be a share. */
export function wrongLength(where: SecretsErrorDetails | undefined): never {
    return malformed("a share has from 28 to 65,547 bytes", where)
}

// Check 5 of section 4, step 1: the bare form, two hex digits a byte.
function bare(text: string, where: SecretsErrorDetails | undefined): Uint8Array {
    const digits = text.length
    if (digits % 2 !== 0 || digits < 2 * MIN_SHARE || digits > 2 * MAX_SHARE) malformed(NOT_A_SHARE, where)
    const bytes = new Uint8Array(digits / 2)
    if (fromHex(bytes, 0, text, 0, digits / 2) < 0) malformed(NOT_A_SHARE, where)
    if (bytes[0] !== VERSION) wrongVersion(where)
    return bytes
}

// Check 6 of section 4, step 1: the labelled form.
function labelled(text: string, where: SecretsErrorDetails | undefined): Uint8Array {
    const version = LABEL_VERSION.exec(text)
    if (version === null) malformed(NOT_A_SHARE, where)
    if (version[1] !== "3") wrongVersion(where)
    if (!LABEL_END.test(text)) {
        throw new SecretsError(
            "ERR_SHARE_INCOMPLETE",
            "the share does not end with _end: it was cut off, or something follows it",
            where,
        )
    }
    const parts = LABEL.exec(text)
    if (parts === null) malformed(NOT_A_SHARE, where)
    const setId = parts[1] as string
    const id = Number(parts[2])
    // Zero when the share does not show its threshold.
    const shown = Number(parts[3] ?? 0)
    const rest = parts[4] as string
    const digits = rest.length
    if (id > 255 || shown === 1 || shown > 255) malformed(NOT_A_SHARE, where)
    if (digits % 2 !== 0 || digits < 2 * (MIN_SHARE - HEADER) || digits > 2 * (MAX_SHARE - HEADER)) {
        malformed(NOT_A_SHARE, where)
    }
    const bytes = new Uint8Array(HEADER + digits / 2)
    bytes[0] = VERSION
    bytes[1] = shown
    bytes[2] = id
    fromHex(bytes, SET_ID_AT, setId, 0, SET_ID)
    if (fromHex(bytes, HEADER, rest, 0, digits / 2) < 0) malformed(NOT_A_SHARE, where)
    return bytes
}

/**
 * The bytes of a share, from either text form, after every check that one
 * share allows: section 4, step 1. `where` is put on the error when the
 * share came from a list.
 */
export function decode(share: unknown, where: SecretsErrorDetails | undefined): Uint8Array {
    if (typeof share !== "string") malformed("a share must be a string", where)
    if (codePoints(share) > MAX_TEXT) malformed("the text is longer than any share can be", where)
    const text = share.replace(IGNORED, "")
    if (LEGACY.test(text)) {
        throw new SecretsError(
            "ERR_LEGACY_SHARE",
            "this looks like a share made by version 1.x or 2.x: use the secrets.js-grempe/legacy entry point for it",
            where,
        )
    }
    // "v" or "V" first: the labelled form. 0x20 is the bit that makes an
    // ASCII letter lower case, and no other character becomes "v" with it.
    const bytes = (text.charCodeAt(0) | 0x20) === 0x76 ? labelled(text, where) : bare(text, where)
    verify(bytes, where)
    return bytes
}

/**
 * The text of a share, from its bytes: the labelled form or the bare one,
 * in lower case and with no ignored characters (section 2.2).
 */
export function write(bytes: Uint8Array, labels: boolean): string {
    const length = bytes.length
    if (!labels) return toHex(bytes, 0, length)
    const need = bytes[1] === 0 ? "" : `_need${bytes[1]}`
    return `v3_set${toHex(bytes, SET_ID_AT, HEADER)}_share${bytes[2]}${need}_${toHex(bytes, HEADER, length)}_end`
}

/**
 * The 32 bytes that a payload's tag is the first 7 of (section 2.3): the
 * HMAC-SHA-256, under the key in the payload, of a label, the version, the
 * shown threshold, the set id, and the payload from its threshold byte on.
 *
 * `header` is the bytes of a share of the set, or any array with the set id
 * at position `SET_ID_AT`. The result is the caller's to wipe.
 */
export function tagOf(shown: number, header: Uint8Array, payload: Uint8Array): Uint8Array {
    const label = TAG_LABEL.length
    const message = new Uint8Array(label + 2 + SET_ID + payload.length - THRESHOLD_AT)
    message.set(TAG_LABEL)
    message[label] = VERSION
    message[label + 1] = shown
    copyBytes(message, label + 2, header.subarray(SET_ID_AT), SET_ID)
    message.set(payload.subarray(THRESHOLD_AT), label + 2 + SET_ID)
    const mac = hmacSha256(payload.subarray(TAG, TAG + KEY), message)
    wipe(message)
    return mac
}
