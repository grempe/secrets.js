// The suite on Node, with coverage. This is the default configuration, and
// the one the mutation tests use.
//
// The same portable tests run in browsers (vitest.browser.config.ts) and in
// the Cloudflare Workers runtime (vitest.workers.config.ts).
import { defineConfig } from "vitest/config"
import { nodeOnlyTests, portableTests } from "./test/suites.ts"

export default defineConfig({
    // Checked by test/platform.test.ts.
    define: { __PLATFORM__: JSON.stringify("node") },
    test: {
        include: [...portableTests, ...nodeOnlyTests],
        coverage: {
            provider: "v8",
            // Specification section 1.1: all of src/, with no exclusions.
            include: ["src/**"],
            exclude: [],
            reporter: ["text", "html", "lcov"],
            reportsDirectory: "coverage",
            reportOnFailure: true,
            thresholds: { 100: true, perFile: true },
        },
    },
})
