import { createRequire } from "node:module"
import { describe, expect, it } from "vitest"

// The published 1.x and 2.x releases, installed under alias names
// (specification section 9). From milestone M2 the differential tests hold
// the legacy entry point to what these two do. Here it is only shown that
// they are installed, are the versions meant, and work.
const require = createRequire(import.meta.url)

type Published = {
    share(secret: string, numShares: number, threshold: number): string[]
    combine(shares: string[]): string
    newShare(id: number, shares: string[]): string
}

describe.each([
    { alias: "secrets.js-grempe-2.1.0", version: "2.1.0" },
    { alias: "secrets.js-grempe-1.2.0", version: "1.2.0" },
])("the published $version", ({ alias, version }) => {
    it(`is installed as ${alias}`, () => {
        const manifest = require(`${alias}/package.json`) as { name: string; version: string }
        expect(manifest.name).toBe("secrets.js-grempe")
        expect(manifest.version).toBe(version)
    })

    it("splits and combines a secret", () => {
        const published = require(alias) as Published
        const secret = "000102030405060708090a0b0c0d0e0f"
        const shares = published.share(secret, 5, 3)
        expect(shares).toHaveLength(5)
        expect(published.combine(shares.slice(1, 4))).toBe(secret)
        expect(published.combine([...shares.slice(3), published.newShare(9, shares)])).toBe(secret)
    })
})
