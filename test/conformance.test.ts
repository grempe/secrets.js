import { describe, expect, it } from "vitest"
import { EXPECTED_TOTAL, FILES, LISTS, summarize, type VectorFile } from "./conformance/vectors.ts"

// The conformance vectors load on this platform and are the ones the
// specification describes (section 5). The cases themselves are run from
// milestone M3 on.
describe("conformance vectors", () => {
    it("hold the 372 cases of the specification", () => {
        const summary = summarize()
        expect(summary.total).toBe(372)
        expect(summary.total).toBe(EXPECTED_TOTAL)
        expect(summary.lines).toEqual([
            "vectors.json: split 17, splitInvalid 20, combine 35, newShare 30, invalid 253",
            "vectors-large.json: split 1, splitInvalid 2, combine 4, newShare 0, invalid 10",
        ])
    })

    it("give every case a name that is unique in its list", () => {
        for (const { vectors } of FILES) {
            for (const list of LISTS) {
                const names = vectors[list].map((entry) => (entry as { name: unknown }).name)
                expect(names.every((name) => typeof name === "string" && name.length > 0)).toBe(true)
                expect(new Set(names).size).toBe(names.length)
            }
        }
    })

    describe("are refused when they are not the expected files", () => {
        const [small, large] = FILES
        const altered = (change: Partial<VectorFile>) => [
            { name: small.name, vectors: { ...small.vectors, ...change } },
            large,
        ]

        it("another format", () => {
            expect(() => summarize(altered({ format: "something else" }))).toThrow(/^vectors\.json: not the vectors of/)
        })

        it("another draft of the specification", () => {
            expect(() => summarize(altered({ specification: "draft 3" }))).toThrow(/^vectors\.json: not the vectors of/)
        })

        it("a list with a case missing", () => {
            const split = small.vectors.split.slice(1)
            expect(() => summarize(altered({ split }))).toThrow("vectors.json: split should have 17 cases and has 16")
        })

        it("a list that is not there", () => {
            const vectors = { ...small.vectors, combine: undefined } as unknown as VectorFile
            expect(() => summarize([{ name: small.name, vectors }, large])).toThrow(
                "vectors.json: combine should have 35 cases and has no list",
            )
        })

        it("a file left out", () => {
            expect(() => summarize([small])).toThrow("355 cases in all, and the specification has 372")
        })
    })
})
