import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { beforeAll, describe, expect, it } from "vitest"

// Every code sample in the README is checked here, so that the README cannot
// show something that does not work.
//
// What counts as a sample, and what is done with it:
//
// - A fenced block marked `ts` is type checked with the project's own
//   compiler settings, then run as a program by Node. `js` is run only. The
//   package's two entry points are resolved to the source. The program must
//   end without an error within the time limit, and what it prints must be
//   exactly what its `// => ` comments say, line for line.
// - A fenced block marked `bash` holds one command to a line. Every command
//   must be a form that `problemWith` knows, and the script, file or package
//   it depends on must exist. The commands are not run from here, because
//   `npm run check` would run this test again. CI runs them.
// - Inline code with a space in it is taken to be a command, and checked as
//   one. Inline code without a space is a name, and is not checked.
//
// What the README may not contain, because this file could not check it:
// `shapeProblems` lists them. So a way of writing code that is not checked
// fails, and is not passed over.

const ROOT = new URL("../../", import.meta.url)
const WORK = new URL("test/.work/readme/", ROOT)
const TSC = fileURLToPath(new URL("node_modules/.bin/tsc", ROOT))
const TIME_LIMIT = 30_000

const FENCE = /^```([^\n]*)\n([\s\S]*?)^```[ \t]*$/gm
const INLINE_CODE = /`([^`\n]+)`/g
const PACKAGE_NAME = /(["'`])secrets\.js-grempe(\/legacy)?\1/g
const EXPECTED_OUTPUT = /\/\/ => (.*)$/gm
const LANGUAGES = ["bash", "js", "ts"]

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

function commandsIn(markdown: string): string[] {
    const inBlocks = fencedBlocks(markdown)
        .filter((block) => block.lang === "bash")
        .flatMap((block) => block.code.split("\n"))
        .map((line) => line.trim())
        .filter((line) => line !== "")
    const inline = [...markdown.replace(FENCE, "").matchAll(INLINE_CODE)]
        .map((match) => (match[1] ?? "").trim())
        .filter((code) => /\s/.test(code))
    return [...inBlocks, ...inline]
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

const readme = await readFile(new URL("README.md", ROOT), "utf8")

describe("the README", () => {
    it("has no code written in a way that is not checked here", () => {
        expect(shapeProblems(readme)).toEqual([])
    })

    it("shows only commands that work in this project", async () => {
        const project = await thisProject()
        const commands = commandsIn(readme)
        expect(commands.length).toBeGreaterThan(0)
        for (const command of commands) {
            expect(problemWith(command, project), command).toBeUndefined()
        }
    })

    it("has only JavaScript and TypeScript samples that type check, run, and print what they say", async () => {
        const samples = fencedBlocks(readme).filter((block) => block.lang !== "bash")
        for (const [index, sample] of samples.entries()) {
            await runSample(sample.code, sample.lang, `readme-${index + 1}`)
        }
    }, 300_000)
})

describe("the README checks", () => {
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
        expect(shapeProblems(clean)).toEqual([])
    })

    it("refuse code written in a way that is not checked", () => {
        for (const [what, text] of [
            ["a code block is not closed", "```js\nnever closed"],
            ["a code block is not closed", "```js\nconsole.log(1)\n\n```bash\nnpm ci\n```"],
            ['a code block marked ""', "```\nnpm ci\n```"],
            ['a code block marked "sh"', "```sh\nnpm ci\n```"],
            ['a code block marked "typescript"', "```typescript\nconst one = 1\n```"],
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
