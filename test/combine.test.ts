import { describe, expect, it } from "vitest"
import {
    bytesToShare,
    combine,
    inspect,
    newShare,
    normalizeShare,
    SecretsError,
    shareToBytes,
    split,
} from "../src/index.ts"
import { thrownBy } from "./planted.ts"
import {
    altered,
    BAD_SHARES,
    bytesFromHex,
    FOUR_OF_SIX,
    hex,
    LEGACY_SHARE,
    SHORTEST,
    TEN_OF_TWELVE,
    THREE_OF_FIVE,
    TWO_OF_THREE,
} from "./samples.ts"

const [one, two, three] = TWO_OF_THREE.result as [string, string, string]
const labelled = TWO_OF_THREE.labelled
const shown = THREE_OF_FIVE.result
const six = FOUR_OF_SIX.result

/** The error `fn` throws, as its message and its own properties. */
function refusal(fn: () => unknown): { message: string; properties: object } {
    const thrown = thrownBy(fn)
    expect(thrown).toBeInstanceOf(SecretsError)
    return { message: (thrown as SecretsError).message, properties: { ...(thrown as SecretsError) } }
}

const NOT_A_LIST = "shares must be an array of 1 to 255 shares"
const FAILED =
    "the shares do not make a valid secret: there are too few of them, one was altered, or they do not belong together"

describe("combine", () => {
    it("gives back the secret of the worked example from any two of its three shares", () => {
        for (const pair of [
            [one, two],
            [two, one],
            [one, three],
            [three, two],
            [labelled[0], two],
            [labelled[2], labelled[1]],
            [one, two, three],
        ]) {
            expect(hex(combine(pair as string[]))).toBe(TWO_OF_THREE.secret)
        }
    })

    it("returns the secret in a Uint8Array of its own", () => {
        const first = combine([one, two])
        const second = combine([one, two])
        expect(first).toBeInstanceOf(Uint8Array)
        expect(first.length).toBe(16)
        expect(first.buffer.byteLength).toBe(16)
        expect(first).not.toBe(second)
        first.fill(0)
        expect(hex(second)).toBe(TWO_OF_THREE.secret)
    })

    it("takes more shares than the threshold, and a share given more than once", () => {
        expect(hex(combine([...six]))).toBe(FOUR_OF_SIX.secret)
        expect(hex(combine([six[5], six[1], six[3], six[0]] as string[]))).toBe(FOUR_OF_SIX.secret)
        expect(hex(combine([one, one, two, one.toUpperCase(), labelled[0] as string]))).toBe(TWO_OF_THREE.secret)
        expect(hex(combine([...shown, ...shown]))).toBe(THREE_OF_FIVE.secret)
    })

    it("takes a list of 255 entries, and not one of 256", () => {
        const many = Array.from({ length: 255 }, (_, i) => (i % 2 === 0 ? one : two))
        expect(hex(combine(many))).toBe(TWO_OF_THREE.secret)
        expect(refusal(() => combine([...many, one]))).toEqual({
            message: NOT_A_LIST,
            properties: { code: "ERR_ARGUMENT" },
        })
    })

    it.each([
        ["one share as text", one],
        ["nothing", undefined],
        ["null", null],
        ["a number", 2],
        ["an object with a length", { 0: one, 1: two, length: 2 }],
        ["a Set", new Set([one, two])],
        ["a Uint8Array", new Uint8Array(2)],
        ["an empty list", []],
    ])("refuses %s in place of the list", (_, list) => {
        const expected = { message: NOT_A_LIST, properties: { code: "ERR_ARGUMENT" } }
        expect(refusal(() => combine(list as string[]))).toEqual(expected)
        expect(refusal(() => newShare(4, list as string[]))).toEqual(expected)
    })

    it.each([0, 256, 2.5, -1, "2", Number.NaN, Number.POSITIVE_INFINITY, undefined, null])(
        "refuses a list whose length is %s",
        (length) => {
            const list = new Proxy([one, two], {
                get: (target, key, receiver) =>
                    key === "length" ? length : (Reflect.get(target, key, receiver) as unknown),
            })
            expect(refusal(() => combine(list))).toEqual({ message: NOT_A_LIST, properties: { code: "ERR_ARGUMENT" } })
        },
    )

    describe("reports a bad share with its position in the list:", () => {
        it.each(BAD_SHARES)("%s", (_, share, code, message) => {
            for (const [list, index] of [
                [[share, two], 0],
                [[one, share], 1],
                [[one, two, three, share, 7], 3],
            ] as const) {
                const expected = { message, properties: { code, index } }
                expect(refusal(() => combine(list as unknown as string[]))).toEqual(expected)
                expect(refusal(() => newShare(9, list as unknown as string[]))).toEqual(expected)
            }
        })
    })

    it("reports the first bad share, whatever is wrong with the later ones", () => {
        expect(refusal(() => combine([one, "", LEGACY_SHARE])).properties).toEqual({
            code: "ERR_SHARE_FORMAT",
            index: 1,
        })
        expect(refusal(() => combine([LEGACY_SHARE, ""])).properties).toEqual({ code: "ERR_LEGACY_SHARE", index: 0 })
    })

    it("counts a missing entry as not a string, whatever a prototype has at that position", () => {
        // biome-ignore lint/suspicious/noSparseArray: the hole is the point
        const holed = [one, , two] as string[]
        expect(refusal(() => combine(holed)).properties).toEqual({ code: "ERR_SHARE_FORMAT", index: 1 })
    })

    describe("refuses shares that are not of one split:", () => {
        const expected = {
            message: "the shares are not from the same split",
            properties: { code: "ERR_SHARE_MISMATCH" },
        }
        const other = hex(altered(two, { setId: "57108746" }))

        it.each([
            ["another set id", [one, other]],
            ["another set id, in its first byte only", [one, hex(altered(two, { setId: "d7108747" }))]],
            ["another set id, in each of its bytes", [one, hex(altered(two, { setId: "a8ef78b8" }))]],
            ["a share that shows a threshold among ones that do not", [one, hex(altered(two, { shown: 2 }))]],
            ["another shown threshold", [shown[0], shown[1], hex(altered(shown[2] as string, { shown: 4 }))]],
            ["another length", [one, two, SHORTEST.result[0]]],
            ["another length, and nothing else", [one, hex(altered(two, { data: (data) => data.slice(0, 31) }))]],
            ["a later one that differs from the first only", [one, two, other]],
            [
                "the same id with other data",
                [one, two, hex(altered(one, { data: (data) => data.map((byte, i) => (i === 31 ? byte ^ 1 : byte)) }))],
            ],
            [
                "the same id with other data, and no other share",
                [one, hex(altered(one, { data: (data) => data.map((byte, i) => (i === 0 ? byte ^ 0x80 : byte)) }))],
            ],
        ])("%s", (_, list) => {
            expect(refusal(() => combine(list as string[]))).toEqual(expected)
            expect(refusal(() => combine((list as string[]).slice().reverse()))).toEqual(expected)
            expect(refusal(() => newShare(9, list as string[]))).toEqual(expected)
        })

        it("after every share is decoded, and before they are counted", () => {
            expect(refusal(() => combine([one, other, ""])).properties).toEqual({ code: "ERR_SHARE_FORMAT", index: 2 })
            expect(
                refusal(() => combine([shown[0], hex(altered(shown[1] as string, { shown: 4 }))] as string[])),
            ).toEqual(expected)
        })
    })

    describe("refuses too few shares", () => {
        it("of a set that shows its threshold, with the number needed and the number given", () => {
            expect(refusal(() => combine([shown[0], shown[4]] as string[]))).toEqual({
                message: "the shares say that 3 are needed, and the number of different shares given is 2",
                properties: { code: "ERR_TOO_FEW_SHARES", needed: 3, given: 2 },
            })
            expect(refusal(() => combine([shown[2]] as string[]))).toEqual({
                message: "the shares say that 3 are needed, and the number of different shares given is 1",
                properties: { code: "ERR_TOO_FEW_SHARES", needed: 3, given: 1 },
            })
            // Repeats are not counted.
            expect(refusal(() => combine([shown[0], shown[0], shown[4], shown[0]] as string[])).properties).toEqual({
                code: "ERR_TOO_FEW_SHARES",
                needed: 3,
                given: 2,
            })
            const ten = TEN_OF_TWELVE.labelled
            expect(refusal(() => newShare(200, ten.slice(0, 9))).properties).toEqual({
                code: "ERR_TOO_FEW_SHARES",
                needed: 10,
                given: 9,
            })
            expect(hex(combine(ten.slice(0, 10)))).toBe(TEN_OF_TWELVE.secret)
        })

        it("of a set that hides it, when there is one, with no number needed", () => {
            const expected = {
                message: "one share is not enough",
                properties: { code: "ERR_TOO_FEW_SHARES", given: 1 },
            }
            expect(refusal(() => combine([one]))).toEqual(expected)
            expect(refusal(() => combine([one, labelled[0] as string, one]))).toEqual(expected)
            expect(refusal(() => newShare(2, [one]))).toEqual(expected)
        })

        it("of a set that hides it, when there are two or more, without saying why", () => {
            const expected = { message: FAILED, properties: { code: "ERR_COMBINE_FAILED" } }
            expect(refusal(() => combine(six.slice(0, 3)))).toEqual(expected)
            expect(refusal(() => combine(six.slice(0, 2)))).toEqual(expected)
            expect(refusal(() => newShare(7, six.slice(3)))).toEqual(expected)
            expect(hex(combine(six.slice(2)))).toBe(FOUR_OF_SIX.secret)
        })
    })

    describe("refuses shares that were altered, with one error for every cause:", () => {
        const expected = { message: FAILED, properties: { code: "ERR_COMBINE_FAILED" } }
        const flip = (at: number, bit: number) => (data: Uint8Array) =>
            data.map((byte, i) => (i === at ? byte ^ bit : byte))

        // Every byte of the payload matters: the tag, the key, the threshold,
        // the secret and the padding.
        it("one bit of one share's data, at every position", () => {
            for (let at = 0; at < 32; at++) {
                for (const bit of [0x01, 0x80]) {
                    const changed = hex(altered(two, { data: flip(at, bit) }))
                    expect(
                        refusal(() => combine([one, changed])),
                        `byte ${at}`,
                    ).toEqual(expected)
                    expect(
                        refusal(() => newShare(3, [changed, one])),
                        `byte ${at}`,
                    ).toEqual(expected)
                }
            }
        })

        it("a share that is not on the curve of the others, wherever it is in the list", () => {
            for (let bad = 0; bad < 6; bad++) {
                for (const at of [0, 15, 31]) {
                    const list = six.map((share, i) =>
                        i === bad ? hex(altered(share, { data: flip(at, 0x10) })) : share,
                    )
                    expect(
                        refusal(() => combine(list)),
                        `share ${bad + 1}`,
                    ).toEqual(expected)
                    expect(
                        refusal(() => combine(list.slice().reverse())),
                        `share ${bad + 1}`,
                    ).toEqual(expected)
                    expect(
                        refusal(() => newShare(9, list)),
                        `share ${bad + 1}`,
                    ).toEqual(expected)
                }
            }
        })

        it("a threshold shown that is not the one inside, or an id that is another's", () => {
            const relabelled = (to: number) => shown.map((share) => hex(altered(share, { shown: to })))
            expect(refusal(() => combine(relabelled(2)))).toEqual(expected)
            expect(refusal(() => combine(relabelled(4)))).toEqual(expected)
            expect(refusal(() => combine(relabelled(0)))).toEqual(expected)
            expect(hex(combine(relabelled(3)))).toBe(THREE_OF_FIVE.secret)
            expect(refusal(() => combine([one, hex(altered(two, { id: 3 }))]))).toEqual(expected)
            expect(refusal(() => combine(six.map((share) => hex(altered(share, { setId: "00000000" })))))).toEqual(
                expected,
            )
        })
    })
})

describe("newShare", () => {
    it("makes a share that combines with the others to the same secret", () => {
        const fourth = newShare(4, [one, two])
        expect(inspect(fourth)).toEqual({ format: "v3", id: 4, setId: "57108747", dataBytes: 32 })
        expect(hex(combine([fourth, three]))).toBe(TWO_OF_THREE.secret)
        const last = newShare(255, six.slice(1, 5))
        expect(hex(combine([last, six[0], six[5], six[2]] as string[]))).toBe(FOUR_OF_SIX.secret)
    })

    it("gives the same share from any enough of the others", () => {
        const made = newShare(77, six.slice(0, 4), { labels: false })
        expect(newShare(77, six.slice(2), { labels: false })).toBe(made)
        expect(newShare(77, [...six].reverse(), { labels: false })).toBe(made)
        expect(newShare(77, [six[5], six[0], made, six[3]] as string[], { labels: false })).toBe(made)
    })

    it("makes a share again when its id is one of the set's", () => {
        expect(newShare(3, [one, two], { labels: false })).toBe(three)
        expect(newShare(1, [one, two], { labels: false })).toBe(one)
        expect(newShare(2, [one.toUpperCase(), ` ${labelled[1]}\n`])).toBe(labelled[1])
        for (let id = 1; id <= 6; id++) expect(newShare(id, six.slice(2))).toBe(FOUR_OF_SIX.labelled[id - 1])
    })

    it("keeps the shown threshold and the set id of the shares it is made from", () => {
        const made = newShare(200, shown.slice(0, 3))
        expect(inspect(made)).toEqual({
            format: "v3",
            id: 200,
            setId: THREE_OF_FIVE.setId,
            threshold: 3,
            dataBytes: 48,
        })
        expect(made).toMatch(/^v3_set[0-9a-f]{8}_share200_need3_[0-9a-f]{104}_end$/)
        expect(hex(combine([made, shown[3], shown[4]] as string[]))).toBe(THREE_OF_FIVE.secret)
    })

    it("writes the labelled form unless labels is false", () => {
        const text = newShare(4, [one, two])
        expect(text).toMatch(/^v3_set57108747_share4_[0-9a-f]{72}_end$/)
        expect(newShare(4, [one, two], {})).toBe(text)
        expect(newShare(4, [one, two], undefined)).toBe(text)
        expect(newShare(4, [one, two], { labels: true })).toBe(text)
        expect(newShare(4, [one, two], { labels: undefined } as unknown as { labels?: boolean })).toBe(text)
        expect(newShare(4, [one, two], { labels: false })).toBe(normalizeShare(text, { labels: false }))
        expect(newShare(4, [one, two], { labels: false })).toMatch(/^03000457108747[0-9a-f]{72}$/)
    })

    it("takes the ids 1 and 255 and 4.0", () => {
        expect(inspect(newShare(1, [two, three])).id).toBe(1)
        expect(inspect(newShare(255, [two, three])).id).toBe(255)
        expect(inspect(newShare(4.0, [two, three])).id).toBe(4)
    })

    it.each([0, 256, -1, 1.5, "4", null, undefined, Number.NaN, Number.POSITIVE_INFINITY, 4n, [4]])(
        "refuses the id %s, before the shares are looked at",
        (id) => {
            const expected = {
                message: "id must be a whole number from 1 to 255",
                properties: { code: "ERR_ARGUMENT" },
            }
            expect(refusal(() => newShare(id as number, [one, two]))).toEqual(expected)
            expect(refusal(() => newShare(id as number, ["zz"]))).toEqual(expected)
            expect(refusal(() => newShare(id as number, "not a list" as unknown as string[]))).toEqual(expected)
        },
    )

    it.each([
        ["null", null, "options must be an object"],
        ["a number", 1, "options must be an object"],
        ["text", "labels", "options must be an object"],
        ["true", true, "options must be an object"],
        ["a function", () => ({ labels: false }), "options must be an object"],
        ["labels that is text", { labels: "no" }, "labels must be true or false"],
        ["labels that is 0", { labels: 0 }, "labels must be true or false"],
        ["labels that is null", { labels: null }, "labels must be true or false"],
    ])("refuses options that are %s, before the shares are looked at", (_, options, message) => {
        const expected = { message, properties: { code: "ERR_ARGUMENT" } }
        const wrong = options as { labels?: boolean }
        expect(refusal(() => newShare(4, [one, two], wrong))).toEqual(expected)
        expect(refusal(() => newShare(4, ["zz"], wrong))).toEqual(expected)
        expect(refusal(() => normalizeShare(one, wrong))).toEqual(expected)
        expect(refusal(() => normalizeShare("zz", wrong))).toEqual(expected)
        expect(refusal(() => bytesToShare(shareToBytes(one), wrong))).toEqual(expected)
        expect(refusal(() => bytesToShare(new Uint8Array(3), wrong))).toEqual(expected)
    })

    it("does not make a share from shares that do not verify", () => {
        const changed = hex(altered(two, { data: (data) => data.map((byte, i) => (i === 20 ? byte ^ 4 : byte)) }))
        expect(refusal(() => newShare(1, [one, changed])).properties).toEqual({ code: "ERR_COMBINE_FAILED" })
        expect(refusal(() => newShare(2, [one, changed])).properties).toEqual({ code: "ERR_COMBINE_FAILED" })
    })

    it("makes shares that split() could have made: all of a set's shares lie on one curve", () => {
        const secret = bytesFromHex("746f702073656372657421")
        const made = split(secret, { shares: 4, threshold: 3, showThreshold: true })
        const more = [5, 6, 7].map((id) => newShare(id, made.slice(0, 3)))
        expect(hex(combine([...made, ...more]))).toBe(hex(secret))
        expect(hex(combine(more))).toBe(hex(secret))
    })
})
