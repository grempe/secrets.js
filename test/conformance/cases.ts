// Runs the conformance vectors of specification section 5 against the main
// entry point: every case of every list in test/fixtures/vectors.json and
// vectors-large.json.
//
// Shared by the Vitest suite (test/conformance.test.ts) and by the plain
// script for runtimes that have no test framework
// (test/conformance/plain.ts), so it uses nothing but the language. Each
// function throws on the first case that is not as the vector says, and
// returns how many cases it ran.

import { combine, inspect, newShare, SecretsError, split } from "../../src/index.ts"
import { bytesFromHex, withRandomBytes, withRandomSource } from "./random.ts"
import { FILES, LISTS, type ListName, type NamedFile, summarize } from "./vectors.ts"

/** What a case that must be refused says about the error. */
type Refusal = {
    readonly error: string
    readonly index?: number
    readonly needed?: number
    readonly given?: number
}

type SplitCase = {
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
    readonly result: readonly string[]
    readonly labelled: readonly string[]
}

// What a vector gives as an option is passed on as it is, whatever its
// type: wrong types are what these cases are about.
type SplitInvalidCase = Refusal & {
    readonly name: string
    readonly secret: string
    readonly random?: string
    readonly threshold?: unknown
    readonly shares?: unknown
    readonly padTo?: unknown
    readonly showThreshold?: unknown
    readonly labels?: unknown
}

type CombineCase = { readonly name: string; readonly shares: readonly string[]; readonly secret: string }

type NewShareCase = Partial<Refusal> & {
    readonly name: string
    readonly id: unknown
    readonly shares: unknown
    readonly options?: unknown
    readonly result?: string
    readonly labelled?: string
}

type InvalidCase = Refusal & { readonly name: string; readonly shares: unknown }

// Hex text of bytes. Like bytesFromHex(), it is not the library's own
// conversion: a fault there must not hide itself.
const DIGITS = "0123456789abcdef"
function hexOf(bytes: Uint8Array): string {
    const parts: string[] = []
    for (let at = 0; at < bytes.length; at += 4096) {
        let part = ""
        for (const byte of bytes.subarray(at, at + 4096)) part += DIGITS.charAt(byte >> 4) + DIGITS.charAt(byte & 15)
        parts.push(part)
    }
    return parts.join("")
}

function fail(where: string, what: string): never {
    throw new Error(`${where}: ${what}`)
}

function same(where: string, what: string, actual: unknown, expected: unknown): void {
    if (actual !== expected) fail(where, `${what} is not as the vector says`)
}

function sameList(where: string, what: string, actual: readonly string[], expected: readonly string[]): void {
    same(where, `the number of ${what}`, actual.length, expected.length)
    for (let i = 0; i < expected.length; i++) same(where, `${what} ${i}`, actual[i], expected[i])
}

const DETAILS = ["index", "needed", "given"] as const

/**
 * Checks that `fn` throws a SecretsError with the vector's code, with
 * exactly the `index`, `needed` and `given` the vector gives, and with no
 * other of the three.
 */
export function refused(where: string, expected: Refusal, fn: () => unknown): void {
    let thrown: unknown
    try {
        fn()
    } catch (error) {
        thrown = error
    }
    if (thrown === undefined) fail(where, `nothing was thrown, and ${expected.error} was expected`)
    if (!(thrown instanceof SecretsError)) fail(where, `what was thrown is not a SecretsError: ${String(thrown)}`)
    if (thrown.code !== expected.error) fail(where, `${thrown.code} was thrown, and ${expected.error} was expected`)
    for (const key of DETAILS) {
        const has = Object.hasOwn(thrown, key)
        if (has !== Object.hasOwn(expected, key)) {
            fail(where, has ? `the error has ${key}, and should not` : `the error has no ${key}`)
        }
        if (has && thrown[key] !== expected[key]) fail(where, `the error's ${key} is ${thrown[key]}`)
    }
}

/** The own properties of `from` with these names, as an object. */
function pick(from: object, names: readonly string[]): Record<string, unknown> {
    const picked: Record<string, unknown> = {}
    for (const name of names) {
        if (Object.hasOwn(from, name)) picked[name] = (from as Record<string, unknown>)[name]
    }
    return picked
}

const SPLIT_OPTIONS = ["shares", "threshold", "padTo", "showThreshold", "labels"]

type SplitOptions = Parameters<typeof split>[1]

// split[]: the random stream gives exactly these shares, in both text
// forms, and all of it is drawn (withRandomBytes() checks that).
function runSplit(where: string, vector: SplitCase): void {
    const secret = bytesFromHex(vector.secret)
    const random = bytesFromHex(vector.random)
    const { shares, threshold, padTo, showThreshold } = vector
    const bare = withRandomBytes(random, () =>
        split(secret, { shares, threshold, padTo, showThreshold, labels: false }),
    )
    sameList(where, "bare shares", bare, vector.result)
    const labelled = withRandomBytes(random, () => split(secret, { shares, threshold, padTo, showThreshold }))
    sameList(where, "labelled shares", labelled, vector.labelled)
    same(where, "the secret after the call", hexOf(secret), vector.secret)
    // What the vector records of the way there: the stream starts with the
    // set id and the key, and has threshold − 1 bytes for each payload byte.
    same(where, "the set id", inspect(bare[0] as string).setId, vector.setId)
    same(where, "the start of the random stream", vector.random.slice(0, 22), vector.setId + vector.key)
    same(where, "the length of the payload", inspect(bare[0] as string).dataBytes, vector.payload.length / 2)
    same(where, "the length of the random stream", random.length, 11 + (vector.payload.length / 2) * (threshold - 1))
    same(where, "what the shares combine to", hexOf(combine(labelled.slice(0, threshold))), vector.secret)
}

// splitInvalid[]: refused with ERR_ARGUMENT before any random byte is
// drawn, or with ERR_NO_RANDOM after exactly the first 11.
function runSplitInvalid(where: string, vector: SplitInvalidCase): void {
    const secret = bytesFromHex(vector.secret)
    const options = pick(vector, SPLIT_OPTIONS) as unknown as SplitOptions
    const stream = vector.random === undefined ? undefined : bytesFromHex(vector.random)
    let drawn = 0
    refused(where, vector, () =>
        withRandomSource(
            (target) => {
                if (stream === undefined) {
                    drawn += target.length
                    return
                }
                if (drawn + target.length > stream.length)
                    fail(where, "more random bytes were asked for than the vector has")
                target.set(stream.subarray(drawn, drawn + target.length))
                drawn += target.length
            },
            () => split(secret, options),
        ),
    )
    same(where, "the number of random bytes drawn", drawn, stream === undefined ? 0 : 11)
}

function runCombine(where: string, vector: CombineCase): void {
    same(where, "the secret", hexOf(combine(vector.shares)), vector.secret)
}

// newShare[]: a result in both text forms, or an error. `options`, where a
// vector has it, is the third argument as it is.
function runNewShare(where: string, vector: NewShareCase): void {
    const id = vector.id as number
    const shares = vector.shares as string[]
    if (vector.error !== undefined) {
        const expected = vector as Refusal
        const options = vector.options as { labels?: boolean }
        if (Object.hasOwn(vector, "options")) refused(where, expected, () => newShare(id, shares, options))
        else refused(where, expected, () => newShare(id, shares))
        return
    }
    same(where, "the bare share", newShare(id, shares, { labels: false }), vector.result)
    same(where, "the labelled share", newShare(id, shares), vector.labelled)
    same(where, "the labelled share, asked for", newShare(id, shares, { labels: true }), vector.labelled)
}

function runInvalid(where: string, vector: InvalidCase): void {
    refused(where, vector, () => combine(vector.shares as string[]))
}

const RUNNERS: { readonly [list in ListName]: (where: string, vector: never) => void } = {
    split: runSplit,
    splitInvalid: runSplitInvalid,
    combine: runCombine,
    newShare: runNewShare,
    invalid: runInvalid,
}

/**
 * Runs every case of one list of one file. Returns how many there were.
 */
export function runList(file: NamedFile, list: ListName): number {
    const cases = file.vectors[list] as readonly { readonly name: string }[]
    const run = RUNNERS[list] as (where: string, vector: unknown) => void
    for (const vector of cases) run(`${file.name}, ${list}, "${vector.name}"`, vector)
    return cases.length
}

/**
 * Runs every case of both files, after checking that they are the files
 * the specification describes. Returns how many cases ran, and a line for
 * each file.
 */
export function runVectors(files: readonly NamedFile[] = FILES): { total: number; lines: string[] } {
    summarize(files)
    const lines: string[] = []
    let total = 0
    for (const file of files) {
        const counts: string[] = []
        for (const list of LISTS) {
            const ran = runList(file, list)
            counts.push(`${list} ${ran}`)
            total += ran
        }
        lines.push(`${file.name}: ${counts.join(", ")}`)
    }
    return { total, lines }
}
