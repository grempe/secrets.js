// The legacy entry point against what version 2.1.0 does, as recorded in
// test/fixtures/legacy-vectors.json.
//
// The published 2.1.0 only loads under Node, so the differential tests
// (test/node/legacy-differential.test.ts) run there. This file is how the
// other engines are held to the same behaviour: each case in the fixture is
// an input and what 2.1.0 gave for it, and a test under Node checks that
// 2.1.0 and 1.2.0 still give exactly that (test/node/legacy-vectors.test.ts).
//
// Shared by the Vitest suite (test/legacy.test.ts) and by the plain script
// for runtimes that have no test framework (test/conformance/plain.ts), so
// it uses nothing but the language. Each check throws on the first
// difference and returns how many cases it ran.

import { SecretsError } from "../../src/errors.ts"
import { combine, extractShareComponents, hex2str, newShare, share, str2hex } from "../../src/legacy.ts"
import recorded from "../fixtures/legacy-vectors.json" with { type: "json" }
import { bytesFromHex, withRandomBytes } from "./random.ts"

export type ShareOptions = { bits?: number; padLength?: number }

export type FunctionName = "share" | "combine" | "newShare" | "extractShareComponents" | "str2hex" | "hex2str"

export type LegacyVectors = {
    readonly format: string
    readonly source: string
    /** `share()` with the random bytes it draws, in hex, and the shares 2.1.0 made from them. */
    readonly share: readonly {
        readonly name: string
        readonly secret: string
        readonly numShares: number
        readonly threshold: number
        readonly options?: ShareOptions
        readonly random: string
        readonly shares: readonly string[]
    }[]
    /** `combine()`. The result is what 2.1.0 gives, which is not always the secret. */
    readonly combine: readonly { readonly name: string; readonly shares: readonly string[]; readonly result: string }[]
    readonly newShare: readonly {
        readonly name: string
        readonly id: number | string
        readonly shares: readonly string[]
        readonly share: string
    }[]
    readonly extractShareComponents: readonly {
        readonly name: string
        readonly share: string
        readonly components: { readonly bits: number; readonly id: number; readonly data: string }
    }[]
    readonly str2hex: readonly {
        readonly name: string
        readonly str: string
        readonly bytesPerChar?: number
        readonly hex: string
    }[]
    readonly hex2str: readonly {
        readonly name: string
        readonly hex: string
        readonly bytesPerChar?: number
        readonly str: string
    }[]
    /** Calls that 2.1.0 refuses. `code` is the code of the SecretsError the legacy entry gives. */
    readonly refused: readonly {
        readonly name: string
        readonly function: FunctionName
        readonly arguments: readonly unknown[]
        readonly code: string
        /** The position of the bad share, where the error has one. */
        readonly index?: number
    }[]
}

export const FORMAT = "secrets.js-grempe shares of versions 1.x and 2.x"
export const SOURCE = "secrets.js-grempe 2.1.0"

export const VECTORS: LegacyVectors = recorded as LegacyVectors

function fail(list: string, name: string, message: string): never {
    throw new Error(`legacy ${list}, "${name}": ${message}`)
}

function same(list: string, name: string, found: unknown, expected: unknown): void {
    const [f, e] = [JSON.stringify(found), JSON.stringify(expected)]
    if (f !== e) fail(list, name, `expected ${e} and found ${f}`)
}

/**
 * The 16 bytes that share() draws first, to test its random source. It uses
 * them for nothing else, so any 16 that are not all zero do. 2.x makes this
 * test in init(), so the bytes recorded for a call of its share() are the
 * coefficient bytes alone.
 */
export const PROBE: Uint8Array = Uint8Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1)

/**
 * Runs `fn`, one call of share(), with a random source that passes its test
 * and then hands out exactly `bytes` for the coefficients: the bytes that
 * 2.x would draw for the same call.
 */
export function withCoefficientBytes<T>(bytes: Uint8Array, fn: () => T, probe: Uint8Array = PROBE): T {
    const all = new Uint8Array(probe.length + bytes.length)
    all.set(probe)
    all.set(bytes, probe.length)
    return withRandomBytes(all, fn)
}

export function checkShare(vectors: LegacyVectors = VECTORS): number {
    for (const { name, secret, numShares, threshold, options, random, shares } of vectors.share) {
        const made = withCoefficientBytes(bytesFromHex(random), () => share(secret, numShares, threshold, options))
        same("share", name, made, shares)
    }
    return vectors.share.length
}

export function checkCombine(vectors: LegacyVectors = VECTORS): number {
    for (const { name, shares, result } of vectors.combine) same("combine", name, combine(shares), result)
    return vectors.combine.length
}

export function checkNewShare(vectors: LegacyVectors = VECTORS): number {
    for (const { name, id, shares, share: made } of vectors.newShare) {
        same("newShare", name, newShare(id, shares), made)
    }
    return vectors.newShare.length
}

export function checkExtract(vectors: LegacyVectors = VECTORS): number {
    for (const { name, share: text, components } of vectors.extractShareComponents) {
        same("extractShareComponents", name, extractShareComponents(text), components)
    }
    return vectors.extractShareComponents.length
}

export function checkText(vectors: LegacyVectors = VECTORS): number {
    for (const { name, str, bytesPerChar, hex } of vectors.str2hex) {
        same("str2hex", name, str2hex(str, bytesPerChar), hex)
    }
    for (const { name, hex, bytesPerChar, str } of vectors.hex2str) {
        same("hex2str", name, hex2str(hex, bytesPerChar), str)
    }
    return vectors.str2hex.length + vectors.hex2str.length
}

const FUNCTIONS: { readonly [name: string]: unknown } = {
    share,
    combine,
    newShare,
    extractShareComponents,
    str2hex,
    hex2str,
}

/** Calls a function of the legacy entry with arguments of any kind. */
export function call(name: FunctionName, args: readonly unknown[]): unknown {
    return (FUNCTIONS[name] as (...given: unknown[]) => unknown)(...args)
}

export function checkRefused(vectors: LegacyVectors = VECTORS): number {
    for (const { name, function: called, arguments: args, code, index } of vectors.refused) {
        let thrown: unknown
        try {
            const returned = call(called, args)
            fail("refused", name, `returned ${JSON.stringify(returned)}`)
        } catch (error) {
            thrown = error
        }
        if (!(thrown instanceof SecretsError)) fail("refused", name, `threw ${String(thrown)}, not a SecretsError`)
        same("refused", name, { code: thrown.code, index: thrown.index }, { code, index })
        if (thrown.message === "") fail("refused", name, "the error has no message")
    }
    return vectors.refused.length
}

export type LegacySummary = { readonly total: number; readonly lines: readonly string[] }

/** Runs every case in the fixture. */
export function checkLegacy(vectors: LegacyVectors = VECTORS): LegacySummary {
    if (vectors.format !== FORMAT || vectors.source !== SOURCE) {
        throw new Error(`legacy-vectors.json: not the vectors of "${FORMAT}", from ${SOURCE}`)
    }
    const counts: readonly (readonly [string, number])[] = [
        ["share() with chosen random bytes", checkShare(vectors)],
        ["combine()", checkCombine(vectors)],
        ["newShare()", checkNewShare(vectors)],
        ["extractShareComponents()", checkExtract(vectors)],
        ["str2hex() and hex2str()", checkText(vectors)],
        ["calls that are refused", checkRefused(vectors)],
    ]
    let total = 0
    for (const [, count] of counts) total += count
    return { total, lines: counts.map(([what, count]) => `${count} ${what}`) }
}
