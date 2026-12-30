// The timing test of section 9 of docs/specification.md: combine() must
// take the same time whatever the threshold of the shares is, and whether
// it accepts them or not (section 4.3). Run it before each release, on
// each engine, on a machine that is doing nothing else:
//
//   npm run timing
//   deno run scripts/timing.ts
//   bun run scripts/timing.ts
//
// It is not part of `npm run check` or of CI: shared machines are too
// noisy for it. It uses nothing that only Node has, and takes about a
// minute.
//
// Each case is a list of the same number of shares of the same length. The
// cases are timed in turn, a batch of calls each, round after round, so
// that whatever else the machine does falls on all of them alike. The
// figure for a case is the time that a tenth of its batches are faster
// than. The middle value is not used: on JavaScriptCore (Bun) the batches
// fall into two groups about a fifth apart, whatever the list, and the
// middle value of a case lands in one or the other by chance.
//
// The whole measurement is made five times, each time with lists made anew
// from a new secret, and a case's result is the middle one of its five
// differences. One list can be a few percent slower than another of the
// very same kind for as long as the program runs, for reasons of the
// engine's own (seen on Bun, between two lists of the same threshold). A
// difference that comes from the library shows in every trial, and one
// that comes from a single list does not. The lowest and the highest of
// the five are printed after the middle one.
//
// Every list is made the same way, by split() or from bytes. That matters:
// V8 reads a string that is a slice of another about 4% slower than the
// same text in a string of its own, so a list of copies made by slicing
// would differ from its original for a reason that is not in the library.
//
// Accepted lists are compared with one another, and refused lists with one
// another. The run fails when a case differs from the first of its kind by
// more than the limit. A refused call is not compared with an accepted
// one: it throws an error, which costs the engine a microsecond or two
// more than returning, and the error itself already says which of the two
// happened. That difference is printed, next to the cost of throwing and
// catching such an error with nothing else, so that it can be seen to be
// that and no more.
import { fromHex, toHex } from "../src/hex.ts"
import { combine, SecretsError, split } from "../src/index.ts"
import { build, CHECK, HEADER } from "../src/share.ts"

/** More than this, in percent, and the same-work rule is taken as broken. */
const LIMIT = 3
/** How often the whole measurement is made, each time with lists made anew. */
const TRIALS = 5
/** Rounds of a trial that count, and rounds before them that do not. */
const ROUNDS = 60
const WARM_UP = 10

type Case = { readonly name: string; readonly shares: string[]; readonly accepted: boolean }

function bytesOf(share: string): Uint8Array {
    const bytes = new Uint8Array(share.length / 2)
    fromHex(bytes, 0, share, 0, bytes.length)
    return bytes
}

/** The list with one bit of the first share's data changed, and its check made again. */
function altered(shares: readonly string[], at: number): string[] {
    const bytes = bytesOf(shares[0] as string)
    const data = bytes.slice(HEADER, bytes.length - CHECK)
    data[at] = (data[at] as number) ^ 0x10
    const share = build(bytes[1] as number, bytes[2] as number, bytes, data)
    return [toHex(share, 0, share.length), ...shares.slice(1)]
}

function casesOf(bytes: number, given: number): Case[] {
    const secret = new Uint8Array(bytes)
    crypto.getRandomValues(secret)
    const made = (threshold: number, shares = given): string[] =>
        split(secret, { shares, threshold, labels: false }).slice(0, given)
    const highest = made(given)
    return [
        { name: `threshold ${given}, accepted`, shares: highest, accepted: true },
        { name: "threshold 2, accepted", shares: made(2), accepted: true },
        { name: `threshold ${given >> 1}, accepted`, shares: made(given >> 1), accepted: true },
        { name: `threshold ${given + 1}: one share too few`, shares: made(given + 1, given + 1), accepted: false },
        { name: "threshold 255: far too few", shares: made(255, 255), accepted: false },
        { name: "first byte of a share changed", shares: altered(highest, 0), accepted: false },
        { name: "last byte of a share changed", shares: altered(highest, bytes + 15), accepted: false },
        { name: "threshold 2, one share changed", shares: altered(made(2), 20), accepted: false },
    ]
}

function attempt(shares: string[]): boolean {
    try {
        combine(shares)
        return true
    } catch {
        return false
    }
}

/** The middle value. */
function middle(values: number[]): number {
    values.sort((a, b) => a - b)
    return values[values.length >> 1] as number
}

/** The value that a tenth of the values are below. */
function lowTenth(values: number[]): number {
    values.sort((a, b) => a - b)
    return values[Math.floor(values.length / 10)] as number
}

/** What throwing and catching the library's error costs alone, in milliseconds. */
function costOfThrowing(): number {
    const batches: number[] = []
    let codes = 0
    for (let batch = 0; batch < 41; batch++) {
        const start = performance.now()
        for (let call = 0; call < 20_000; call++) {
            try {
                throw new SecretsError("ERR_COMBINE_FAILED", "the shares do not make a valid secret")
            } catch (error) {
                codes += (error as SecretsError).code.length
            }
        }
        batches.push((performance.now() - start) / 20_000)
    }
    if (codes === 0) throw new Error("nothing was thrown")
    return lowTenth(batches)
}

const micro = (ms: number): string => `${(ms * 1000).toFixed(2)} microseconds`
const signed = (percent: number): string => `${percent >= 0 ? "+" : ""}${percent.toFixed(2)}%`

/** The fastest-tenth figure of each case, in milliseconds a call, from one set of lists. */
function measure(cases: readonly Case[], calls: number): number[] {
    const times = cases.map((): number[] => [])
    // Rounds before the first that counts let the engine compile the code.
    for (let round = -WARM_UP; round < ROUNDS; round++) {
        for (let turn = 0; turn < cases.length; turn++) {
            // A different case goes first in each round.
            const which = (turn + round + WARM_UP) % cases.length
            const shares = (cases[which] as Case).shares
            const start = performance.now()
            for (let call = 0; call < calls; call++) attempt(shares)
            const ms = performance.now() - start
            if (round >= 0) (times[which] as number[]).push(ms / calls)
        }
    }
    return times.map(lowTenth)
}

let failed = false
// [bytes of secret, shares given, calls in a batch]
for (const [bytes, given, calls] of [
    [32, 5, 400],
    [32, 20, 60],
    [1024, 20, 12],
] as const) {
    // For each case, its difference from the first of its kind in each
    // trial, in percent; and for each trial what a refusal costs more.
    let names: string[] = []
    let kinds: boolean[] = []
    const differences: number[][] = []
    const perCall = { true: [] as number[], false: [] as number[] }
    for (let trial = 0; trial < TRIALS; trial++) {
        const cases = casesOf(bytes, given)
        for (const { name, shares, accepted } of cases) {
            if (attempt(shares) !== accepted) throw new Error(`${name}: not the outcome the test expects`)
        }
        names = cases.map((one) => one.name)
        kinds = cases.map((one) => one.accepted)
        const figures = measure(cases, calls)
        const first = { true: figures[kinds.indexOf(true)] as number, false: figures[kinds.indexOf(false)] as number }
        perCall.true.push(first.true)
        perCall.false.push(first.false)
        figures.forEach((ms, i) => {
            const base = first[`${kinds[i] as boolean}`]
            differences[i] ??= []
            differences[i].push(((ms - base) / base) * 100)
        })
    }
    console.log(`\n${given} shares of a ${bytes}-byte secret`)
    const typical = { true: middle(perCall.true), false: middle(perCall.false) }
    for (const accepted of [true, false]) {
        console.log(`  ${accepted ? "accepted" : "refused"}: ${micro(typical[`${accepted}`])} a call`)
        names.forEach((name, i) => {
            if (kinds[i] !== accepted) return
            const all = (differences[i] as number[]).slice().sort((x, y) => x - y)
            const percent = middle(all)
            const over = Math.abs(percent) > LIMIT
            if (over) failed = true
            const range = `${signed(all[0] as number)} to ${signed(all[all.length - 1] as number)}`
            console.log(
                `    ${signed(percent).padStart(7)}  (${range})  ${name}${over ? `  <-- more than ${LIMIT}%` : ""}`,
            )
        })
    }
    console.log(`  a refused call takes ${micro(typical.false - typical.true)} more than an accepted one`)
}
console.log(`\nthrowing and catching the error, with nothing else, takes ${micro(costOfThrowing())}`)
console.log(
    failed
        ? `FAILED: a case differs from the first of its kind by more than ${LIMIT}%`
        : `No case differs from the first of its kind by more than ${LIMIT}%`,
)
if (failed) throw new Error("the timing test failed")
