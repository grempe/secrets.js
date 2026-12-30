// Shares to test with: sets from the conformance vectors, whose every byte
// the specification fixes, and a few made from them.

import { build, CHECK, HEADER } from "../src/share.ts"
import { bytesFromHex } from "./conformance/random.ts"
import { FILES } from "./conformance/vectors.ts"
import recorded from "./fixtures/legacy-vectors.json" with { type: "json" }

export type SplitVector = {
    readonly name: string
    readonly secret: string
    readonly threshold: number
    readonly shares: number
    readonly padTo: number
    readonly showThreshold: boolean
    readonly random: string
    readonly setId: string
    readonly key: string
    readonly payload: string
    /** The shares in bare hex. */
    readonly result: readonly string[]
    /** The same shares in the labelled form. */
    readonly labelled: readonly string[]
}

const SPLIT = FILES[0].vectors.split as readonly SplitVector[]

function named(start: string): SplitVector {
    const found = SPLIT.filter((vector) => vector.name.startsWith(start))
    if (found.length !== 1) throw new Error(`${found.length} split vectors start with "${start}"`)
    return found[0] as SplitVector
}

/** 2 of 3, a 16-byte secret, threshold hidden: the worked example of section 5. */
export const TWO_OF_THREE: SplitVector = named("2-of-3, 16-byte secret")
/** 3 of 5, threshold shown. */
export const THREE_OF_FIVE: SplitVector = named("3-of-5, text secret")
/** 4 of 6, threshold hidden. */
export const FOUR_OF_SIX: SplitVector = named("4-of-6, 16-byte secret")
/** 2 of 2, one byte, padTo 1: the shortest share there can be. */
export const SHORTEST: SplitVector = named("2-of-2, one byte, padTo 1")
/** 10 of 12, threshold shown. */
export const TEN_OF_TWELVE: SplitVector = named("10-of-12")

/** A share made by version 2.1.0, from the recorded cases of that version. */
export const LEGACY_SHARE: string = (recorded.share[0] as { shares: string[] }).shares[0] as string

export const hex = (bytes: Uint8Array): string =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")

export { bytesFromHex }

/**
 * The bytes of a share with other header values or other data than the one
 * given, and a correct check: what someone who alters a share and
 * recomputes its check ends up with.
 */
export function altered(
    share: string,
    change: { shown?: number; id?: number; setId?: string; data?: (data: Uint8Array) => Uint8Array },
): Uint8Array {
    const bytes = bytesFromHex(share)
    const header = bytes.slice(0, HEADER)
    if (change.setId !== undefined) header.set(bytesFromHex(change.setId), 3)
    const data = bytes.slice(HEADER, bytes.length - CHECK)
    return build(
        change.shown ?? (bytes[1] as number),
        change.id ?? (bytes[2] as number),
        header,
        change.data === undefined ? data : change.data(data),
    )
}

/** The 43 characters that are ignored in the text of a share (section 2.2). */
export const IGNORED: readonly number[] = [
    // White_Space
    0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x20, 0x85, 0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006,
    0x2007, 0x2008, 0x2009, 0x200a, 0x2028, 0x2029, 0x202f, 0x205f, 0x3000,
    // Bidi_Control
    0x061c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069,
    // Join_Control
    0x200c, 0x200d,
    // Four more
    0x00ad, 0x200b, 0x2060, 0xfeff,
]

const [one] = TWO_OF_THREE.result as [string]
const labelled = TWO_OF_THREE.labelled
const NOT_A_SHARE = "the text is not a share"

// What can be wrong with one share, and the error for it: section 4, step 1.
export const BAD_SHARES: readonly (readonly [name: string, share: unknown, code: string, message: string])[] = [
    ["a number", 801, "ERR_SHARE_FORMAT", "a share must be a string"],
    ["null", null, "ERR_SHARE_FORMAT", "a share must be a string"],
    ["undefined", undefined, "ERR_SHARE_FORMAT", "a share must be a string"],
    ["a list of one share", [one], "ERR_SHARE_FORMAT", "a share must be a string"],
    ["a String object", new String(one), "ERR_SHARE_FORMAT", "a share must be a string"],
    ["the bytes of a share", bytesFromHex(one), "ERR_SHARE_FORMAT", "a share must be a string"],
    ["empty text", "", "ERR_SHARE_FORMAT", NOT_A_SHARE],
    ["only spaces", "   ", "ERR_SHARE_FORMAT", NOT_A_SHARE],
    [
        "text over the limit",
        one + " ".repeat(262_189 - one.length),
        "ERR_SHARE_FORMAT",
        "the text is longer than any share can be",
    ],
    ["a hex digit too few", one.slice(0, -1), "ERR_SHARE_FORMAT", NOT_A_SHARE],
    ["a character that is not a hex digit", `${one.slice(0, 40)}g${one.slice(41)}`, "ERR_SHARE_FORMAT", NOT_A_SHARE],
    ["a 0x prefix", `0x${one}`, "ERR_SHARE_FORMAT", NOT_A_SHARE],
    ["54 hex digits", one.slice(0, 54), "ERR_SHARE_FORMAT", NOT_A_SHARE],
    ["a label that is not one", "version3", "ERR_SHARE_FORMAT", NOT_A_SHARE],
    ["a label with nothing in it", "v3_end", "ERR_SHARE_FORMAT", NOT_A_SHARE],
    [
        "a share of 1.x or 2.x",
        LEGACY_SHARE,
        "ERR_LEGACY_SHARE",
        "this looks like a share made by version 1.x or 2.x: use the secrets.js-grempe/legacy entry point for it",
    ],
    [
        "version 4 in bare hex",
        `04${one.slice(2)}`,
        "ERR_SHARE_VERSION",
        "the share is of a version this library does not know",
    ],
    [
        "version 4 in a label",
        `v4${(labelled[0] as string).slice(2)}`,
        "ERR_SHARE_VERSION",
        "the share is of a version this library does not know",
    ],
    [
        "a labelled share without its end",
        (labelled[0] as string).slice(0, -4),
        "ERR_SHARE_INCOMPLETE",
        "the share does not end with _end: it was cut off, or something follows it",
    ],
    [
        "a changed digit",
        `${one.slice(0, 30)}${one.charAt(30) === "0" ? "1" : "0"}${one.slice(31)}`,
        "ERR_SHARE_CHECKSUM",
        "the check of the share does not match: the share was damaged or mistyped",
    ],
    [
        "a shown threshold of 1, with a correct check",
        hex(altered(one, { shown: 1 })),
        "ERR_SHARE_FORMAT",
        "a share cannot show a threshold of 1 or have the id 0",
    ],
    [
        "the id 0, with a correct check",
        hex(altered(one, { id: 0 })),
        "ERR_SHARE_FORMAT",
        "a share cannot show a threshold of 1 or have the id 0",
    ],
]
