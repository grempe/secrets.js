import { describe, expect, it } from "vitest"
import * as main from "../src/index.ts"
import * as legacy from "../src/legacy.ts"

// The public surface, pinned: what specification sections 6.1 and 6.3 list
// for each entry point, and nothing else.
describe("entry points", () => {
    it("the main entry exports the nine functions of section 6.1 and SecretsError", () => {
        expect(Object.keys(main).sort()).toEqual([
            "SecretsError",
            "bytesToHex",
            "bytesToShare",
            "combine",
            "hexToBytes",
            "inspect",
            "newShare",
            "normalizeShare",
            "shareToBytes",
            "split",
        ])
        expect(Object.values(main).every((value) => typeof value === "function")).toBe(true)
    })

    it("the legacy entry exports the six functions of section 6.3", () => {
        expect(Object.keys(legacy).sort()).toEqual([
            "combine",
            "extractShareComponents",
            "hex2str",
            "newShare",
            "share",
            "str2hex",
        ])
    })
})
