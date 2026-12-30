import { expect, it } from "vitest"
import { combine, split } from "../src/index.ts"

// Each Vitest configuration says which platform it runs the tests on. This
// checks that they really are running there, so that a configuration that
// quietly fell back to Node could not pass as a browser or a Worker.
declare const __PLATFORM__: "node" | "browser" | "workers"

const userAgent = globalThis.navigator?.userAgent ?? ""

it(`runs on the platform it was configured for: ${__PLATFORM__}`, () => {
    const looksLike = {
        node: userAgent.startsWith("Node.js/") && typeof document === "undefined",
        browser: typeof document === "object" && typeof window === "object" && !userAgent.startsWith("Node.js/"),
        workers: userAgent === "Cloudflare-Workers",
    }
    expect(Object.keys(looksLike)).toContain(__PLATFORM__)
    expect(looksLike, userAgent).toEqual({ node: false, browser: false, workers: false, [__PLATFORM__]: true })
})

// The documentation tells callers to turn a secret that is text into bytes
// with TextEncoder, and back with TextDecoder. The library uses neither.
// This checks that the platform has both, and that a text comes back whole.
it("has TextEncoder and TextDecoder for a secret that is text", () => {
    const text = "correct horse battery staple, né 😀"
    const shares = split(new TextEncoder().encode(text), { shares: 5, threshold: 3 })
    expect(new TextDecoder().decode(combine(shares.slice(2)))).toBe(text)
})
