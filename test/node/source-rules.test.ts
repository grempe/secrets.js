import { readdir, readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

// Specification section 1.1: there are no coverage exclusions. Code that no
// test can reach is removed, not marked as ignored. The same goes for the
// mutation tests.
const FORBIDDEN = /\b(?:v8|c8|istanbul|node:coverage)\s+ignore\b|\bStryker\s+(?:disable|restore)\b/i

// Specification section 6.1: the library never adds to a list of its own
// with push(), unshift() or splice(). They assign, and an assignment to an
// index the array does not have yet asks the prototypes first. It uses add()
// of src/lists.ts. This looks at the code only, not at the comments.
const ASSIGNS_TO_A_LIST = /\.(?:push|unshift|splice)\s*\(/

const SRC = new URL("../../src/", import.meta.url)

/** The text of a source file without its comments. */
function codeOf(text: string): string {
    return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "")
}

describe("the source", () => {
    it("has no comment that hides code from coverage or from mutation tests", async () => {
        const files = (await readdir(SRC, { recursive: true })).filter((name) => name.endsWith(".ts"))
        expect(files.length).toBeGreaterThan(0)
        for (const name of files) {
            const text = await readFile(new URL(name, SRC), "utf8")
            expect(FORBIDDEN.test(text), name).toBe(false)
        }
    })

    it("adds to no list with push(), unshift() or splice()", async () => {
        const files = (await readdir(SRC, { recursive: true })).filter((name) => name.endsWith(".ts"))
        expect(files).toContain("lists.ts")
        for (const name of files) {
            const text = await readFile(new URL(name, SRC), "utf8")
            expect(ASSIGNS_TO_A_LIST.test(codeOf(text)), name).toBe(false)
        }
    })

    it("would be caught if it did", () => {
        for (const line of ["used.push(memory)", "rows.push (row)", "list.unshift(x)", "list.splice(0, 0, x)"]) {
            expect(ASSIGNS_TO_A_LIST.test(codeOf(line)), line).toBe(true)
        }
        for (const line of ["// not used.push(memory)", "/* list.push(1) */", "bytes[i] = 1", "add(list, value)"]) {
            expect(ASSIGNS_TO_A_LIST.test(codeOf(line)), line).toBe(false)
        }
    })

    it("would be caught if it had one", () => {
        for (const comment of [
            "/* v8 ignore next */",
            "/* c8 ignore start */",
            "// istanbul ignore else",
            "// Stryker disable all",
        ]) {
            expect(FORBIDDEN.test(comment), comment).toBe(true)
        }
    })
})
