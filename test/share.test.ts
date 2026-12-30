import { describe, expect, it } from "vitest"
import {
    bytesToHex,
    bytesToShare,
    combine,
    hexToBytes,
    inspect,
    normalizeShare,
    SecretsError,
    shareToBytes,
} from "../src/index.ts"
import { build } from "../src/share.ts"
import { thrownBy } from "./planted.ts"
import {
    altered,
    BAD_SHARES,
    bytesFromHex,
    hex,
    IGNORED,
    SHORTEST,
    TEN_OF_TWELVE,
    THREE_OF_FIVE,
    TWO_OF_THREE,
} from "./samples.ts"

const [one, two] = TWO_OF_THREE.result as [string, string]
const [label1] = TWO_OF_THREE.labelled as [string]
const shown = THREE_OF_FIVE.result[0] as string
const shownLabel = THREE_OF_FIVE.labelled[0] as string

// For the tests that go through many thousands of texts, or texts at the
// size limits. They take a fraction of a second, and many times that when
// the mutation tests run them on instrumented code.
const LONG = 120_000

function refusal(fn: () => unknown): { message: string; properties: object } {
    const thrown = thrownBy(fn)
    expect(thrown).toBeInstanceOf(SecretsError)
    return { message: (thrown as SecretsError).message, properties: { ...(thrown as SecretsError) } }
}

const DECODE_CODES = [
    "ERR_SHARE_FORMAT",
    "ERR_LEGACY_SHARE",
    "ERR_SHARE_VERSION",
    "ERR_SHARE_INCOMPLETE",
    "ERR_SHARE_CHECKSUM",
]

describe("inspect", () => {
    it("says what a share says of itself", () => {
        expect(inspect(one)).toEqual({ format: "v3", id: 1, setId: "57108747", dataBytes: 32 })
        expect(inspect(label1)).toEqual({ format: "v3", id: 1, setId: "57108747", dataBytes: 32 })
        expect(inspect(two)).toEqual({ format: "v3", id: 2, setId: "57108747", dataBytes: 32 })
        expect(inspect(SHORTEST.result[1] as string)).toEqual({
            format: "v3",
            id: 2,
            setId: SHORTEST.setId,
            dataBytes: 17,
        })
        expect(inspect(TEN_OF_TWELVE.labelled[11] as string)).toEqual({
            format: "v3",
            id: 12,
            setId: TEN_OF_TWELVE.setId,
            threshold: 10,
            dataBytes: 32,
        })
    })

    it("has a threshold only for a share that shows one", () => {
        expect(Object.keys(inspect(one))).toEqual(["format", "id", "setId", "dataBytes"])
        expect(Object.keys(inspect(shown))).toEqual(["format", "id", "setId", "threshold", "dataBytes"])
        expect(inspect(shown).threshold).toBe(3)
        expect(inspect(shownLabel).threshold).toBe(3)
    })

    it("gives what the share claims, without the other shares: a relabelled share is believed", () => {
        expect(inspect(hex(altered(shown, { shown: 2, id: 77, setId: "000000ff" })))).toEqual({
            format: "v3",
            id: 77,
            setId: "000000ff",
            threshold: 2,
            dataBytes: 48,
        })
        expect(inspect(hex(altered(one, { id: 255, shown: 255 })))).toMatchObject({ id: 255, threshold: 255 })
    })
})

describe("normalizeShare", () => {
    it("writes a share in the form asked for, the labelled one unless labels is false", () => {
        expect(normalizeShare(one)).toBe(label1)
        expect(normalizeShare(one, {})).toBe(label1)
        expect(normalizeShare(one, undefined)).toBe(label1)
        expect(normalizeShare(one, { labels: true })).toBe(label1)
        expect(normalizeShare(label1)).toBe(label1)
        expect(normalizeShare(label1, { labels: false })).toBe(one)
        expect(normalizeShare(one, { labels: false })).toBe(one)
        expect(normalizeShare(shown)).toBe(shownLabel)
        expect(normalizeShare(shownLabel, { labels: false })).toBe(shown)
        expect(shownLabel).toContain("_share1_need3_")
    })

    it("writes lower case, with no ignored characters", () => {
        expect(normalizeShare(`  ${label1.toUpperCase()}\n`)).toBe(label1)
        expect(normalizeShare(one.toUpperCase().replace(/(.{4})/g, "$1 "), { labels: false })).toBe(one)
        expect(normalizeShare(`\ufeff${shownLabel.replace(/_/g, "\u200b_\r\n")}`, { labels: false })).toBe(shown)
    })

    it("writes every id and every shown threshold in decimal, with no leading zero", () => {
        for (const id of [1, 9, 10, 99, 100, 255]) {
            for (const threshold of [0, 2, 9, 10, 100, 255]) {
                const bare = hex(altered(one, { id, shown: threshold }))
                const need = threshold === 0 ? "" : `_need${threshold}`
                const text = normalizeShare(bare)
                expect(text.startsWith(`v3_set57108747_share${id}${need}_`)).toBe(true)
                expect(normalizeShare(text, { labels: false })).toBe(bare)
            }
        }
    })
})

describe("shareToBytes and bytesToShare", () => {
    it("give the bytes of a share from either form, and either form from the bytes", () => {
        const bytes = shareToBytes(label1)
        expect(bytes).toBeInstanceOf(Uint8Array)
        expect(hex(bytes)).toBe(one)
        expect(hex(shareToBytes(one.toUpperCase()))).toBe(one)
        expect(bytes.buffer.byteLength).toBe(43)
        expect(bytesToShare(bytes)).toBe(label1)
        expect(bytesToShare(bytes, {})).toBe(label1)
        expect(bytesToShare(bytes, { labels: true })).toBe(label1)
        expect(bytesToShare(bytes, { labels: false })).toBe(one)
        expect(bytesToShare(shareToBytes(shownLabel), { labels: false })).toBe(shown)
        expect(bytesToShare(shareToBytes(shown))).toBe(shownLabel)
    })

    it("take the shortest share and the longest, and none shorter or longer", { timeout: LONG }, () => {
        const shortest = bytesFromHex(SHORTEST.result[0] as string)
        expect(shortest.length).toBe(28)
        expect(bytesToShare(shortest, { labels: false })).toBe(SHORTEST.result[0])
        expect(hex(shareToBytes(SHORTEST.labelled[0] as string))).toBe(SHORTEST.result[0])
        const longest = build(0, 1, shortest, new Uint8Array(65_536))
        expect(longest.length).toBe(65_547)
        expect(bytesToShare(longest).length).toBe(131_106)
        expect(shareToBytes(bytesToShare(longest, { labels: false }))).toEqual(longest)

        const wrongLength = { message: "a share has from 28 to 65,547 bytes", properties: { code: "ERR_SHARE_FORMAT" } }
        expect(refusal(() => bytesToShare(new Uint8Array(0)))).toEqual(wrongLength)
        expect(refusal(() => bytesToShare(shortest.subarray(0, 27)))).toEqual(wrongLength)
        expect(refusal(() => bytesToShare(build(0, 1, shortest, new Uint8Array(16))))).toEqual(wrongLength)
        expect(refusal(() => bytesToShare(build(0, 1, shortest, new Uint8Array(65_537))))).toEqual(wrongLength)
        expect(refusal(() => bytesToShare(new Uint8Array(1_000_000)))).toEqual(wrongLength)
    })

    it("check the bytes as a share's text is checked: version, check, then threshold and id", () => {
        const bytes = shareToBytes(one)
        const with_ = (at: number, value: number): Uint8Array => bytes.map((byte, i) => (i === at ? value : byte))
        const version = {
            message: "the share is of a version this library does not know",
            properties: { code: "ERR_SHARE_VERSION" },
        }
        const check = {
            message: "the check of the share does not match: the share was damaged or mistyped",
            properties: { code: "ERR_SHARE_CHECKSUM" },
        }
        const never = {
            message: "a share cannot show a threshold of 1 or have the id 0",
            properties: { code: "ERR_SHARE_FORMAT" },
        }
        expect(refusal(() => bytesToShare(with_(0, 4)))).toEqual(version)
        expect(refusal(() => bytesToShare(with_(0, 2)))).toEqual(version)
        // The version is looked at before the check.
        expect(refusal(() => bytesToShare(with_(0, 0).fill(0, 20)))).toEqual(version)
        expect(refusal(() => bytesToShare(with_(1, 1)))).toEqual(check)
        expect(refusal(() => bytesToShare(with_(2, 0)))).toEqual(check)
        expect(refusal(() => bytesToShare(altered(one, { shown: 1 })))).toEqual(never)
        expect(refusal(() => bytesToShare(altered(one, { id: 0 })))).toEqual(never)
        expect(refusal(() => bytesToShare(altered(one, { shown: 1, id: 0 })))).toEqual(never)
        expect(bytesToShare(altered(one, { shown: 2, id: 1 }), { labels: false })).toBe(hex(altered(one, { shown: 2 })))
    })

    // Every bit of a share is covered by its check, the check itself included.
    it("refuse the bytes of a share with any one bit changed", () => {
        const bytes = shareToBytes(SHORTEST.result[0] as string)
        for (let at = 0; at < bytes.length; at++) {
            for (let bit = 0; bit < 8; bit++) {
                const changed = bytes.slice()
                changed[at] = (changed[at] as number) ^ (1 << bit)
                const { properties } = refusal(() => bytesToShare(changed))
                expect(properties, `byte ${at}, bit ${bit}`).toEqual({
                    code: at === 0 ? "ERR_SHARE_VERSION" : "ERR_SHARE_CHECKSUM",
                })
            }
        }
    })

    it("take a view of a larger buffer and a subclass, and leave what they are given as it was", () => {
        class Sub extends Uint8Array {}
        const padded = new Uint8Array(50).fill(0xee)
        padded.set(bytesFromHex(one), 3)
        expect(bytesToShare(padded.subarray(3, 46), { labels: false })).toBe(one)
        expect(bytesToShare(Sub.from(bytesFromHex(one)), { labels: false })).toBe(one)
        expect(hex(padded.subarray(3, 46))).toBe(one)
        expect(hex(padded.subarray(0, 3))).toBe("eeeeee")
    })

    it.each([
        ["text", one],
        ["an array", [3, 0, 1]],
        ["nothing", undefined],
        ["null", null],
        ["an ArrayBuffer", bytesFromHex(one).buffer],
        ["a DataView", new DataView(bytesFromHex(one).buffer)],
        ["a proxy of a Uint8Array", new Proxy(bytesFromHex(one), {})],
    ])("bytesToShare refuses %s", (_, value) => {
        expect(refusal(() => bytesToShare(value as Uint8Array))).toEqual({
            message: "bytes must be a Uint8Array",
            properties: { code: "ERR_ARGUMENT" },
        })
    })

    it("nest: the bytes of a share can be split, and come back as that share", () => {
        // The nesting vector of section 5: its secret is share 1 of the worked example.
        expect(hex(shareToBytes(label1))).toBe(one)
        expect(bytesToShare(bytesFromHex(one))).toBe(label1)
    })
})

describe("one share that is not right", () => {
    describe.each(BAD_SHARES)("%s", (_, share, code, message) => {
        it.each([
            ["inspect", inspect],
            ["normalizeShare", normalizeShare],
            ["shareToBytes", shareToBytes],
        ])("is refused by %s, with no index", (_name, fn) => {
            expect(refusal(() => fn(share as string))).toEqual({ message, properties: { code } })
        })
    })
})

describe("the text of a share", () => {
    const accepts = (text: string): boolean => {
        try {
            return normalizeShare(text, { labels: false }) === one
        } catch (error) {
            if (error instanceof SecretsError && DECODE_CODES.includes(error.code)) return false
            throw error
        }
    }

    it("may have any of the 43 ignored characters anywhere, in either form", { timeout: LONG }, () => {
        expect(IGNORED.length).toBe(43)
        expect(new Set(IGNORED).size).toBe(43)
        for (const code of IGNORED) {
            const c = String.fromCharCode(code)
            for (const text of [one, label1]) {
                for (const at of [0, 1, 2, 3, 7, 21, 22, 23, 50, text.length - 4, text.length - 1, text.length]) {
                    expect(accepts(text.slice(0, at) + c + text.slice(at)), `U+${code.toString(16)} at ${at}`).toBe(
                        true,
                    )
                }
                expect(accepts(text.split("").join(c)), `U+${code.toString(16)} between all`).toBe(true)
                expect(accepts(c + c + text + c + c), `U+${code.toString(16)} around`).toBe(true)
            }
        }
        const all = String.fromCharCode(...IGNORED)
        expect(accepts(one.split("").join(all))).toBe(true)
        expect(hex(combine([label1.split("").join(all), two]))).toBe(TWO_OF_THREE.secret)
    })

    it("may have none of the other 65,493 UTF-16 code units", { timeout: LONG }, () => {
        const ignored: number[] = []
        for (let code = 0; code < 65_536; code++) {
            const c = String.fromCharCode(code)
            const inBare = accepts(one.slice(0, 40) + c + one.slice(40))
            const inLabel = accepts(label1.slice(0, 9) + c + label1.slice(9))
            expect(inLabel, `U+${code.toString(16)}`).toBe(inBare)
            if (inBare) ignored.push(code)
        }
        expect(ignored).toEqual([...IGNORED].sort((a, b) => a - b))
    })

    it("may be in either case, letter by letter", () => {
        expect(accepts(one.toUpperCase())).toBe(true)
        expect(accepts(label1.toUpperCase())).toBe(true)
        const mixed = (text: string): string =>
            text
                .split("")
                .map((c, i) => (i % 3 === 0 ? c.toUpperCase() : c))
                .join("")
        expect(accepts(mixed(one))).toBe(true)
        expect(accepts(mixed(label1))).toBe(true)
        expect(normalizeShare(mixed(shownLabel).replace("need", "NeEd"), { labels: false })).toBe(shown)
        // Each letter of each keyword, alone.
        for (let at = 0; at < label1.length; at++) {
            const c = label1.charAt(at)
            if (c === c.toUpperCase()) continue
            expect(accepts(label1.slice(0, at) + c.toUpperCase() + label1.slice(at + 1)), `position ${at}`).toBe(true)
        }
        for (const at of [shownLabel.indexOf("need"), shownLabel.indexOf("need") + 1, shownLabel.indexOf("need") + 3]) {
            const text = shownLabel.slice(0, at) + shownLabel.charAt(at).toUpperCase() + shownLabel.slice(at + 1)
            expect(normalizeShare(text)).toBe(shownLabel)
        }
    })

    it("counts only ASCII letters and digits: a look-alike is not the character", () => {
        // U+017F is "s" and U+212A is "k" to a case-insensitive match that is not ASCII-only.
        for (const text of [
            label1.replace("set", "\u017fet"),
            label1.replace("share", "\u017fhare"),
            label1.replace("share", "\u017Fhare"),
            `\u212a${one}`,
            // Full-width and Arabic-Indic digits.
            label1.replace("share1", "share\uff11"),
            label1.replace("v3", "v\uff13"),
            label1.replace("share1", "share\u0661"),
            one.replace("0300", "03\u0660\u0660"),
        ]) {
            expect(refusal(() => normalizeShare(text)).properties).toEqual({ code: "ERR_SHARE_FORMAT" })
        }
    })

    it.each([
        ["a hyphen", `${one.slice(0, 8)}-${one.slice(8)}`],
        ["quotation marks", `"${one}"`],
        ["a 0x prefix", `0x${one}`],
        ["a full stop at the end", `${one}.`],
        ["a zero-width no-break character that is not on the list (U+180E)", `${one.slice(0, 8)}\u180e${one.slice(8)}`],
        ["a NUL", `${one}\u0000`],
        ["a leading zero in the id", label1.replace("share1", "share01")],
        ["a plus sign in the id", label1.replace("share1", "share+1")],
        ["an id of 0", label1.replace("share1", "share0")],
        ["an id of 256", label1.replace("share1", "share256")],
        ["an id of four digits", label1.replace("share1", "share1000")],
        ["no id", label1.replace("share1", "share")],
        ["a threshold of 1", label1.replace("share1_", "share1_need1_")],
        ["a threshold of 0", label1.replace("share1_", "share1_need0_")],
        ["a threshold of 256", label1.replace("share1_", "share1_need256_")],
        ["a threshold with a leading zero", shownLabel.replace("need3", "need03")],
        ["no threshold after need", shownLabel.replace("need3", "need")],
        ["a set id of 7 digits", label1.replace("set57108747", "set5710874")],
        ["a set id of 9 digits", label1.replace("set57108747", "set571087470")],
        ["a set id that is not hex", label1.replace("set57108747", "set5710874g")],
        ["two underscores together", label1.replace("_share", "__share")],
        ["the parts in another order", label1.replace("set57108747_share1", "share1_set57108747")],
        ["a part twice", label1.replace("_share1", "_share1_share1")],
        ["no data", "v3_set57108747_share1__end"],
        ["an odd number of data digits", label1.replace("_end", "0_end")],
        ["40 data digits", `v3_set57108747_share1_${"0".repeat(40)}_end`],
        ["data that is not hex", label1.replace("c720", "c72g")],
        ["text before the label", `share: ${label1}`],
        ["two shares in one text", `${label1}${label1}`],
        ["a version of four digits", label1.replace("v3", "v1000")],
        ["a version with a leading zero", label1.replace("v3", "v03")],
        ["the letter v alone", "v"],
        ["v3 with no underscore", "v3"],
    ])("may not have %s", (_, text) => {
        expect(refusal(() => inspect(text))).toEqual({
            message: "the text is not a share",
            properties: { code: "ERR_SHARE_FORMAT" },
        })
    })

    it("is another version for any version number but 3, complete or not", () => {
        for (const text of ["v0_", "v4_", "v30_", "v999_", "v2_set57108747", label1.replace("v3", "v13"), "V7_end"]) {
            expect(refusal(() => inspect(text)).properties).toEqual({ code: "ERR_SHARE_VERSION" })
        }
    })

    it("is in the labelled form only when its first character is v or V", () => {
        // A "v" anywhere else does not make it one: this is bare hex with a
        // character that is not a hex digit.
        for (const text of ["0v4_", "0v3_end", `0${label1}`, `0v4_${"0".repeat(60)}`, "wv4_", "\u0076\u0301v4_"]) {
            expect((thrownBy(() => inspect(text)) as SecretsError).code, text).toBe("ERR_SHARE_FORMAT")
        }
        // The characters that differ from "v" or "V" in one bit, and the two
        // that differ from them in the bit that makes a letter lower case.
        for (const code of [
            0x77, 0x74, 0x72, 0x7e, 0x66, 0x36, 0xf6, 0x57, 0x54, 0x52, 0x5e, 0x46, 0x16, 0xd6, 0x176, 0x2076,
        ]) {
            const text = `${String.fromCharCode(code)}4_`
            expect((thrownBy(() => inspect(text)) as SecretsError).code, text).not.toBe("ERR_SHARE_VERSION")
        }
        expect((thrownBy(() => inspect("v4_")) as SecretsError).code).toBe("ERR_SHARE_VERSION")
        expect((thrownBy(() => inspect("V4_")) as SecretsError).code).toBe("ERR_SHARE_VERSION")
    })

    it("is read as hex whatever its digits are: all zeros are digits like any other", () => {
        // In the bare form, 28 bytes of zeros have the version 0.
        expect(refusal(() => inspect("00".repeat(28)))).toEqual({
            message: "the share is of a version this library does not know",
            properties: { code: "ERR_SHARE_VERSION" },
        })
        // In the labelled form, data and a check of zeros do not match.
        expect(refusal(() => inspect(`v3_set00000000_share1_${"00".repeat(21)}_end`))).toEqual({
            message: "the check of the share does not match: the share was damaged or mistyped",
            properties: { code: "ERR_SHARE_CHECKSUM" },
        })
        expect(refusal(() => inspect(`v3_set00000000_share1_need2_${"00".repeat(21)}_end`)).properties).toEqual({
            code: "ERR_SHARE_CHECKSUM",
        })
    })

    it("is incomplete when a labelled share does not end with _end", () => {
        for (const text of [
            "v3_",
            "V3_",
            label1.slice(0, -1),
            label1.slice(0, -3),
            label1.slice(0, 30),
            `${label1}x`,
            `${label1}_`,
            `${label1}${one}`,
            label1.replace("_end", "_enb"),
            label1.replace("_end", "end"),
            label1.replace("_end", "_and"),
            label1.replace("_end", "_ind"),
        ]) {
            expect(refusal(() => inspect(text)).properties, text.slice(-12)).toEqual({ code: "ERR_SHARE_INCOMPLETE" })
        }
    })

    it("is taken for a share of 1.x or 2.x when it starts with 3 to 9 or a to k, in either case", () => {
        const legacy: string[] = []
        for (let code = 0; code < 128; code++) {
            const c = String.fromCharCode(code)
            // The rest of the text is not looked at: this is not hex.
            const thrown = thrownBy(() => inspect(`${c}01-abab`)) as SecretsError
            if (thrown.code === "ERR_LEGACY_SHARE") legacy.push(c)
            else expect(thrown.code, `U+${code.toString(16)}`).toBe("ERR_SHARE_FORMAT")
        }
        expect(legacy.join("")).toBe("3456789ABCDEFGHIJKabcdefghijk")
        // After the ignored characters are removed.
        expect(refusal(() => inspect(" \ufeff801abab")).properties).toEqual({ code: "ERR_LEGACY_SHARE" })
        expect(refusal(() => inspect(label1.slice(1))).properties).toEqual({ code: "ERR_LEGACY_SHARE" })
    })

    it("may have 262,188 characters and no more, counted as code points", { timeout: LONG }, () => {
        const padded = (length: number, filler: string): string => one + filler.repeat(length - one.length)
        expect(accepts(padded(262_188, " "))).toBe(true)
        expect(accepts(padded(262_188, "\u00a0"))).toBe(true)
        expect(accepts(padded(262_188, "\u3000"))).toBe(true)
        const tooLong = {
            message: "the text is longer than any share can be",
            properties: { code: "ERR_SHARE_FORMAT" },
        }
        expect(refusal(() => inspect(padded(262_189, " ")))).toEqual(tooLong)
        expect(refusal(() => inspect(" ".repeat(600_000)))).toEqual(tooLong)
        // A character above U+FFFF is two code units and one character, so
        // this text is within the limit, and is refused for what it holds.
        const astral = "\u{1f600}"
        expect(astral.length).toBe(2)
        expect(refusal(() => inspect(`v3_${astral.repeat(262_185)}`)).properties).toEqual({
            code: "ERR_SHARE_INCOMPLETE",
        })
        expect(refusal(() => inspect(`v3_${astral.repeat(262_186)}`))).toEqual(tooLong)
        // A surrogate without its partner is one character.
        expect(refusal(() => inspect(`v3_${"\ud83d".repeat(262_185)}`)).properties).toEqual({
            code: "ERR_SHARE_INCOMPLETE",
        })
        expect(refusal(() => inspect(`v3_${"\ude00".repeat(262_186)}`))).toEqual(tooLong)
        // U+FFFF is one code unit and one character, and so is U+D7FF.
        expect(refusal(() => inspect(`v3_${"\uffff".repeat(262_186)}`))).toEqual(tooLong)
        expect(refusal(() => inspect(`v3_${"\uffff".repeat(262_185)}`)).properties).toEqual({
            code: "ERR_SHARE_INCOMPLETE",
        })
        // A pair, then a lone surrogate, then a pair: three characters.
        expect(refusal(() => inspect(`v3_${`${astral}\ud83d${astral}`.repeat(87_395)}`)).properties).toEqual({
            code: "ERR_SHARE_INCOMPLETE",
        })
        expect(refusal(() => inspect(`v3_x${`${astral}\ud83d${astral}`.repeat(87_395)}`))).toEqual(tooLong)
    })
})

describe("a damaged share", () => {
    const OTHERS = "0123456789abcdefg_vx-"

    it.each([
        ["bare", one],
        ["labelled", label1],
        ["labelled with the threshold shown", shownLabel],
    ])("is refused whichever one character is changed or left out: %s", { timeout: LONG }, (_, text) => {
        let cases = 0
        const check = (damaged: string, what: string): void => {
            const thrown = thrownBy(() => combine([damaged, two])) as SecretsError
            expect(thrown, what).toBeInstanceOf(SecretsError)
            expect(DECODE_CODES, what).toContain(thrown.code)
            expect(thrown.index, what).toBe(0)
            expect(
                thrownBy(() => inspect(damaged)),
                what,
            ).toBeInstanceOf(SecretsError)
            cases++
        }
        for (let at = 0; at < text.length; at++) {
            check(text.slice(0, at) + text.slice(at + 1), `without character ${at}`)
            for (const other of OTHERS) {
                if (other === text.charAt(at)) continue
                check(text.slice(0, at) + other + text.slice(at + 1), `"${other}" at ${at}`)
            }
        }
        expect(cases).toBeGreaterThanOrEqual(text.length * OTHERS.length)
    })

    it("is refused when two neighbouring characters are swapped", { timeout: LONG }, () => {
        for (const text of [one, label1]) {
            for (let at = 0; at + 1 < text.length; at++) {
                if (text.charAt(at) === text.charAt(at + 1)) continue
                const swapped = text.slice(0, at) + text.charAt(at + 1) + text.charAt(at) + text.slice(at + 2)
                expect(
                    thrownBy(() => combine([two, swapped])),
                    `at ${at}`,
                ).toMatchObject({ index: 1 })
            }
        }
    })

    it("is refused when it is cut short anywhere", { timeout: LONG }, () => {
        for (const text of [one, label1]) {
            for (let length = 0; length < text.length; length++) {
                const thrown = thrownBy(() => combine([text.slice(0, length), two])) as SecretsError
                expect(DECODE_CODES, `length ${length}`).toContain(thrown.code)
                expect(thrown.index).toBe(0)
            }
        }
        // A labelled share that lost its end says so, as long as "v3_" is left.
        for (let length = 3; length < label1.length; length++) {
            expect((thrownBy(() => inspect(label1.slice(0, length))) as SecretsError).code).toBe("ERR_SHARE_INCOMPLETE")
        }
    })
})

describe("hexToBytes and bytesToHex", () => {
    const every = Uint8Array.from({ length: 256 }, (_, i) => i)
    const everyHex = Array.from(every, (byte) => byte.toString(16).padStart(2, "0")).join("")

    it("convert every byte value, and write lower case", () => {
        expect(bytesToHex(every)).toBe(everyHex)
        expect(hexToBytes(everyHex)).toEqual(every)
        expect(hexToBytes(everyHex.toUpperCase())).toEqual(every)
        expect(hexToBytes("aAbBcCdDeEfF")).toEqual(Uint8Array.of(0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff))
        expect(hexToBytes("")).toEqual(new Uint8Array(0))
        expect(bytesToHex(new Uint8Array(0))).toBe("")
        expect(hexToBytes("00")).toBeInstanceOf(Uint8Array)
    })

    // The text is built some thousands of characters at a time.
    it.each([1, 2047, 2048, 2049, 4095, 4096, 4097, 6144, 10_000, 70_000])(
        "convert %i bytes",
        { timeout: LONG },
        (length) => {
            const bytes = Uint8Array.from({ length }, (_, i) => (i * 7 + (i >> 8)) & 255)
            const text = bytesToHex(bytes)
            expect(text.length).toBe(2 * length)
            expect(text).toBe(hex(bytes))
            expect(hexToBytes(text)).toEqual(bytes)
        },
    )

    it("bytesToHex reads the bytes a view shows, at its true length, and leaves them as they were", () => {
        class Liar extends Uint8Array {
            override get length(): number {
                return 1
            }
        }
        const whole = Uint8Array.of(1, 2, 3, 4, 5)
        expect(bytesToHex(whole.subarray(1, 4))).toBe("020304")
        expect(bytesToHex(Liar.of(0xab, 0xcd, 0xef))).toBe("abcdef")
        expect([...whole]).toEqual([1, 2, 3, 4, 5])
    })

    it.each([
        ["text", "0102"],
        ["an array", [1, 2]],
        ["nothing", undefined],
        ["null", null],
        ["an ArrayBuffer", new ArrayBuffer(2)],
        ["a Uint16Array", new Uint16Array(2)],
    ])("bytesToHex refuses %s", (_, value) => {
        expect(refusal(() => bytesToHex(value as unknown as Uint8Array))).toEqual({
            message: "bytes must be a Uint8Array",
            properties: { code: "ERR_ARGUMENT" },
        })
    })

    it.each([
        ["bytes", Uint8Array.of(1, 2)],
        ["a number", 1234],
        ["nothing", undefined],
        ["null", null],
        ["a list of digits", ["0", "1"]],
        ["a String object", new String("0102")],
    ])("hexToBytes refuses %s", (_, value) => {
        expect(refusal(() => hexToBytes(value as string))).toEqual({
            message: "hex must be a string",
            properties: { code: "ERR_ARGUMENT" },
        })
    })

    it("hexToBytes refuses an odd number of digits", () => {
        for (const text of ["0", "012", "0".repeat(4097), " 00", "0g0"]) {
            expect(refusal(() => hexToBytes(text))).toEqual({
                message: "hex must have an even number of digits",
                properties: { code: "ERR_ARGUMENT" },
            })
        }
    })

    it("hexToBytes refuses a character that is not a hex digit, wherever it is, and ignores none", () => {
        const expected = {
            message: "hex must have no character that is not a hex digit",
            properties: { code: "ERR_ARGUMENT" },
        }
        for (let at = 0; at < 8; at++) {
            for (const other of ["g", "G", " ", "\n", "-", "x", "\u0000", "\uff11", "/", ":", "@", "`"]) {
                expect(
                    refusal(() => hexToBytes(`${"01234567".slice(0, at)}${other}${"01234567".slice(at + 1)}`)),
                ).toEqual(expected)
            }
        }
        expect(refusal(() => hexToBytes("0x0102"))).toEqual(expected)
        expect(refusal(() => hexToBytes("01 02 "))).toEqual(expected)
        expect(refusal(() => hexToBytes("\ufeff0"))).toEqual(expected)
    })
})
