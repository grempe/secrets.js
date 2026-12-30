// The portable tests in real browsers, through Vitest's browser mode and
// Playwright (specification section 9).
//
//   npm run test:browser                         all three
//   npm run test:browser -- --project=firefox    one of them
//
// The browsers are not npm packages. Install them once with
// `npx playwright install chromium firefox webkit`.
import { mkdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { playwright } from "@vitest/browser-playwright"
import { defineConfig } from "vitest/config"
import { portableTests } from "./test/suites.ts"

// Firefox keeps some bookkeeping in ~/Library/Application Support/Firefox
// whatever profile it is given. macOS 27 does not let a program started from
// a terminal touch that directory, and Playwright's Firefox then exits at
// once with "Could not find profile folder" (Playwright issue 42768). So on
// macOS it gets an empty home directory of its own. CFFIXED_USER_HOME is
// read by the system libraries Firefox uses; nothing else in the run sees it.
//
// macOS protects the folders it creates in a home directory against deletion.
// To clear the scratch space: `chmod -RN test/.work && rm -rf test/.work`.
function firefoxOnMac(): ReturnType<typeof playwright> {
    const home = fileURLToPath(new URL("./test/.work/firefox-home", import.meta.url))
    mkdirSync(home, { recursive: true })
    const env: Record<string, string> = { CFFIXED_USER_HOME: home }
    for (const [name, value] of Object.entries(process.env)) {
        if (value !== undefined) env[name] ??= value
    }
    return playwright({ launchOptions: { env } })
}

export default defineConfig({
    // Checked by test/platform.test.ts.
    define: { __PLATFORM__: JSON.stringify("browser") },
    test: {
        include: portableTests,
        browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [
                { browser: "chromium" },
                { browser: "firefox", ...(process.platform === "darwin" ? { provider: firefoxOnMac() } : {}) },
                { browser: "webkit" },
            ],
            screenshotFailures: false,
        },
    },
})
