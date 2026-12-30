import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

// Specification sections 2.5 and 4.3: the arithmetic, the hex conversion,
// the comparisons and the decision of combine() must not branch on a value
// they work on, and must not use one as an index.
//
// No test of results can hold that rule, and counting the reads cannot
// either: a multiplication that is skipped for a word that is zero gives
// the same product and reads the same words. Only the time differs, and
// with it what the time shows, the hidden threshold for one.
//
// So this test reads the source of each function the rule covers, and
// refuses every way a program can do one thing or another: `if`, `?:`,
// `&&`, `||`, `switch`, `while`, `break`, `continue`, a comparison, a
// return that is not the function's last statement, a call of a function
// that is not on its list, and an index that is made of anything but loop
// counters, numbers, constants and the names listed as in the open.
//
// A function that needs one of these has it listed as an exception, as the
// exact code and with the reason. An exception that is no longer in the
// code is itself a failure.
//
// What this does not do. It reads text, with patterns: it is not a parser,
// and it is made to stop a shortcut that someone adds in good faith, not
// code written to get past it. The names listed as in the open are trusted
// to hold positions and lengths: where their values come from is not
// checked. And the timing test (npm run timing) is still what measures
// time.

const SRC = new URL("../../src/", import.meta.url)

type Covered = {
    readonly file: string
    /** The function. */
    readonly name: string
    /** Where the covered part ends, if it is not the whole body: the line that follows it. */
    readonly until?: string
    /** Names that may be in an index or in the bounds of a loop: positions and lengths, never values. */
    readonly open: readonly string[]
    /** What the code may call. */
    readonly calls: readonly string[]
    /** Code that breaks a rule and is allowed, each with its reason. */
    readonly exceptions: readonly (readonly [code: string, reason: string])[]
}

const COVERED: readonly Covered[] = [
    // The field arithmetic on rows, four bytes at a time.
    { file: "rows.ts", name: "double", open: [], calls: [], exceptions: [] },
    { file: "rows.ts", name: "scale", open: [], calls: ["double"], exceptions: [] },
    { file: "rows.ts", name: "mulAdd", open: ["words"], calls: ["scale"], exceptions: [] },
    { file: "rows.ts", name: "diffMul", open: ["words"], calls: ["scale"], exceptions: [] },
    { file: "rows.ts", name: "anyBit", open: ["words"], calls: [], exceptions: [] },
    // The field arithmetic of the legacy entry point, one element at a time.
    // The number of steps is the size of the field, which a share shows.
    { file: "field.ts", name: "multiply", open: ["f.top"], calls: [], exceptions: [] },
    { file: "field.ts", name: "invert", open: ["f.top"], calls: ["multiply"], exceptions: [] },
    // Hex digits.
    {
        file: "hex.ts",
        name: "hexValue",
        open: [],
        calls: [],
        exceptions: [
            [
                "Number(whole !== code)",
                "whether the code is a 32-bit integer at all, made into a mask at once: every character code is one, so it is the same for every digit",
            ],
        ],
    },
    { file: "hex.ts", name: "hexCode", open: [], calls: [], exceptions: [] },
    {
        file: "hex.ts",
        name: "toHex",
        open: ["at", "end"],
        calls: ["Math.min", "Uint8Array", "hexCode", "String.fromCharCode.apply"],
        exceptions: [
            [
                "while (at !== to) {",
                "the loop over stretches of the bytes: `at` and `to` are positions, and a `for` would need the same comparison",
            ],
        ],
    },
    {
        file: "hex.ts",
        name: "fromHex",
        open: ["at", "count"],
        calls: ["hexValue", "text.charCodeAt"],
        exceptions: [],
    },
    // Comparing bytes.
    { file: "bytes.ts", name: "differ", open: ["length"], calls: [], exceptions: [] },
    // SHA-256. The lengths are those of the message, which is not secret.
    { file: "sha256.ts", name: "turn", open: [], calls: [], exceptions: [] },
    {
        file: "sha256.ts",
        name: "writeBitLength",
        open: [],
        calls: ["view.setUint32", "Math.floor"],
        exceptions: [],
    },
    {
        file: "sha256.ts",
        name: "sha256",
        open: ["length", "size"],
        calls: [
            "Uint8Array",
            "Math.ceil",
            "padded.set",
            "DataView",
            "writeBitLength",
            "Int32Array",
            "blocks.getInt32",
            "turn",
            "words.setInt32",
            "wipe",
        ],
        exceptions: [],
    },
    // Steps 5 to 8 of combining, up to the decision. What follows it is the
    // one branch there must be: accept or refuse.
    {
        file: "index.ts",
        name: "accept",
        until: "    if (fault !== 0) {",
        open: ["k", "length"],
        calls: ["differ", "keep", "tagOf", "anyBit"],
        exceptions: [
            [
                "shown === 0 ? 0 : shown ^ threshold",
                "`shown` is the threshold a share shows, in the open on every share: only whether one is shown decides",
            ],
        ],
    },
]

const NUMBER = /\b(?:0x[0-9a-fA-F_]+|\d[\d_]*)\b/g
const NAME = /[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g
const CONSTANT = /^[A-Z][A-Z0-9_]*$/
const WORDS = /\b(?:if|else|switch|case|default|while|do|break|continue|try|catch|finally|throw|yield|await)\b/g
const LOOP = /for \(let (\w+) = ([^;]+); (\w+) (?:!==|<|>=) ([^;]+); (\w+)(?:\+\+|--| \+= \d+)\)/g
// Every run of the characters that comparisons and logic are written with.
const OPERATORS = /[<>=!&|?]+/g
const ALLOWED_OPERATORS: ReadonlySet<string> = new Set([
    "=",
    "<<",
    ">>",
    ">>>",
    "&",
    "|",
    "<<=",
    ">>=",
    ">>>=",
    "&=",
    "|=",
])
const NOT_CALLS: ReadonlySet<string> = new Set(["for", "return", "new", "typeof", "void"])

/**
 * The code without its comments, and with every text in double quotes
 * emptied. A text in backquotes is left as it is, and refused below: it can
 * hold code.
 */
function codeOf(text: string): string {
    return text
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/.*$/gm, "")
        .replace(/"[^"\n]*"/g, '""')
}

/** The body of a function that is written at the top level of a file. */
function bodyOf(source: string, name: string, until: string | undefined): string {
    const start = source.search(new RegExp(`^(?:export )?function ${name.replace("$", "\\$")}\\(`, "m"))
    if (start < 0) throw new Error(`no function ${name}`)
    const open = source.indexOf("{\n", start)
    const close = source.indexOf("\n}\n", open)
    if (open < 0 || close < 0) throw new Error(`no body of ${name}`)
    const body = source.slice(open + 2, close + 1)
    if (until === undefined) return body
    const end = body.indexOf(`${until}\n`)
    if (end < 0) throw new Error(`no line "${until}" in ${name}`)
    return body.slice(0, end)
}

/** Whether an expression is made of numbers, counters, constants and the names in the open, and nothing else. */
function isOpen(expression: string, names: ReadonlySet<string>): boolean {
    const rest = expression
        .replace(NAME, (name) => (names.has(name) || CONSTANT.test(name) ? "" : "?"))
        .replace(NUMBER, "")
    return /^[\s+\-*/()]*$/.test(rest)
}

/** What in the body of a covered function breaks the rule. Empty when nothing does. */
function problemsOf(body: string, covered: Pick<Covered, "open" | "calls" | "exceptions" | "until">): string[] {
    const problems: string[] = []
    let code = codeOf(body)
    for (const [exception] of covered.exceptions) {
        const times = code.split(exception).length - 1
        if (times !== 1) problems.push(`the exception "${exception}" is in the code ${times} times, not once`)
        code = code.split(exception).join(" 0 ")
    }

    // Loops: a counter, from and to something in the open.
    const counters = new Set<string>()
    for (const [, counter] of code.matchAll(LOOP)) counters.add(counter as string)
    const names = new Set([...counters, ...covered.open])
    for (const [loop, counter, from, compared, to, stepped] of code.matchAll(LOOP)) {
        if (compared !== counter || stepped !== counter) problems.push(`a loop that does not count one thing: ${loop}`)
        if (!isOpen(from as string, names) || !isOpen(to as string, names)) {
            problems.push(`a loop whose bounds are not in the open: ${loop}`)
        }
    }
    code = code.replace(LOOP, "for (;;)")
    if (/\bfor\b(?! \(;;\))/.test(code)) problems.push("a loop of another form than `for (let i = a; i !== b; i++)`")

    for (const [word] of code.matchAll(WORDS)) problems.push(`the word \`${word}\``)
    if (code.includes("`")) problems.push("a text in backquotes")
    for (const [operator] of code.matchAll(OPERATORS)) {
        if (!ALLOWED_OPERATORS.has(operator)) problems.push(`the operator \`${operator}\``)
    }

    // A return is the last statement, or it is a second way out.
    const returns = [...code.matchAll(/\breturn\b/g)]
    if (covered.until !== undefined && returns.length !== 0) problems.push("a return before the decision")
    if (returns.length > 1) problems.push(`${returns.length} returns`)
    const last = returns[returns.length - 1]
    if (last !== undefined && !/^return[^\n]*\n\s*$/.test(code.slice(last.index))) {
        problems.push("a return that is not the last statement")
    }

    // An index is made of counters, numbers and what is in the open.
    for (let at = code.indexOf("["); at >= 0; at = code.indexOf("[", at + 1)) {
        const end = code.indexOf("]", at)
        const index = code.slice(at + 1, end < 0 ? undefined : end)
        if (index.trim() !== "" && !isOpen(index, names)) problems.push(`the index [${index}]`)
    }

    // A call can hide any of the above.
    const calls = new Set(covered.calls)
    for (const [, name] of code.matchAll(/([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(/g)) {
        if (!NOT_CALLS.has(name as string) && !calls.has(name as string)) problems.push(`a call of ${name}()`)
    }
    return problems
}

describe("the code that must not branch on a value, or index by one", () => {
    it.each(COVERED)("$file: $name()", async ({ file, name, until, open, calls, exceptions }) => {
        const source = await readFile(new URL(file, SRC), "utf8")
        const covered = until === undefined ? { open, calls, exceptions } : { open, calls, exceptions, until }
        expect(problemsOf(bodyOf(source, name, until), covered)).toEqual([])
    })

    it("is every function of the arithmetic on rows, and the others the specification names", async () => {
        // A function added to rows.ts is covered, or this fails. The four
        // left out make and view rows, and work on lengths only.
        const rows = await readFile(new URL("rows.ts", SRC), "utf8")
        const inRows = [...rows.matchAll(/^(?:export )?function (\w+)\(/gm)].map(([, name]) => name)
        const coveredInRows = COVERED.filter(({ file }) => file === "rows.ts").map(({ name }) => name)
        expect(inRows.filter((name) => !coveredInRows.includes(name as string))).toEqual([
            "toRow",
            "zeroRow",
            "rowBytes",
        ])
        expect(COVERED.map(({ file, name }) => `${file} ${name}`)).toEqual([
            "rows.ts double",
            "rows.ts scale",
            "rows.ts mulAdd",
            "rows.ts diffMul",
            "rows.ts anyBit",
            "field.ts multiply",
            "field.ts invert",
            "hex.ts hexValue",
            "hex.ts hexCode",
            "hex.ts toHex",
            "hex.ts fromHex",
            "bytes.ts differ",
            "sha256.ts turn",
            "sha256.ts writeBitLength",
            "sha256.ts sha256",
            "index.ts accept",
        ])
        // Every exception has a reason, and there are three in all.
        const exceptions = COVERED.flatMap(({ exceptions }) => exceptions)
        expect(exceptions.length).toBe(3)
        for (const [, reason] of exceptions) expect(reason.length).toBeGreaterThan(40)
    })
})

describe("the rule itself", () => {
    const plain = { open: ["length"], calls: ["scale"], exceptions: [] }
    const of = (body: string, covered: Parameters<typeof problemsOf>[1] = plain): string[] =>
        problemsOf(`${body}\n`, covered)

    it("passes code that does the same whatever the values are", () => {
        expect(
            of(
                "    let r = 0\n    for (let i = 0; i !== length; i++) r |= (a[i] as number) ^ (b[i] as number)\n    return r",
            ),
        ).toEqual([])
        expect(
            of(
                "    for (let i = 0; i !== length; i++) out[4 * i + 1] = scale(v, m0) & 0xff\n    out[LAST] = (v >>> 3) | (v << 29)",
            ),
        ).toEqual([])
        expect(of("    // if this were code, it would branch\n    const a = b /* c ? d : e */\n    return a")).toEqual(
            [],
        )
    })

    it.each([
        ["an if", "    if (v === 0) return 0\n    return scale(v, m0)"],
        ["a conditional expression", "    return v === 0 ? 0 : scale(v, m0)"],
        ["a comparison made into a number", "    return scale(v, m0) * Number(v !== 0)"],
        ["and", "    return v && scale(v, m0)"],
        ["or", "    return v || 1"],
        ["a default for nothing", "    return v ?? 1"],
        ["not", "    return Number(!v)"],
        ["a switch", "    switch (v) {\n    }\n    return 1"],
        ["a while", "    while (v) v >>= 1\n    return v"],
        ["a break", "    for (let i = 0; i !== length; i++) {\n        break\n    }"],
        ["a continue", "    for (let i = 0; i !== length; i++) {\n        continue\n    }"],
        ["a throw", '    throw new Error("x")'],
        ["a second return", "    for (let i = 0; i !== length; i++) return 1\n    return 0"],
        ["a return that is not last", "    return 1\n    const never = 2"],
        ["an index by a value", "    return TABLE[v]"],
        ["an index by a byte that was read", "    return table[a[i]]"],
        ["a text used as a table", '    return "0123456789abcdef".charCodeAt(v)'],
        ["a call of another function", "    return shortcut(v)"],
        ["a method that picks by a value", "    return rows.at(v)"],
        ["a loop that ends on a value", "    for (let i = 0; i !== v; i++) r ^= i\n    return r"],
        ["a loop that starts at a value", "    for (let i = v; i !== length; i++) r ^= i\n    return r"],
        ["a loop that ends on a comparison with a byte", "    for (let i = 0; a[i] !== 0; i++) r ^= i\n    return r"],
        ["a loop over the entries", "    for (const word of row) r |= word\n    return r"],
        ["an arrow function", "    return row.reduce((r, word) => r | word, 0)"],
        ["a text in backquotes, which can hold code", "    return `text`.length"],
        ["a text in single quotes that hides nothing, to be safe", "    return 'a ? b : c'.length"],
    ])("refuses %s", (_name, body) => {
        expect(of(body).length).toBeGreaterThan(0)
    })

    it("takes an exception only as the exact code, and only where the code still has it once", () => {
        const allowed = { ...plain, exceptions: [["v === 0 ? 0 : scale(v, m0)", "a reason"]] as const }
        expect(of("    return v === 0 ? 0 : scale(v, m0)", allowed)).toEqual([])
        expect(of("    return v === 1 ? 0 : scale(v, m0)", allowed).length).toBeGreaterThan(0)
        expect(of("    return scale(v, m0)", allowed)).toEqual([
            'the exception "v === 0 ? 0 : scale(v, m0)" is in the code 0 times, not once',
        ])
        expect(of("    r = v === 0 ? 0 : scale(v, m0)\n    return v === 0 ? 0 : scale(v, m0)", allowed).length).toBe(1)
    })

    it("allows no return in a part that ends before the function does", () => {
        expect(of("    return r", { ...plain, until: "x" })).toEqual(["a return before the decision"])
        expect(of("    r |= 1", { ...plain, until: "x" })).toEqual([])
    })

    it("finds the body of a function, to its end or to a line of it", () => {
        const source =
            "function one(a: number[]): number {\n    return 1\n}\n\nexport function two(\n    a: number,\n): number {\n    const b = a\n    if (b) {\n        return 2\n    }\n    return 3\n}\n"
        expect(bodyOf(source, "one", undefined)).toBe("    return 1\n")
        expect(bodyOf(source, "two", undefined)).toBe(
            "    const b = a\n    if (b) {\n        return 2\n    }\n    return 3\n",
        )
        expect(bodyOf(source, "two", "    if (b) {")).toBe("    const b = a\n")
        expect(() => bodyOf(source, "three", undefined)).toThrow("no function three")
        expect(() => bodyOf(source, "two", "    if (c) {")).toThrow('no line "    if (c) {" in two')
    })
})
