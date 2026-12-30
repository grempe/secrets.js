// The portable tests inside workerd, the runtime of Cloudflare Workers,
// through Cloudflare's Vitest plugin (specification section 9).
//
//   npm run test:workers
//
// There is no Worker here, only the library: the tests import it and run
// inside the runtime, with no Node compatibility layer switched on.
import { cloudflareTest } from "@cloudflare/vitest-plugin"
import { defineConfig } from "vitest/config"
import { portableTests } from "./test/suites.ts"

export default defineConfig({
    // Checked by test/platform.test.ts.
    define: { __PLATFORM__: JSON.stringify("workers") },
    plugins: [
        cloudflareTest({
            miniflare: {
                compatibilityDate: "2026-12-01",
            },
        }),
    ],
    test: {
        include: portableTests,
    },
})
