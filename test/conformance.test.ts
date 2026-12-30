import { describe, expect, it } from "vitest"
import { SecretsError, type SecretsErrorCode, type SecretsErrorDetails } from "../src/index.ts"
import { refused, runList, runVectors } from "./conformance/cases.ts"
import { EXPECTED_TOTAL, FILES, LISTS, summarize, type VectorFile } from "./conformance/vectors.ts"

// Every case of specification section 5, run against the main entry point
// on this platform. A case that is not as its vector says throws, with the
// file, the list and the name of the case.
describe("the main entry point", () => {
    it("does what each of the 372 conformance vectors says", { timeout: 120_000 }, () => {
        expect(runVectors()).toEqual({
            total: 372,
            lines: [
                "vectors.json: split 17, splitInvalid 20, combine 35, newShare 30, invalid 253",
                "vectors-large.json: split 1, splitInvalid 2, combine 4, newShare 0, invalid 10",
            ],
        })
    })

    it("is not passed by a list that was not run", () => {
        expect(runList(FILES[1], "newShare")).toBe(0)
        expect(runList(FILES[0], "splitInvalid")).toBe(20)
    })
})

// The check of a refusal must itself fail when the library does not do what
// a vector says.
describe("the check of a case that must be refused", () => {
    const throwing = (code: SecretsErrorCode, details?: SecretsErrorDetails) => () => {
        throw new SecretsError(code, "m", details)
    }

    it("passes for the code and the details the vector gives", () => {
        refused("here", { error: "ERR_ARGUMENT" }, throwing("ERR_ARGUMENT"))
        refused("here", { error: "ERR_SHARE_FORMAT", index: 0 }, throwing("ERR_SHARE_FORMAT", { index: 0 }))
        refused(
            "here",
            { error: "ERR_TOO_FEW_SHARES", needed: 3, given: 2 },
            throwing("ERR_TOO_FEW_SHARES", { needed: 3, given: 2 }),
        )
    })

    it.each([
        ["nothing is thrown", {}, () => 1, "here: nothing was thrown, and ERR_ARGUMENT was expected"],
        [
            "something else is thrown",
            {},
            () => {
                throw new TypeError("no")
            },
            "here: what was thrown is not a SecretsError: TypeError: no",
        ],
        [
            "the code is another",
            {},
            throwing("ERR_SHARE_FORMAT"),
            "here: ERR_SHARE_FORMAT was thrown, and ERR_ARGUMENT",
        ],
        ["index is missing", { index: 1 }, throwing("ERR_ARGUMENT"), "here: the error has no index"],
        ["index is another", { index: 1 }, throwing("ERR_ARGUMENT", { index: 2 }), "here: the error's index is 2"],
        [
            "index should not be there",
            {},
            throwing("ERR_ARGUMENT", { index: 0 }),
            "here: the error has index, and should",
        ],
        ["needed is missing", { needed: 3 }, throwing("ERR_ARGUMENT"), "here: the error has no needed"],
        ["needed should not be there", {}, throwing("ERR_ARGUMENT", { needed: 3 }), "here: the error has needed, and"],
        ["given is another", { given: 1 }, throwing("ERR_ARGUMENT", { given: 2 }), "here: the error's given is 2"],
        [
            "given should not be there",
            {},
            throwing("ERR_ARGUMENT", { given: 1 }),
            "here: the error has given, and should",
        ],
    ])("fails when %s", (_, details, fn, message) => {
        expect(() => refused("here", { error: "ERR_ARGUMENT", ...details }, fn)).toThrow(message)
    })
})

// The conformance vectors load on this platform and are the ones the
// specification describes (section 5).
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
