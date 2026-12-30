import { expect, it } from "vitest"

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
