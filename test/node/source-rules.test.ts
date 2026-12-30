import { readdir, readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

// Specification section 1.1: there are no coverage exclusions. Code that no
// test can reach is removed, not marked as ignored. The same goes for the
// mutation tests.
const FORBIDDEN = /\b(?:v8|c8|istanbul|node:coverage)\s+ignore\b|\bStryker\s+(?:disable|restore)\b/i

const SRC = new URL("../../src/", import.meta.url)

describe("the source", () => {
    it("has no comment that hides code from coverage or from mutation tests", async () => {
        const files = (await readdir(SRC, { recursive: true })).filter((name) => name.endsWith(".ts"))
        expect(files.length).toBeGreaterThan(0)
        for (const name of files) {
            const text = await readFile(new URL(name, SRC), "utf8")
            expect(FORBIDDEN.test(text), name).toBe(false)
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
