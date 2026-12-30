// The published 2.1.0 and 1.2.0, as references for the legacy entry point,
// and the builder of test/fixtures/legacy-vectors.json.
//
// Not a test file. It is used by the tests beside it and by
// scripts/legacy-vectors.ts, and it needs Node: the published packages are
// CommonJS, and they take their random bytes from Node's crypto module.

import { createRequire } from "node:module"
import { FORMAT, type FunctionName, type LegacyVectors, type ShareOptions, SOURCE } from "../conformance/legacy.ts"

const require = createRequire(import.meta.url)

/** The API of 1.x and 2.x, as far as the legacy entry point has it. */
export type Published = {
    init(bits?: unknown): void
    getConfig(): { bits: number }
    share(secret: unknown, numShares: unknown, threshold: unknown, padLength?: unknown): string[]
    combine(shares: unknown): string
    newShare(id: unknown, shares: unknown): string
    extractShareComponents(share: unknown): { bits: number; id: number; data: string }
    str2hex(str: unknown, bytesPerChar?: unknown): string
    hex2str(hex: unknown, bytesPerChar?: unknown): string
}

export const v210: Published = require("secrets.js-grempe-2.1.0") as Published
export const v120: Published = require("secrets.js-grempe-1.2.0") as Published

/** Both, with their names, for `describe.each`. */
export const REFERENCES: readonly { readonly version: string; readonly published: Published }[] = [
    { version: "2.1.0", published: v210 },
    { version: "1.2.0", published: v120 },
]

// Under Node the published packages call require("crypto").randomBytes(n)
// once for each coefficient. This is that same module object, so a function
// put here is the one they call.
const nodeCrypto = require("node:crypto") as { randomBytes: (count: number) => Uint8Array }

/**
 * Runs `fn` with the random bytes of the published packages coming from
 * `fill`, which is given each array to fill.
 */
export function withReferenceSource<T>(fill: (bytes: Uint8Array) => void, fn: () => T): T {
    const real = nodeCrypto.randomBytes
    nodeCrypto.randomBytes = (count) => {
        const bytes = Buffer.alloc(count)
        fill(bytes)
        return bytes
    }
    try {
        return fn()
    } finally {
        nodeCrypto.randomBytes = real
    }
}

/** A stream of bytes that is the same on every run: xorshift32 from a seed. */
export function byteStream(seed: number): (bytes: Uint8Array) => void {
    let state = (seed * 2654435761 + 1) >>> 0 || 1
    return (bytes) => {
        for (let i = 0; i < bytes.length; i++) {
            state ^= state << 13
            state ^= state >>> 17
            state ^= state << 5
            state >>>= 0
            bytes[i] = state >>> 24
        }
    }
}

/**
 * `share()` of a published package, with the options of the legacy entry
 * point: `bits` goes to `init()`, and `padLength` is the fourth argument.
 * `init()` is called before the random source is replaced, because it draws
 * from it to test it. It is left out when the package is already set to
 * these `bits`: at 20 bits it builds tables of a million entries.
 *
 * Returns the shares and the random bytes that were drawn for them.
 */
export function referenceShare(
    published: Published,
    secret: unknown,
    numShares: unknown,
    threshold: unknown,
    options: { bits?: unknown; padLength?: unknown } | undefined,
    fill: (bytes: Uint8Array) => void,
): { shares: string[]; random: Uint8Array } {
    if (published.getConfig().bits !== options?.bits) published.init(options?.bits)
    const drawn: number[] = []
    const shares = withReferenceSource(
        (bytes) => {
            fill(bytes)
            drawn.push(...bytes)
        },
        () => published.share(secret, numShares, threshold, options?.padLength),
    )
    return { shares, random: Uint8Array.from(drawn) }
}

/** A call of the legacy entry point, made on a published package instead. */
export function referenceCall(published: Published, name: FunctionName, args: readonly unknown[]): unknown {
    if (name === "share") {
        const [secret, numShares, threshold, options] = args
        return referenceShare(published, secret, numShares, threshold, options as ShareOptions, byteStream(1)).shares
    }
    return (published[name] as (...given: unknown[]) => unknown)(...args)
}

const toHex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex")

/** Hex digits that are the same on every run. An odd count gives a secret that is not whole bytes. */
function hexDigits(seed: number, count: number): string {
    const bytes = new Uint8Array(Math.ceil(count / 2))
    byteStream(seed)(bytes)
    return toHex(bytes).slice(0, count)
}

const upperData = (share: string, idDigits: number): string =>
    share.slice(0, 1 + idDigits) + share.slice(1 + idDigits).toUpperCase()

const idDigitsAt = (bits: number): number => (2 ** bits - 1).toString(16).length

/** Puts hex digits in front of a share's data. */
const inFront = (share: string, bits: number, digits: string): string =>
    share.slice(0, 1 + idDigitsAt(bits)) + digits + share.slice(1 + idDigitsAt(bits))

/**
 * Builds the fixture from a published package: a fixed list of calls, and
 * what the package gives for each. The same list on 2.1.0 and on 1.2.0 must
 * give the same fixture.
 */
export function buildVectors(published: Published): LegacyVectors {
    const share: LegacyVectors["share"][number][] = []
    const combine: LegacyVectors["combine"][number][] = []
    const newShare: LegacyVectors["newShare"][number][] = []
    const extractShareComponents: LegacyVectors["extractShareComponents"][number][] = []
    const str2hex: LegacyVectors["str2hex"][number][] = []
    const hex2str: LegacyVectors["hex2str"][number][] = []
    const refused: LegacyVectors["refused"][number][] = []
    let seed = 0

    function addShare(
        name: string,
        secret: string,
        numShares: number,
        threshold: number,
        options?: ShareOptions,
    ): string[] {
        const { shares, random } = referenceShare(published, secret, numShares, threshold, options, byteStream(++seed))
        share.push({
            name,
            secret,
            numShares,
            threshold,
            ...(options ? { options } : {}),
            random: toHex(random),
            shares,
        })
        return shares
    }
    function addCombine(name: string, shares: readonly string[], expected?: string): string {
        const result = published.combine([...shares])
        if (expected !== undefined && result !== expected) {
            throw new Error(`combine, "${name}": the reference gives ${result}, not ${expected}`)
        }
        combine.push({ name, shares: [...shares], result })
        return result
    }
    function addNewShare(name: string, id: number | string, shares: readonly string[]): string {
        const made = published.newShare(id, [...shares])
        newShare.push({ name, id, shares: [...shares], share: made })
        return made
    }
    function addExtract(name: string, text: string): void {
        extractShareComponents.push({ name, share: text, components: published.extractShareComponents(text) })
    }
    function addStr2hex(name: string, str: string, bytesPerChar?: number): string {
        const hex = published.str2hex(str, bytesPerChar)
        str2hex.push({ name, str, ...(bytesPerChar === undefined ? {} : { bytesPerChar }), hex })
        return hex
    }
    function addHex2str(name: string, hex: string, bytesPerChar?: number): void {
        const str = published.hex2str(hex, bytesPerChar)
        hex2str.push({ name, hex, ...(bytesPerChar === undefined ? {} : { bytesPerChar }), str })
    }
    function addRefused(
        name: string,
        called: FunctionName,
        args: readonly unknown[],
        code: string,
        index?: number,
    ): void {
        let returned: unknown
        try {
            returned = referenceCall(published, called, args)
        } catch {
            refused.push({ name, function: called, arguments: args, code, ...(index === undefined ? {} : { index }) })
            return
        }
        throw new Error(`refused, "${name}": the reference returns ${JSON.stringify(returned)}`)
    }

    // --- share(), and the shares it makes combined again ---

    const defaults = addShare("defaults: 8 bits, padded to 128 bits", "000102030405060708090a0b0c0d0e0f", 5, 3)
    addCombine("defaults: the first 3 of 5", defaults.slice(0, 3), "000102030405060708090a0b0c0d0e0f")
    addCombine(
        "defaults: the last 3, in reverse order",
        defaults.slice(2).reverse(),
        "000102030405060708090a0b0c0d0e0f",
    )
    addCombine("defaults: all 5", defaults, "000102030405060708090a0b0c0d0e0f")
    addCombine("defaults: 2 of them, one too few, give a wrong result and no error", defaults.slice(0, 2))
    addCombine("defaults: 1 of them gives a wrong result and no error", defaults.slice(4))

    const pads = [1, 8, 127, 128, 256, 1024, 0, 3, 5, 20, 2, 64, 100, 129, 500, 7, 1023, 16]
    for (let bits = 3; bits <= 20; bits++) {
        const max = 2 ** bits - 1
        const idDigits = idDigitsAt(bits)

        // 2 of up to 4, default padding, a secret that is not whole bytes.
        const few = Math.min(4, max)
        const odd = hexDigits(bits, 2 * bits + 1)
        const a = addShare(`${bits} bits: 2 of ${few}`, odd, few, 2, { bits })
        addCombine(`${bits} bits: shares 1 and 2`, a.slice(0, 2), odd)
        addCombine(`${bits} bits: the last and the first`, [a[few - 1] as string, a[0] as string], odd)
        addCombine(`${bits} bits: all ${few}`, a, odd)
        addCombine(`${bits} bits: one share, too few`, a.slice(1, 2))
        addCombine(
            `${bits} bits: a share given twice counts once`,
            [a[1] as string, a[0] as string, a[1] as string],
            odd,
        )
        addCombine(
            `${bits} bits: in upper case, and a share given in both cases`,
            [upperData(a[0] as string, idDigits), a[1] as string, upperData(a[1] as string, idDigits)],
            odd,
        )
        addCombine(
            `${bits} bits: the field size letter in lower case`,
            a.slice(0, 2).map((s) => s.toLowerCase()),
            odd,
        )
        addExtract(`${bits} bits: share 1`, a[0] as string)
        addExtract(`${bits} bits: the last share, in upper case`, (a[few - 1] as string).toUpperCase())

        // 3 of 5, a padding of its own, a secret of whole bytes. At 3 bits
        // there are only 7 ids, so 3 of 4, which leaves 3 ids for new shares.
        const n = bits === 3 ? 4 : 5
        const padLength = pads[bits - 3] as number
        const whole = hexDigits(100 + bits, 2 * (1 + (bits % 5)))
        const b = addShare(`${bits} bits: 3 of ${n}, padLength ${padLength}`, whole, n, 3, { bits, padLength })
        const [last, lastButOne] = [b[n - 1] as string, b[n - 2] as string]
        addCombine(
            `${bits} bits, padLength ${padLength}: the last share, share 3 and share 1`,
            [last, b[2], b[0]] as string[],
            whole,
        )
        addCombine(`${bits} bits, padLength ${padLength}: 2 of them, one too few`, b.slice(1, 3))

        // New shares over several generations, each made from the ones before.
        const g1 = addNewShare(`${bits} bits: share ${n + 1}, from 3 originals`, n + 1, b.slice(0, 3))
        const g2 = addNewShare(
            `${bits} bits: the highest id, as a hex string, from 2 originals and a new share`,
            max.toString(16),
            [last, g1, lastButOne],
        )
        const g3 = addNewShare(`${bits} bits: share ${n + 2}, from an original and 2 new shares`, n + 2, [
            g2,
            b[1],
            g1,
        ] as string[])
        const again = addNewShare(`${bits} bits: share 1 made again, from 3 others`, 1, [lastButOne, g3, g2])
        const g4 = addNewShare(`${bits} bits: a fourth generation, from new shares alone`, max - 1, [g3, again, g2])
        const g5 = addNewShare(`${bits} bits: a fifth generation`, max - 2, [g4, g2, again])
        const same = addNewShare(`${bits} bits: the id of a share that was given returns that share`, 3, b.slice(1, 4))
        addCombine(`${bits} bits: 3 new shares`, [g1, g2, g3], whole)
        addCombine(`${bits} bits: the two latest generations and an original`, [g5, b[2] as string, g4], whole)
        addCombine(`${bits} bits: share 1 made again, with 2 originals`, [again, b[1] as string, last], whole)
        addCombine(`${bits} bits: every share of every generation`, [...b, g1, g2, g3, again, g4, g5, same], whole)
        addCombine(`${bits} bits: share 1 and share 1 made again count once`, [b[0] as string, again, g2, g3], whole)
        addExtract(`${bits} bits: the share with the highest id`, g2)

        if (bits % 4 !== 0) {
            // Zeros in front of a share are allowed at these sizes, because
            // newShare() can put them there.
            addCombine(
                `${bits} bits: zeros in front of one share`,
                [inFront(b[0] as string, bits, "000"), b[1], b[2]] as string[],
                whole,
            )
            addCombine(
                `${bits} bits: a share given again with zeros in front adds no length`,
                [b[0], b[1], b[2], inFront(b[1] as string, bits, "0000000000")] as string[],
                whole,
            )
            addNewShare(`${bits} bits: a new share is as long as the longest share that counted`, 5, [
                b[0],
                b[1],
                b[2],
                inFront(b[1] as string, bits, "0000000000"),
            ] as string[])
            addNewShare(`${bits} bits: a new share from one with zeros in front`, 4, [
                inFront(b[0] as string, bits, "00000"),
                b[1],
                b[2],
            ] as string[])
            addRefused(
                `${bits} bits: a share with other digits in front`,
                "combine",
                [[inFront(b[0] as string, bits, "1"), b[1], b[2]]],
                "ERR_SHARE_MISMATCH",
            )
            // A shorter share is refused when another share has a digit
            // other than zero where the short one has nothing.
            const full = b.find((text) => text.charAt(1 + idDigits) !== "0") as string
            const [one, two] = b.filter((text) => text !== full) as [string, string]
            addRefused(
                `${bits} bits: a share cut short`,
                "combine",
                [[full, one.slice(0, -1), two]],
                "ERR_SHARE_MISMATCH",
            )
        } else {
            addRefused(
                `${bits} bits: a zero in front of one share`,
                "combine",
                [[inFront(b[0] as string, bits, "0"), b[1], b[2]]],
                "ERR_SHARE_MISMATCH",
            )
            addRefused(
                `${bits} bits: a share cut short`,
                "newShare",
                [9, [b[0], b[1], (b[2] as string).slice(0, -1)]],
                "ERR_SHARE_MISMATCH",
            )
        }
        addRefused(
            `${bits} bits: a share given twice with different data`,
            "combine",
            [[b[0], b[1], (b[0] as string).slice(0, -1) + ((b[0] as string).endsWith("0") ? "1" : "0")]],
            "ERR_SHARE_MISMATCH",
        )
        addRefused(
            `${bits} bits: more shares than the field has ids`,
            "share",
            ["ab", max + 1, 2, { bits }],
            "ERR_ARGUMENT",
        )
        addRefused(`${bits} bits: a new share with id ${max + 1}`, "newShare", [max + 1, b.slice(0, 3)], "ERR_ARGUMENT")
        addRefused(
            `${bits} bits: an id of zero`,
            "extractShareComponents",
            [`${bits.toString(36)}${"0".repeat(idDigits)}ab`],
            "ERR_SHARE_FORMAT",
        )
    }

    // --- share(): secrets and settings at the edges ---

    for (const [name, secret, options] of [
        ["an empty secret", "", undefined],
        ["an empty secret, not padded", "", { padLength: 1 }],
        ["one zero digit", "0", undefined],
        ["one zero digit, not padded", "0", { padLength: 1 }],
        ["a secret of zeros", "0000000000000000", { padLength: 8 }],
        ["zeros in front of the secret are kept", "000000ff", { padLength: 8 }],
        ["one digit", "f", { padLength: 4 }],
        ["hex in upper case comes back in lower case", "ABCDEF0123456789abcdef", undefined],
        ["a secret longer than the padding", hexDigits(900, 200), { padLength: 64 }],
        ["a secret that fills the padding exactly, with its marker", hexDigits(901, 31), { padLength: 125 }],
        ["bits of 0 means the default, as in 2.x", "c0ffee", { bits: 0 }],
        ["padLength of 0 means the default, as in 2.x", "c0ffee", { padLength: 0 }],
        ["the largest padLength", "c0ffee", { padLength: 1024 }],
        ["5 bits, a secret of one digit", "9", { bits: 5, padLength: 1 }],
        ["20 bits, not padded", "0123456789abcdef", { bits: 20, padLength: 1 }],
        ["3 bits, an empty secret", "", { bits: 3 }],
    ] as const) {
        const shares = addShare(name, secret, 3, 2, options)
        addCombine(`${name}: combined`, shares.slice(1), secret.toLowerCase())
    }

    const every = addShare("3 bits: all 7 shares, and all 7 needed", "5a", 7, 7, { bits: 3 })
    addCombine("3 bits: 7 of 7", every, "5a")
    addCombine("3 bits: 6 of 7, one too few", every.slice(1))
    const fifteen = addShare("4 bits: 15 shares, 2 needed", "0c", 15, 2, { bits: 4, padLength: 8 })
    addCombine("4 bits: shares 15 and 14", fifteen.slice(13), "0c")
    const most = addShare("8 bits: 255 shares, 4 needed", "ab", 255, 4, { padLength: 8 })
    addCombine("8 bits: shares 255, 128, 16 and 1", [most[254], most[127], most[15], most[0]] as string[], "ab")
    addNewShare("8 bits: share 255 made again from 4 others", 255, most.slice(100, 104))
    const high = addShare("8 bits: 200 of 200", "00ff", 200, 200, { padLength: 16 })
    addCombine("8 bits: all 200 of 200", high, "00ff")

    // --- combine(): results that have no marker ---

    addCombine("no shares give an empty string", [])
    addCombine("shares of zeros give the zeros back", ["80100", "80200"])
    addCombine("shares of zeros, at 3 bits", ["3100000", "3200000"])
    addCombine("shares of zeros: one given again, longer, adds no length", ["3100", "3200", "31000000"])
    addCombine("one share of zeros", ["A0010000"])
    addCombine("shares that give exactly the marker give an empty string", ["80101", "80201"])
    addCombine("a marker at the very top", ["801ff", "802ff"])
    addCombine("the shortest shares there can be", ["311", "321"])
    addCombine("a marker in the second bit: one bit of secret", ["8013", "8023"])
    addCombine("20 bits: shares of zeros", ["K000010000000000", "K000020000000000"])
    addCombine("20 bits: a marker in the lowest bit of the second element", ["K0000100001fffff", "K0000200001fffff"])
    addCombine("20 bits: a marker in the second bit of the second element", ["K0000100002abcde", "K0000200002abcde"])
    addCombine("20 bits: a marker in the highest bit there is", ["K000018000000000", "K000028000000000"])

    // --- newShare(): ids ---

    const ids = addShare("8 bits: shares for the ids below", "0123456789abcdef", 3, 2)
    for (const [name, id] of [
        ["a fraction is dropped: 4.9 is 4", 4.9],
        ["1.5 is share 1 again", 1.5],
        ["255.5 is 255", 255.5],
        ["a string is read as hex: 10 is share 16", "10"],
        ["a string in upper case", "FE"],
        ["a string with a zero in front", "0a"],
        ["a string with spaces in front", "  7"],
        ["a string with 0x in front", "0x1f"],
        ["a string is read up to the first character that is not hex", "2bz"],
        ["a string with a fraction", "c.9"],
        ["10 as a number is share 10, not 16", 10],
    ] as const) {
        addNewShare(`ids: ${name}`, id, ids.slice(0, 2))
    }
    addNewShare("from one share alone: its own data under a new id", 9, ids.slice(0, 1))
    addNewShare("from a share given twice", 9, [ids[1] as string, ids[1] as string])

    // --- extractShareComponents() ---

    addExtract("the data is given as it was written", "801aBcDeF")
    addExtract("the shortest share at 3 bits", "371")
    addExtract("the shortest share at 20 bits", "Kfffff0")
    addExtract("zeros in front of the data are kept", "8ff000a")
    addExtract("a field size letter in lower case", "k0000100")

    // --- str2hex() and hex2str() ---

    for (const [name, str, bytesPerChar] of [
        ["an empty string", "", undefined],
        ["ASCII, 2 bytes to a character by default", "abc", undefined],
        ["the last character comes first", "az", undefined],
        ["1 byte to a character", "a\u00ff\u0000", 1],
        ["3 bytes to a character", "\u00e4 \u2713", 3],
        ["4 bytes to a character", "p\u00e4ssw\u00f6rd \u2713 \u79d8\u5bc6", 4],
        ["5 bytes to a character", "\uffff\u0001", 5],
        ["6 bytes to a character", "x\u0100", 6],
        ["bytesPerChar of 0 means the default", "\u79d8", 0],
        ["a character outside the basic plane is two code units", "\ud83d\ude00", undefined],
        ["a lone surrogate", "\ud800", undefined],
    ] as const) {
        const hex = addStr2hex(name, str, bytesPerChar)
        addHex2str(`back again: ${name}`, hex, bytesPerChar)
    }
    for (const [name, hex, bytesPerChar] of [
        ["an empty string", "", undefined],
        ["too few digits are filled up with zeros in front", "161", undefined],
        ["too few digits in the first of two groups", "16100", undefined],
        ["too few digits in the first of three groups, 3 bytes to a character", "1000041000042", 3],
        ["one digit, 1 byte to a character", "7", 1],
        ["upper case", "0061004A", undefined],
        ["a group that is not hex is the character U+0000", "zzzz0061", undefined],
        ["a group is read up to its first character that is not hex", "6g1x0062", undefined],
        ["a group with 0x in front", "0x41", undefined],
        ["a group with a minus sign", "-001", undefined],
        ["a group with spaces", "  41", undefined],
        ["a group larger than a code unit wraps round, 3 bytes to a character", "010041", 3],
        ["6 bytes to a character", "ffffffff0041000000000042", 6],
        ["bytesPerChar of 0 means the default", "00410042", 0],
    ] as const) {
        addHex2str(name, hex, bytesPerChar)
    }

    // --- what is refused ---

    const good = defaults.slice(0, 3)
    for (const [name, args] of [
        ["a secret that is not hex", ["xyz", 3, 2]],
        ["a secret with a space in it", ["12 34", 3, 2]],
        ["a secret with 0x in front", ["0x1234", 3, 2]],
        ["a secret with a digit from another script", ["12\u0663", 3, 2]],
        ["a secret that is a number", [1234, 3, 2]],
        ["a secret that is null", [null, 3, 2]],
        ["a secret that is a list", [["ab"], 3, 2]],
        ["1 share", ["ab", 1, 2]],
        ["no shares", ["ab", 0, 2]],
        ["256 shares at 8 bits", ["ab", 256, 2]],
        ["2.5 shares", ["ab", 2.5, 2]],
        ["a number of shares given as text", ["ab", "3", 2]],
        ["a number of shares that is null", ["ab", null, 2]],
        ["a threshold of 1", ["ab", 3, 1]],
        ["a threshold of 0", ["ab", 3, 0]],
        ["a threshold above the number of shares", ["ab", 3, 4]],
        ["a threshold of 2.5", ["ab", 3, 2.5]],
        ["a threshold given as text", ["ab", 3, "2"]],
        ["a threshold that is null", ["ab", 3, null]],
        ["bits of 2", ["ab", 3, 2, { bits: 2 }]],
        ["bits of 21", ["ab", 3, 2, { bits: 21 }]],
        ["bits of 8.5", ["ab", 3, 2, { bits: 8.5 }]],
        ["bits of -8", ["ab", 3, 2, { bits: -8 }]],
        ["bits given as text", ["ab", 3, 2, { bits: "8" }]],
        ["bits that is true", ["ab", 3, 2, { bits: true }]],
        ["padLength of -1", ["ab", 3, 2, { padLength: -1 }]],
        ["padLength of 1025", ["ab", 3, 2, { padLength: 1025 }]],
        ["padLength of 1.5", ["ab", 3, 2, { padLength: 1.5 }]],
        ["padLength given as text", ["ab", 3, 2, { padLength: "128" }]],
        ["padLength that is true", ["ab", 3, 2, { padLength: true }]],
        ["8 shares at 3 bits", ["ab", 8, 2, { bits: 3 }]],
    ] as const) {
        addRefused(`share: ${name}`, "share", args, "ERR_ARGUMENT")
    }

    const notShares: readonly (readonly [string, unknown])[] = [
        ["an empty string", ""],
        ["the field size alone", "8"],
        ["no data", "801"],
        ["part of an id", "80"],
        ["an id of zero", "800ab"],
        ["an id above the field's highest, at 3 bits", "38ab"],
        ["an id above the field's highest, at 5 bits", "520ab"],
        ["an id that is not hex", "8g1ab"],
        ["an id that starts as hex", "81gab"],
        ["data that is not hex", "801ag"],
        ["data with a space in it", "801a b"],
        ["a space in front", " 801ab"],
        ["a space at the end", "801ab "],
        ["a line end at the end", "801ab\n"],
        ["a field size of 2", "201ab"],
        ["a field size of 1", "101ab"],
        ["a field size of 0", "001ab"],
        ["a field size of 21", "L00001ab"],
        ["a field size of 35", "z00001ab"],
        ["a field size that is not a letter or digit", "-01ab"],
        ["a hyphen in the data", "801-abab"],
        ["0x in front of the data", "8010xab"],
        [
            "a share of format 3, as bare hex",
            "03000157108747c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9",
        ],
        [
            "a share of format 3, with labels",
            "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end",
        ],
        ["a digit from another script", "801\u0661b"],
        ["a number", 80112],
        ["null", null],
        ["a list", ["801ab"]],
        ["an object", { share: "801ab" }],
        ["true", true],
    ]
    for (const [name, text] of notShares) {
        addRefused(`not a share: ${name}`, "extractShareComponents", [text], "ERR_SHARE_FORMAT")
        addRefused(
            `combine, not a share in second place: ${name}`,
            "combine",
            [[good[0], text, good[1]]],
            "ERR_SHARE_FORMAT",
            1,
        )
        addRefused(
            `newShare, not a share in first place: ${name}`,
            "newShare",
            [8, [text, good[0]]],
            "ERR_SHARE_FORMAT",
            0,
        )
    }
    addRefused(
        "combine: the first of two bad shares is the one reported",
        "combine",
        [[good[0], good[1], "", "8"]],
        "ERR_SHARE_FORMAT",
        2,
    )

    const tenBits = addShare("10 bits: shares to mix with others", "abcd", 3, 2, { bits: 10 })
    const other = addShare("8 bits: shares of another secret", "000102030405060708090a0b0c0d0e0f", 5, 3)
    addCombine("shares of two secrets of one length give a wrong result and no error", [
        good[0],
        other[1],
        good[2],
    ] as string[])
    for (const [name, called, args] of [
        ["shares made with different bits", "combine", [[good[0], tenBits[0]]]],
        ["shares made with different bits, the other way round", "combine", [[tenBits[0], tenBits[1], good[0]]]],
        ["shares made with different bits", "newShare", [5, [good[0], tenBits[0]]]],
        ["a share of the other secret under the same id", "combine", [[good[0], good[1], other[0]]]],
        ["a share of the other secret under the same id, given first", "combine", [[other[0], good[0], good[1]]]],
        ["a share of the other secret under the same id", "newShare", [9, [good[0], other[0]]]],
        ["a share cut short at the end", "combine", [[good[0], (good[1] as string).slice(0, -2), good[2]]]],
        ["the first share cut short", "combine", [[(good[0] as string).slice(0, -2), good[1], good[2]]]],
        ["a share cut short at the front of its data", "combine", [[good[0], `802${(good[1] as string).slice(5)}`]]],
        [
            "a share with zeros in front, at 8 bits",
            "combine",
            [[inFront(good[0] as string, 8, "00"), good[1], good[2]]],
        ],
        ["a share given again, longer", "combine", [[good[0], good[1], inFront(good[0] as string, 8, "00")]]],
        ["shares of a shorter secret among them", "combine", [[good[0], "80201", good[2]]]],
    ] as const) {
        addRefused(`${called}: ${name}`, called, args, "ERR_SHARE_MISMATCH")
    }

    for (const [name, id] of [
        ["0", 0],
        ["-1", -1],
        ["0.5, which is 0 without its fraction", 0.5],
        ["-0.5", -0.5],
        ["256 at 8 bits", 256],
        ["256.4", 256.4],
        ["a very large number", 1e21],
        ["an empty string", ""],
        ["a string that is not hex", "zz"],
        ["a string of zero", "0"],
        ["a string of 100, which is 256", "100"],
        ["a negative string", "-5"],
        ["null", null],
        ["true", true],
        ["false", false],
        ["an object", { id: 5 }],
    ] as const) {
        addRefused(`newShare: an id of ${name}`, "newShare", [id, good], "ERR_ARGUMENT")
    }
    addRefused("newShare: no shares", "newShare", [5, []], "ERR_ARGUMENT")

    for (const [name, called, args] of [
        ["str2hex: a number", "str2hex", [1234]],
        ["str2hex: null", "str2hex", [null]],
        ["str2hex: a list", "str2hex", [["a"]]],
        ["str2hex: 7 bytes to a character", "str2hex", ["a", 7]],
        ["str2hex: -1 bytes to a character", "str2hex", ["a", -1]],
        ["str2hex: 1.5 bytes to a character", "str2hex", ["a", 1.5]],
        ["str2hex: bytes to a character given as text", "str2hex", ["a", "2"]],
        ["str2hex: bytes to a character that is true", "str2hex", ["a", true]],
        ["str2hex: a character that does not fit in 1 byte", "str2hex", ["a\u0100", 1]],
        ["hex2str: a number", "hex2str", [1234]],
        ["hex2str: null", "hex2str", [null]],
        ["hex2str: a list", "hex2str", [["61"]]],
        ["hex2str: 7 bytes to a character", "hex2str", ["0061", 7]],
        ["hex2str: -1 bytes to a character", "hex2str", ["0061", -1]],
        ["hex2str: 1.5 bytes to a character", "hex2str", ["0061", 1.5]],
        ["hex2str: bytes to a character given as text", "hex2str", ["0061", "2"]],
        ["hex2str: bytes to a character that is true", "hex2str", ["0061", true]],
    ] as const) {
        addRefused(name, called, args, "ERR_ARGUMENT")
    }
    for (const [name, shares] of [
        ["a share alone, not in a list", good[0]],
        ["a number", 5],
    ] as const) {
        addRefused(`newShare: instead of a list of shares, ${name}`, "newShare", [5, shares], "ERR_ARGUMENT")
    }
    addRefused("combine: instead of a list of shares, a share alone", "combine", [good[0]], "ERR_ARGUMENT")
    addRefused("combine: instead of a list of shares, null", "combine", [null], "ERR_ARGUMENT")
    addRefused("newShare: instead of a list of shares, null", "newShare", [5, null], "ERR_ARGUMENT")

    return {
        format: FORMAT,
        source: SOURCE,
        share,
        combine,
        newShare,
        extractShareComponents,
        str2hex,
        hex2str,
        refused,
    }
}
