// The conformance vectors of specification section 5, and what M1 checks of
// them: that both files load on the platform and hold the cases the
// specification counts. Running the cases is milestone M3.
//
// This module is shared by the Vitest suite (test/conformance.test.ts) and
// by the plain script for runtimes that have no test framework
// (test/conformance/plain.ts), so it imports nothing but the two files.

import small from "../fixtures/vectors.json" with { type: "json" }
import large from "../fixtures/vectors-large.json" with { type: "json" }

/** The lists of cases in a vector file. */
export const LISTS = ["split", "splitInvalid", "combine", "newShare", "invalid"] as const
export type ListName = (typeof LISTS)[number]

/** The shape both files share, as far as this module reads it. */
export type VectorFile = { readonly format: string; readonly specification: string } & {
    readonly [list in ListName]: readonly unknown[]
}

export type NamedFile = { readonly name: string; readonly vectors: VectorFile }

export const FILES: readonly [small: NamedFile, large: NamedFile] = [
    { name: "vectors.json", vectors: small },
    { name: "vectors-large.json", vectors: large },
]

export const FORMAT = "secrets.js-grempe share format, version 3"
export const SPECIFICATION = "draft 4, approved 2026-12-29, amended 2026-12-30"

/** The table in specification section 5: cases in each file, by list. */
export const EXPECTED: { readonly [list in ListName]: readonly [small: number, large: number] } = {
    split: [17, 1],
    splitInvalid: [20, 2],
    combine: [35, 4],
    newShare: [30, 0],
    invalid: [253, 10],
}
export const EXPECTED_TOTAL = 372

export type Summary = { readonly total: number; readonly lines: readonly string[] }

/**
 * Counts the cases, and throws if a file is not the one the specification
 * describes.
 */
export function summarize(files: readonly NamedFile[] = FILES): Summary {
    const lines: string[] = []
    let total = 0
    for (const [position, { name, vectors }] of files.entries()) {
        if (vectors.format !== FORMAT || vectors.specification !== SPECIFICATION) {
            throw new Error(`${name}: not the vectors of "${FORMAT}", ${SPECIFICATION}`)
        }
        const counts: string[] = []
        for (const list of LISTS) {
            const cases: unknown = vectors[list]
            const expected = EXPECTED[list][position]
            const found = Array.isArray(cases) ? cases.length : "no list"
            if (found !== expected) {
                throw new Error(`${name}: ${list} should have ${expected} cases and has ${found}`)
            }
            counts.push(`${list} ${found}`)
            total += found
        }
        lines.push(`${name}: ${counts.join(", ")}`)
    }
    if (total !== EXPECTED_TOTAL) {
        throw new Error(`${total} cases in all, and the specification has ${EXPECTED_TOTAL}`)
    }
    return { total, lines }
}
