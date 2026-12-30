import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"
import { VECTORS } from "../conformance/legacy.ts"
import { buildVectors, REFERENCES, v210 } from "./legacy-reference.ts"

// test/fixtures/legacy-vectors.json is how the platforms that cannot load
// the published packages are held to what 2.1.0 does (test/legacy.test.ts,
// test/conformance/plain.ts). So the file must be exactly what the packages
// give: every case in it is run here again, on both of them.
describe("the recorded cases of the legacy entry point", () => {
    it.each(REFERENCES)("are what $version gives", ({ published }) => {
        // As JSON, as the file holds them: a property that is absent is not
        // the same as one that is undefined.
        expect(JSON.parse(JSON.stringify(buildVectors(published)))).toStrictEqual(VECTORS)
    })

    it("are the file that scripts/legacy-vectors.ts writes", async () => {
        const file = await readFile(new URL("../fixtures/legacy-vectors.json", import.meta.url), "utf8")
        expect(file === `${JSON.stringify(buildVectors(v210), null, 1)}\n`).toBe(true)
    })
})
