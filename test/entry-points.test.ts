import { describe, expect, it } from "vitest"
import * as main from "../src/index.ts"
import * as legacy from "../src/legacy.ts"

// The public surface, pinned. Specification sections 6.1 and 6.3 list what
// each entry point will export when the library is complete; a name appears
// here in the change that adds it.
describe("entry points", () => {
    it("the main entry exports SecretsError and nothing else yet", () => {
        expect(Object.keys(main).sort()).toEqual(["SecretsError"])
        expect(main.SecretsError).toBeTypeOf("function")
    })

    it("the legacy entry exports nothing yet", () => {
        expect(Object.keys(legacy)).toEqual([])
    })
})
