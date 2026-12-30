import { createHash } from "node:crypto"
import { readFile } from "node:fs/promises"
import { describe, expect, it } from "vitest"

// The conformance vectors are part of the approved specification (section
// 5). They change only together with it, and then these digests change in
// the same commit. A tool that rewrites the files, or a checkout that
// changes their line endings, fails here.
const SHA256 = {
    "vectors.json": "e59b89c3ba2bd371c9d64d36bca9ed6deb8231d8ea1c1d943bc26ec385181d6d",
    "vectors-large.json": "dbe43aed7192d68e624b3222e331b2b963c2524e2cacae68c7690af3bcebd578",
}

describe("the vector files", () => {
    it.each(Object.entries(SHA256))("%s is unchanged", async (name, expected) => {
        const bytes = await readFile(new URL(`../fixtures/${name}`, import.meta.url))
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(expected)
    })
})
