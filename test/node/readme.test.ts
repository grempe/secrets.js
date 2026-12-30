import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { beforeAll, describe, expect, it } from "vitest"
import * as mainEntry from "../../src/index.ts"
import * as legacyEntry from "../../src/legacy.ts"
import { v210 } from "./legacy-reference.ts"

// Every code sample in the documents below is checked here, so that none of
// them can show something that does not work.
//
// What counts as code, and what is done with it:
//
// - A fenced block marked `ts` is type checked with the project's own
//   compiler settings, then run as a program by Node. `js` is run only, as
//   an ES module, and `cjs` is run only, as a CommonJS module. The package's
//   two entry points are resolved to the source. The program must end
//   without an error within the time limit, and what it prints must be
//   exactly what its `// => ` comments say, line for line.
// - A fenced block marked `bash` holds one command to a line. Every command
//   must be a form that `problemWith` knows, and the script, file or package
//   it depends on must exist. The commands are not run from here, because
//   `npm run check` would run this test again. CI runs them.
// - Inline code with something between parentheses is a call. It must be
//   the name of a function and the names of its parameters, exactly as the
//   code has them: a function of either entry point, or, written with
//   `secrets.` before it, a function of the published version 2.1.0. Any
//   other call belongs in a code block, where it is run. A name followed by
//   empty parentheses is a name.
// - Other inline code with a space in it is taken to be a command, and
//   checked as one. Inline code without a space is a name, and is not
//   checked.
// - A link to a file of the repository must lead to a file that exists, and
//   a link to a heading, in the same document or in another one, to a
//   heading that exists. Links to other sites are not followed.
//
// What a document may not contain, because this file could not check it:
// `shapeProblems` lists them. So a way of writing code that is not checked
// fails, and is not passed over.

const DOCUMENTS = ["README.md", "docs/migrating-from-2.x.md", "SECURITY.md"]

const ROOT = new URL("../../", import.meta.url)
const WORK = new URL("test/.work/readme/", ROOT)
const TSC = fileURLToPath(new URL("node_modules/.bin/tsc", ROOT))
const TIME_LIMIT = 30_000

const FENCE = /^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm
const INLINE_CODE = /`([^`\n]+)`/g
const PACKAGE_NAME = /(["'`])secrets\.js-grempe(\/legacy)?\1/g
const EXPECTED_OUTPUT = /\/\/ => (.*)$/gm
const LANGUAGES = ["bash", "cjs", "js", "ts"]
// An opening parenthesis with something after it other than the closing one.
const HAS_ARGUMENTS = /\((?!\))/
const SIGNATURE = /^(secrets\.)?([A-Za-z_$][\w$]*)\(([\w$, ]*)\)$/
const LINK = /\]\(([^)\s]+)\)/g
const HEADING = /^#{1,6} +(.*)$/gm

interface Block {
    lang: string
    code: string
}

interface Project {
    name: string
    scripts: Record<string, string>
    devDependencies: Record<string, string>
    has: (file: string) => boolean
}

interface Library {
    /** What each entry point of this version exports. */
    current: readonly object[]
    /** What version 2.1.0 exports. */
    version2: object
}

function fencedBlocks(markdown: string): Block[] {
    return [...markdown.matchAll(FENCE)].map((match) => ({ lang: (match[1] ?? "").trim(), code: match[2] ?? "" }))
}

/** Everything in the document that this file would not check, or could not. */
function shapeProblems(markdown: string): string[] {
    const problems: string[] = []
    const blocks = fencedBlocks(markdown)
    const lines = markdown.split("\n")
    if (lines.filter((line) => line.startsWith("```")).length !== 2 * blocks.length) {
        problems.push("a code block is not closed")
    }
    for (const block of blocks) {
        if (!LANGUAGES.includes(block.lang)) problems.push(`a code block marked "${block.lang}"`)
    }
    const outside = markdown.replace(FENCE, "").split("\n")
    for (const line of outside) {
        if (/^[\s>]*~~~/.test(line)) problems.push(`a fence of tildes: ${line}`)
        else if (/^[\s>]+```/.test(line)) problems.push(`a fence that is indented or quoted: ${line}`)
        else if (/^(?: {4}|\t)/.test(line)) problems.push(`an indented line, which may be a code block: ${line}`)
        if (/<\s*(?:pre|code|script)\b/i.test(line)) problems.push(`code in HTML: ${line}`)
    }
    return problems
}

/** The inline code of the document, outside its code blocks. */
function inlineCode(markdown: string): string[] {
    return [...markdown.replace(FENCE, "").matchAll(INLINE_CODE)].map((match) => (match[1] ?? "").trim())
}

function commandsIn(markdown: string): string[] {
    const inBlocks = fencedBlocks(markdown)
        .filter((block) => block.lang === "bash")
        .flatMap((block) => block.code.split("\n"))
        .map((line) => line.trim())
        .filter((line) => line !== "")
    const inline = inlineCode(markdown).filter((code) => /\s/.test(code) && !HAS_ARGUMENTS.test(code))
    return [...inBlocks, ...inline]
}

function callsIn(markdown: string): string[] {
    return inlineCode(markdown).filter((code) => HAS_ARGUMENTS.test(code))
}

/** The names of a function's parameters, read from its own text. */
function parametersOf(value: unknown): string[] | undefined {
    if (typeof value !== "function") return undefined
    const list = /^(?:async\s+)?function\b[^(]*\(([^)]*)\)/.exec(Function.prototype.toString.call(value))?.[1]
    if (list === undefined) return undefined
    return list
        .split(",")
        .map((name) => name.trim())
        .filter((name) => name !== "")
}

/** Why the call is not one the code has, or `undefined` if it is. */
function problemWithCall(call: string, library: Library): string | undefined {
    const match = SIGNATURE.exec(call)
    if (match === null) {
        return "a call in inline code must be a function's name and its parameters' names; any other belongs in a code block"
    }
    const [, old, name = "", list = ""] = match
    const given = list.split(",").map((parameter) => parameter.trim())
    const known = (old === undefined ? library.current : [library.version2])
        .map((exported) =>
            Object.hasOwn(exported, name) ? parametersOf((exported as Record<string, unknown>)[name]) : undefined,
        )
        .filter((parameters) => parameters !== undefined)
    if (known.length === 0) {
        return old === undefined ? `no entry point has a function ${name}` : `version 2.1.0 has no function ${name}`
    }
    if (known.some((parameters) => parameters.join(", ") === given.join(", "))) return undefined
    return `the parameters of ${name} are ${known.map((parameters) => `(${parameters.join(", ")})`).join(" or ")}`
}

/** The anchors GitHub gives the headings of a document. */
function anchorsOf(markdown: string): string[] {
    return [...markdown.replace(FENCE, "").matchAll(HEADING)].map((match) =>
        (match[1] ?? "")
            .trim()
            .toLowerCase()
            .replace(/[^\p{L}\p{N}\s_-]/gu, "")
            .replace(/\s/g, "-"),
    )
}

/**
 * The links of a document that lead nowhere. `read` gives the text of a file
 * of the repository, or `undefined` if there is none; a folder has the text "".
 */
function linkProblems(markdown: string, path: string, read: (path: string) => string | undefined): string[] {
    const problems: string[] = []
    const folder = new URL(path, "file:///")
    for (const match of markdown.replace(FENCE, "").matchAll(LINK)) {
        const target = match[1] ?? ""
        if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue
        const [file = "", anchor] = target.split("#")
        const where = file === "" ? path : decodeURIComponent(new URL(file, folder).pathname.slice(1))
        const text = file === "" ? markdown : read(where)
        if (text === undefined) problems.push(`${target}: there is no ${where}`)
        else if (anchor !== undefined && !anchorsOf(text).includes(anchor)) {
            problems.push(`${target}: ${where} has no heading with that anchor`)
        }
    }
    return problems
}

/** Why the command would not work in this project, or `undefined` if it would. */
function problemWith(command: string, project: Project): string | undefined {
    const script = /^npm run ([\w:-]+)$/.exec(command)?.[1] ?? (command === "npm test" ? "test" : undefined)
    if (script !== undefined) {
        return project.scripts[script] === undefined ? `package.json has no script "${script}"` : undefined
    }
    if (command === "npm ci") {
        return project.has("package-lock.json") ? undefined : "there is no package-lock.json"
    }
    if (command === "mise install") {
        return project.has(".tool-versions") ? undefined : "there is no .tool-versions"
    }
    if (command === "npx playwright install" || command === "npx playwright install --with-deps") {
        return project.devDependencies["playwright"] === undefined ? "playwright is not installed here" : undefined
    }
    if (command.startsWith("npm install ")) {
        return command === `npm install ${project.name}` ? undefined : `the package is named ${project.name}`
    }
    return "this test does not know how to check it"
}

/** The sample with the package's name replaced by the path of its source, as seen from the work folder. */
function resolved(code: string): string {
    return code.replaceAll(PACKAGE_NAME, (_all, quote: string, legacy?: string) => {
        return `${quote}../../../src/${legacy === undefined ? "index" : "legacy"}.ts${quote}`
    })
}

function failure(error: unknown): string {
    const { stdout, stderr, message } = error as { stdout?: string; stderr?: string; message: string }
    return [message, stdout, stderr].filter((part) => part !== undefined && part !== "").join("\n")
}

/**
 * Type checks a `ts` sample, runs the sample as a program, and compares what
 * it prints with its `// => ` comments. Returns what it printed. Throws if
 * any of that fails.
 */
async function runSample(code: string, lang: string, name: string, timeLimit = TIME_LIMIT): Promise<string> {
    if (/\bprocess\s*\.\s*exit\b/.test(code)) {
        throw new Error("a sample must not call process.exit(), which would hide what follows it")
    }
    if (!["cjs", "js", "ts"].includes(lang)) throw new Error(`a sample marked "${lang}" cannot be run`)
    const file = new URL(`${name}.${lang}`, WORK)
    await writeFile(file, resolved(code))
    if (lang === "ts") {
        const settings = new URL(`${name}.tsconfig.json`, WORK)
        await writeFile(
            settings,
            JSON.stringify({
                extends: "../../../tsconfig.base.json",
                compilerOptions: {
                    noEmit: true,
                    types: ["node"],
                    skipLibCheck: true,
                    // A sample may name a result only to show it.
                    noUnusedLocals: false,
                    noUnusedParameters: false,
                },
                files: [`./${name}.ts`],
            }),
        )
        try {
            execFileSync(TSC, ["-p", fileURLToPath(settings)], { encoding: "utf8", stdio: "pipe", timeout: timeLimit })
        } catch (error) {
            throw new Error(`the sample does not type check:\n${failure(error)}`)
        }
    }
    let printed: string
    try {
        printed = execFileSync(process.execPath, [fileURLToPath(file)], {
            encoding: "utf8",
            stdio: "pipe",
            timeout: timeLimit,
        })
    } catch (error) {
        throw new Error(`the sample fails, or does not end in time:\n${failure(error)}`)
    }
    const expected = [...code.matchAll(EXPECTED_OUTPUT)].map((match) => match[1] ?? "")
    const actual = printed === "" ? [] : printed.replace(/\n$/, "").split("\n")
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
        throw new Error(
            `the sample prints ${JSON.stringify(actual)}, and its "// => " comments say ${JSON.stringify(expected)}`,
        )
    }
    return printed
}

async function thisProject(): Promise<Project> {
    const manifest = JSON.parse(await readFile(new URL("package.json", ROOT), "utf8")) as Omit<Project, "has">
    return { ...manifest, has: (file) => existsSync(new URL(file, ROOT)) }
}

beforeAll(async () => {
    await rm(WORK, { recursive: true, force: true })
    await mkdir(WORK, { recursive: true })
})

const thisLibrary: Library = { current: [mainEntry, legacyEntry], version2: v210 }

/** The text of a file or folder of the repository, for `linkProblems`. */
function fileOfRepository(path: string): string | undefined {
    const url = new URL(path, ROOT)
    if (!existsSync(url)) return undefined
    return /\.md$/.test(path) ? readFileSync(url, "utf8") : ""
}

describe.each(DOCUMENTS)("%s", (path) => {
    const text = readFileSync(new URL(path, ROOT), "utf8")
    const name = (/([\w-]+)\.[\w.]*md$/.exec(path)?.[1] ?? "").toLowerCase()

    it("has no code written in a way that is not checked here", () => {
        expect(shapeProblems(text)).toEqual([])
    })

    it("shows only commands that work in this project", async () => {
        const project = await thisProject()
        for (const command of commandsIn(text)) {
            expect(problemWith(command, project), command).toBeUndefined()
        }
    })

    it("names the parameters of a function as the code has them", () => {
        for (const call of callsIn(text)) {
            expect(problemWithCall(call, thisLibrary), call).toBeUndefined()
        }
    })

    it("has only links that lead to a file and a heading that exist", () => {
        expect(linkProblems(text, path, fileOfRepository)).toEqual([])
    })

    it("has only JavaScript and TypeScript samples that type check, run, and print what they say", async () => {
        const samples = fencedBlocks(text).filter((block) => block.lang !== "bash")
        for (const [index, sample] of samples.entries()) {
            await runSample(sample.code, sample.lang, `${name}-${index + 1}`)
        }
    }, 600_000)
})

describe("the documents", () => {
    it("are the three that are checked, and the README shows commands and samples", async () => {
        expect(DOCUMENTS).toEqual(["README.md", "docs/migrating-from-2.x.md", "SECURITY.md"])
        const readme = await readFile(new URL("README.md", ROOT), "utf8")
        expect(commandsIn(readme).length).toBeGreaterThan(0)
        expect(fencedBlocks(readme).filter((block) => block.lang === "ts").length).toBeGreaterThan(0)
    })
})

describe("the checks of the documents", () => {
    const project: Project = {
        name: "example",
        scripts: { test: "x", "check:all": "x" },
        devDependencies: { playwright: "1" },
        has: (file) => file === "package-lock.json" || file === ".tool-versions",
    }
    const nothing: Project = { name: "example", scripts: {}, devDependencies: {}, has: () => false }
    const clean = [
        "Run `npm run check:all`, not `split`.",
        "",
        "```bash",
        "npm ci",
        "",
        "  mise install",
        "```",
        "",
        "```ts",
        "const one: number = 1",
        "```",
        "",
        "- A list item, with `HERMES=/x npm run nope` and `node scripts/nope.ts` in it.",
        "  Its second line is indented by two spaces.",
        "- Calls: `split(secret, options)`, `secrets.init(bits, rngType)` and `x + f(1, 2)`, but not `init()`.",
    ].join("\n")

    it("find every code block and every command", () => {
        expect(fencedBlocks(clean)).toEqual([
            { lang: "bash", code: "npm ci\n\n  mise install\n" },
            { lang: "ts", code: "const one: number = 1\n" },
        ])
        expect(commandsIn(clean)).toEqual([
            "npm ci",
            "mise install",
            "npm run check:all",
            "HERMES=/x npm run nope",
            "node scripts/nope.ts",
        ])
        expect(callsIn(clean)).toEqual(["split(secret, options)", "secrets.init(bits, rngType)", "x + f(1, 2)"])
        expect(shapeProblems(clean)).toEqual([])
    })

    it("refuse code written in a way that is not checked", () => {
        for (const [what, text] of [
            ["a code block is not closed", "```js\nnever closed"],
            ["a code block is not closed", "```js\nconsole.log(1)\n\n```bash\nnpm ci\n```"],
            ['a code block marked ""', "```\nnpm ci\n```"],
            ['a code block marked "sh"', "```sh\nnpm ci\n```"],
            ['a code block marked "typescript"', "```typescript\nconst one = 1\n```"],
            ['a code block marked "text"', "```text\nnpm ci\n```"],
            ["a fence of tildes", "~~~ts\nthrow new Error()\n~~~"],
            ["a fence that is indented or quoted", "1. A step:\n\n   ```bash\n   npm run nope\n   ```"],
            ["a fence that is indented or quoted", "> ```bash\n> npm run nope\n> ```"],
            ["an indented line", "Text.\n\n    npm run nope\n"],
            ["an indented line", "Text.\n\n\tnpm run nope\n"],
            ["code in HTML", "<pre><code>npm run nope</code></pre>"],
        ] as const) {
            const found = shapeProblems(`${clean}\n\n${text}`)
            expect(
                found.some((problem) => problem.startsWith(what)),
                `${what}: ${JSON.stringify(found)}`,
            ).toBe(true)
        }
    })

    it("accept the commands that work", () => {
        for (const command of [
            "npm test",
            "npm run check:all",
            "npm ci",
            "mise install",
            "npx playwright install",
            "npx playwright install --with-deps",
            "npm install example",
        ]) {
            expect(problemWith(command, project), command).toBeUndefined()
        }
    })

    it("refuse a command that would not work, or that is not known", () => {
        for (const command of [
            "npm test",
            "npm run check:all",
            "npm ci",
            "mise install",
            "npx playwright install",
            "npm install another-package",
        ]) {
            expect(problemWith(command, nothing), command).toBeTypeOf("string")
        }
        for (const command of [
            "npm run missing",
            "npm run test && rm -rf .",
            "npm publish",
            "npx cowsay",
            "mise use",
            "node scripts/nope.ts",
            "deno run nope.ts",
            "HERMES=/x npm run test",
            "split(secret, { shares: 5, threshold: 3 })",
        ]) {
            expect(problemWith(command, project), command).toBeTypeOf("string")
        }
    })

    it("accept a call that names a function's parameters as the code has them", () => {
        for (const call of [
            "split(secret, options)",
            "combine(shares)",
            "newShare(id, shares, options)",
            "newShare(id, shares)",
            "share(secretHex, numShares, threshold, options)",
            "hex2str(hex, bytesPerChar)",
            "secrets.share(secret, numShares, threshold, padLength)",
            "secrets.init(bits, rngType)",
            "secrets.hex2str(str, bytesPerChar)",
            "secrets.combine( shares, at )",
        ]) {
            expect(problemWithCall(call, thisLibrary), call).toBeUndefined()
        }
    })

    it("refuse a call that the code does not have, or has with other parameters", () => {
        for (const [call, why] of [
            ["split(secret)", "the parameters of split are (secret, options)"],
            ["split(options, secret)", "the parameters of split are (secret, options)"],
            ["split(secret, opts)", "the parameters of split are (secret, options)"],
            ["newShare(id)", "the parameters of newShare are (id, shares, options) or (id, shares)"],
            ["share(secret, numShares, threshold, padLength)", "the parameters of share are"],
            ["init(bits, rngType)", "no entry point has a function init"],
            ["SecretsError(code, message)", "no entry point has a function SecretsError"],
            ["toString(radix)", "no entry point has a function toString"],
            ["secrets.split(secret, options)", "version 2.1.0 has no function split"],
            ["secrets.share(secretHex, numShares, threshold, options)", "the parameters of share are"],
            ["secrets.hasOwnProperty(name)", "version 2.1.0 has no function hasOwnProperty"],
            ["split(secret, { shares: 5, threshold: 3 })", "belongs in a code block"],
            ['"" + combine(shares)', "belongs in a code block"],
            ["combine(shares).length", "belongs in a code block"],
            ["hex2str(combine(shares))", "belongs in a code block"],
            ["legacy.combine(shares)", "belongs in a code block"],
            ["combine(", "belongs in a code block"],
        ] as const) {
            expect(problemWithCall(call, thisLibrary), call).toContain(why)
        }
    })

    it("read the parameters of a function from its text", () => {
        expect(
            parametersOf(function named(first: number, second: number) {
                return first + second
            }),
        ).toEqual(["first", "second"])
        expect(parametersOf(v210.getConfig)).toEqual([])
        expect(parametersOf(mainEntry.split)).toEqual(["secret", "options"])
        expect(parametersOf(() => {})).toBeUndefined()
        expect(parametersOf(class {})).toBeUndefined()
        expect(parametersOf((one: number) => one)).toBeUndefined()
        expect(parametersOf("split")).toBeUndefined()
    })

    it("find the links that lead nowhere", () => {
        const other = "# Other\n\n## 7. What is, and is not, `protected`\n"
        const read = (path: string): string | undefined =>
            ({ "docs/other.md": other, LICENSE: "", "test/fixtures": "" })[path]
        const document = [
            "# A title",
            "## The same-work rule: `combine`",
            "[a](#a-title) [b](#the-same-work-rule-combine) [c](other.md) [d](other.md#7-what-is-and-is-not-protected)",
            "[e](../LICENSE) [f](../test/fixtures) [g](https://example.com/nothing#none) [h](mailto:nobody@example.com)",
            "```ts",
            "// [not a link](nowhere.md)",
            "```",
        ].join("\n")
        expect(linkProblems(document, "docs/guide.md", read)).toEqual([])
        expect(
            linkProblems(
                "[a](#none) [b](other.md) [c](docs/other.md#other) [d](docs/other.md#7) [e](../x)",
                "README.md",
                read,
            ),
        ).toEqual([
            "#none: README.md has no heading with that anchor",
            "other.md: there is no other.md",
            "docs/other.md#7: docs/other.md has no heading with that anchor",
            "../x: there is no x",
        ])
    })

    it("resolve the package's name to its source, however it is imported", () => {
        expect(resolved('import { a } from "secrets.js-grempe"')).toBe('import { a } from "../../../src/index.ts"')
        expect(resolved("import 'secrets.js-grempe/legacy'")).toBe("import '../../../src/legacy.ts'")
        expect(resolved("await import(`secrets.js-grempe`)")).toBe("await import(`../../../src/index.ts`)")
        expect(resolved('import x from "secrets.js-grempe-other"')).toBe('import x from "secrets.js-grempe-other"')
    })

    it("run a sample against the source of both entry points", async () => {
        const main =
            'import { SecretsError } from "secrets.js-grempe"\nconsole.log(typeof SecretsError) // => function\n'
        expect(await runSample(main, "ts", "self-main")).toBe("function\n")
        const legacy =
            "const legacy: object = await import('secrets.js-grempe/legacy')\nconsole.log(typeof legacy)\n// => object\n"
        expect(await runSample(legacy, "ts", "self-legacy")).toBe("object\n")
        expect(await runSample("console.log(1 + 1) // => 2\nconsole.log('a b')\n// => a b\n", "js", "self-js")).toBe(
            "2\na b\n",
        )
        expect(await runSample("const unused: number = 1\n", "ts", "self-silent")).toBe("")
        const common =
            'const { split } = require("secrets.js-grempe")\nconsole.log(typeof split, typeof module)\n// => function object\n'
        expect(await runSample(common, "cjs", "self-cjs")).toBe("function object\n")
    }, 60_000)

    it("fail a sample that does not run, does not type check, or does not print what it says", async () => {
        for (const [name, lang, code, why] of [
            ["throws", "js", 'throw new Error("no")\n', "fails"],
            ["rejects", "js", 'await Promise.reject(new Error("no"))\n', "fails"],
            ["syntax", "js", "const = 1\n", "fails"],
            ["import", "js", 'import "no-such-package"\n', "fails"],
            ["export", "js", 'import { split } from "secrets.js-grempe"\nsplit()\n', "fails"],
            ["type", "ts", 'const n: number = "text"\n', "type check"],
            ["type-import", "ts", 'import type { NoSuchType } from "secrets.js-grempe"\n', "type check"],
            [
                "argument",
                "ts",
                'import { SecretsError } from "secrets.js-grempe"\nnew SecretsError("ERR_NOT_A_CODE", "x")\n',
                "type check",
            ],
            ["wrong-output", "js", "console.log(1 + 1) // => 3\n", "prints"],
            ["undeclared-output", "js", "console.log(1 + 1)\n", "prints"],
            ["missing-output", "js", "// => 2\n", "prints"],
            ["exit", "js", "process.exit(0)\nthrow new Error()\n", "process.exit"],
            ["require-in-a-module", "js", 'require("secrets.js-grempe")\n', "fails"],
            ["import-in-commonjs", "cjs", 'import { split } from "secrets.js-grempe"\nsplit()\n', "fails"],
            ["bash", "bash", "npm ci\n", "cannot be run"],
        ] as const) {
            await expect(runSample(code, lang, `self-${name}`), name).rejects.toThrow(why)
        }
    }, 120_000)

    it("fail a sample that never ends, and do not wait for it", async () => {
        const started = Date.now()
        await expect(runSample("setInterval(() => {}, 1000)\n", "js", "self-hangs", 1_000)).rejects.toThrow("in time")
        expect(Date.now() - started).toBeLessThan(10_000)
    }, 30_000)
})
