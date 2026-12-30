import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

// The conformance vectors are part of the approved specification (section
// 5). They change only together with it, and then these digests change in
// the same commit. A tool that rewrites the files, or a checkout that
// changes their line endings, fails here.
const SHA256 = {
    "vectors.json": "f3f25ae7b9b3e8e95304fa5ebb689f7b374f5c23d2910746b5aedc9fd513a751",
    "vectors-large.json": "a775dca9643798b982578e9f6e01fcbdabf8621ecc16572346af51be011adf90",
}

describe("the vector files", () => {
    it.each(Object.entries(SHA256))("%s is unchanged", async (name, expected) => {
        const bytes = await readFile(new URL(`../fixtures/${name}`, import.meta.url))
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(expected)
    })
})
