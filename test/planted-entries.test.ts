import { describe, expect, it } from "vitest"
import * as main from "../src/index.ts"
import * as legacy from "../src/legacy.ts"
import { withRandomBytes, withRandomSource } from "./conformance/random.ts"
import { ENTRY_PLACES, ENTRY_PLANTS, type Touched, withEntries } from "./planted.ts"
import { bytesFromHex, FOUR_OF_SIX, LEGACY_SHARE, THREE_OF_FIVE, TWO_OF_THREE } from "./samples.ts"

// Specification sections 6.1 and 7: the library's own lists are its own.
//
// An assignment to an index that an array does not have yet asks the
// array's prototypes first, and push() assigns. So a getter and a setter
// planted at index 0 of Array.prototype, or of Object.prototype, are given
// whatever is pushed to any list in the program, and can answer for it when
// the list is read. The library therefore never assigns to a list of its
// own: each entry is defined (src/lists.ts).
//
// Here every function of both entry points runs with something planted at
// the indices 0 to 4 of each of the two prototypes. Each call must give
// what it gives with nothing planted, and the planted functions must never
// run. That the working memory is still wiped is in test/node/work.test.ts.
//
// Nothing but the library runs while something is planted: every argument
// is made before, and every result is looked at after.

const COUNT = 5

type Call = readonly [name: string, call: () => unknown]

// A source of random bytes that gives the same bytes each time it is
// started, for the legacy share(), which draws a number of bytes that
// depends on the field.
function withSameRandom<T>(fn: () => T): T {
    let state = 7
    return withRandomSource((target) => {
        for (let i = 0; i !== target.length; i++) {
            state = (state * 73 + 41) & 255
            target[i] = state
        }
    }, fn)
}

const three = THREE_OF_FIVE
const [one, two] = TWO_OF_THREE.result as [string, string, string]
const label1 = TWO_OF_THREE.labelled[0] as string
const secret23 = bytesFromHex(TWO_OF_THREE.secret)
const random23 = bytesFromHex(TWO_OF_THREE.random)
const secret35 = bytesFromHex(three.secret)
const random35 = bytesFromHex(three.random)
const options35 = { shares: 5, threshold: 3, padTo: three.padTo, showThreshold: three.showThreshold }
const five = three.labelled.slice()
const tooFew = FOUR_OF_SIX.result.slice(0, 3)
// biome-ignore lint/suspicious/noSparseArray: the hole is the point
const holed = [one, , two] as string[]
const bytes1 = bytesFromHex(one)
const optionsBare = { labels: false }

const oldShares = withSameRandom(() => legacy.share("000102030405060708090a0b0c0d0e0f", 6, 3))
const oldShares10 = withSameRandom(() => legacy.share("abc", 6, 5, { bits: 10 }))
const options10 = { bits: 10 }
// biome-ignore lint/suspicious/noSparseArray: the hole is the point
const oldHoled = [oldShares[0], , oldShares[2], oldShares[3], oldShares[4]] as string[]

const MAIN: readonly Call[] = [
    ["split, 2 of 3", () => withRandomBytes(random23, () => main.split(secret23, { shares: 3, threshold: 2 }))],
    ["split, 3 of 5", () => withRandomBytes(random35, () => main.split(secret35, options35))],
    ["split, refused", () => main.split(secret23, { shares: 1, threshold: 2 })],
    ["combine, 2 shares", () => main.combine([one, two])],
    ["combine, 5 shares", () => main.combine(five)],
    ["combine, too few shares", () => main.combine(tooFew)],
    ["combine, a list with a hole", () => main.combine(holed)],
    ["newShare, from 2 shares", () => main.newShare(3, [one, two], optionsBare)],
    ["newShare, from 5 shares", () => main.newShare(200, five)],
    ["newShare, too few shares", () => main.newShare(9, tooFew)],
    ["inspect", () => main.inspect(label1)],
    ["inspect, refused", () => main.inspect("not a share")],
    ["normalizeShare", () => main.normalizeShare(label1, optionsBare)],
    ["shareToBytes", () => main.shareToBytes(label1)],
    ["bytesToShare", () => main.bytesToShare(bytes1)],
    ["hexToBytes", () => main.hexToBytes("00ff10a55a")],
    ["bytesToHex", () => main.bytesToHex(bytes1)],
]

const LEGACY: readonly Call[] = [
    ["share, 3 of 6", () => withSameRandom(() => legacy.share("000102030405060708090a0b0c0d0e0f", 6, 3))],
    ["share, 5 of 6 with bits 10", () => withSameRandom(() => legacy.share("abc", 6, 5, options10))],
    ["share, refused", () => legacy.share("xyz", 3, 2)],
    ["combine, 6 shares", () => legacy.combine(oldShares)],
    ["combine, 6 shares with bits 10", () => legacy.combine(oldShares10)],
    ["combine, refused", () => legacy.combine(["not a share"])],
    ["combine, a list with a hole", () => legacy.combine(oldHoled)],
    ["newShare, a list with a hole", () => legacy.newShare(9, oldHoled)],
    ["newShare, from 6 shares", () => legacy.newShare(9, oldShares)],
    ["newShare, from 6 shares with bits 10", () => legacy.newShare("3ff", oldShares10)],
    ["extractShareComponents", () => legacy.extractShareComponents(LEGACY_SHARE)],
    ["str2hex", () => legacy.str2hex("a secret", 2)],
    ["hex2str", () => legacy.hex2str("0061002000730065", 2)],
]

type Outcome = { returned: unknown } | { threw: unknown }

function outcomeOf(call: () => unknown): Outcome {
    try {
        return { returned: call() }
    } catch (error) {
        return { threw: error }
    }
}

/** What a call gave, in a form that can be compared: made with nothing planted. */
function told(outcome: Outcome): unknown {
    if ("returned" in outcome) {
        const value = outcome.returned
        if (!Array.isArray(value)) return { returned: value }
        // An entry that is not the array's own shows as missing.
        return { returned: Array.from({ length: value.length }, (_, i) => (Object.hasOwn(value, i) ? value[i] : "?")) }
    }
    const error = outcome.threw as main.SecretsError
    return {
        threw: error instanceof main.SecretsError,
        name: error.name,
        code: error.code,
        message: error.message,
        index: error.index,
        needed: error.needed,
        given: error.given,
    }
}

describe.each([
    ["the main entry point", MAIN],
    ["the legacy entry point", LEGACY],
])("%s", (_entry, calls) => {
    it("gives a result, or a SecretsError where the call is one that is refused", () => {
        const outcomes = calls.map(([, call]) => told(outcomeOf(call)))
        const refused = calls.map(([name]) => /refused|too few|a hole/.test(name))
        expect(outcomes.map((outcome) => (outcome as { threw?: boolean }).threw === true)).toEqual(refused)
        expect(outcomes.map((outcome) => "returned" in (outcome as object))).toEqual(refused.map((is) => !is))
    })

    describe.each(ENTRY_PLACES)("with the indices 0 to 4 of %s planted", (_place, target) => {
        it.each(ENTRY_PLANTS)("does what it does without, and runs nothing that was planted: %s", (_plant, plant) => {
            // Each call is made without the plant first, in this same test.
            // That gives what to compare with. It also matters to the
            // mutation tests: their instrumented code counts each visit in
            // an object of the test's, under the number of a mutant, and
            // the first count of a number would itself go to what is
            // planted at that number on Object.prototype.
            const expected = calls.map(([, call]) => told(outcomeOf(call)))
            const touched: Touched = { given: 0, asked: 0 }
            const outcomes = calls.map(([, call]) =>
                withEntries(
                    target,
                    COUNT,
                    () => plant(touched),
                    () => outcomeOf(call),
                ),
            )
            expect(outcomes.map(told)).toEqual(expected)
            expect(touched).toEqual({ given: 0, asked: 0 })
        })
    })
})

describe("the planted entries of this test", () => {
    it("do reach a list that is built with push(), so the test would notice", () => {
        const kept: Touched = { given: 0, asked: 0 }
        const [, keeps] = ENTRY_PLANTS[0] as (typeof ENTRY_PLANTS)[number]
        const pushed = withEntries(
            Array.prototype,
            COUNT,
            () => keeps(kept),
            () => {
                const list: string[] = []
                list.push("a")
                return [list.length, Object.hasOwn(list, 0), list[0]]
            },
        )
        // The value went to the setter, and came back through the getter.
        expect(pushed).toEqual([1, false, "a"])
        expect(kept).toEqual({ given: 1, asked: 1 })

        const dropped: Touched = { given: 0, asked: 0 }
        const [, drops] = ENTRY_PLANTS[1] as (typeof ENTRY_PLANTS)[number]
        const lost = withEntries(
            Object.prototype,
            COUNT,
            () => drops(dropped),
            () => {
                const list: string[] = []
                list.push("a")
                return list[0]
            },
        )
        expect(lost).toBeUndefined()
        expect(dropped).toEqual({ given: 1, asked: 1 })

        const [, fixed] = ENTRY_PLANTS[2] as (typeof ENTRY_PLANTS)[number]
        expect(() =>
            withEntries(
                Array.prototype,
                COUNT,
                () => fixed(dropped),
                () => {
                    const list: string[] = []
                    list.push("a")
                },
            ),
        ).toThrow(TypeError)
    })
})
