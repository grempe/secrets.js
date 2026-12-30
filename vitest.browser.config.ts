// The portable tests in real browsers, through Vitest's browser mode and
// Playwright (specification section 9).
//
//   npm run test:browser                         all three
//   npm run test:browser -- --project=firefox    one of them
//
// The browsers are not npm packages. Install them once with
// `npx playwright install chromium firefox webkit`.
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"
import { portableTests } from "./test/suites.ts"

export default defineConfig({
    // Checked by test/platform.test.ts.
    define: { __PLATFORM__: JSON.stringify("browser") },
    test: {
        include: portableTests,
        browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: "chromium" }, { browser: "firefox" }, { browser: "webkit" }],
            screenshotFailures: false,
        },
    },
})
