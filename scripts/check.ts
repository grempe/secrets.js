// Runs every check that can run on this machine, and says which could not.
//
//   npm run check             everything
//   npm run check:quick       the same without the mutation tests
//
// Node, Deno, Bun and the workflow linters are pinned in .tool-versions, and
// `mise install` installs them. mise is not required: any of them found on
// the PATH is used.
//
// A check that needs something that is not installed here (a browser, Deno,
// Bun, a linter) is reported as skipped, and does not fail the run. CI does
// not use this script: each of its jobs runs one check, on a machine that
// has what the check needs, so nothing is skipped there.
//
// The check on Hermes runs only here, never in CI. It needs a Hermes built by
// `npm run build:hermes`. Without one, the bundle is run under Node alone.
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { chromium, firefox, webkit } from "playwright"
import { bin, hermesProgram, installed, ROOT } from "./lib.ts"

type Step = {
    readonly name: string
    readonly command: readonly [program: string, ...args: string[]]
    /** Why the step cannot run here. Absent when it can. */
    readonly missing?: string | undefined
    /** Added to the result when the step ran but did less than it would in CI. */
    readonly note?: string | undefined
}

const quick = process.argv.includes("--quick")
const node = process.execPath
const vitest = bin("vitest")

const browsers = Object.entries({ chromium, firefox, webkit }).map(
    ([name, browser]): Step => ({
        name: `Tests in ${name}`,
        command: [vitest, "run", "-c", "vitest.browser.config.ts", `--project=${name}`],
        missing: existsSync(browser.executablePath()) ? undefined : `run \`npx playwright install ${name}\``,
    }),
)

const hermesFound = installed(hermesProgram(), "-version") !== undefined

const steps: readonly Step[] = [
    { name: "Lint and format", command: [bin("biome"), "check", "."] },
    {
        name: "Workflow lint (actionlint)",
        command: ["actionlint"],
        missing: installed("actionlint", "-version") === undefined ? "actionlint is not installed" : undefined,
    },
    {
        // Offline: the checks that need the GitHub API run in CI.
        name: "Workflow audit (zizmor)",
        command: ["zizmor", "--offline", "--no-progress", ".github"],
        missing: installed("zizmor") === undefined ? "zizmor is not installed" : undefined,
    },
    { name: "Type check", command: [bin("tsc"), "-p", "tsconfig.json"] },
    { name: "Build", command: [node, "scripts/build.ts"] },
    { name: "Tests on Node, 100% coverage", command: [vitest, "run", "--coverage"] },
    { name: "Tests in the Workers runtime", command: [vitest, "run", "-c", "vitest.workers.config.ts"] },
    ...browsers,
    { name: "Conformance script on Node", command: [node, "test/conformance/plain.ts"] },
    {
        name: "Conformance script on Deno",
        command: ["deno", "run", "test/conformance/plain.ts"],
        missing: installed("deno") === undefined ? "Deno is not installed" : undefined,
    },
    {
        name: "Conformance script on Bun",
        command: ["bun", "run", "test/conformance/plain.ts"],
        missing: installed("bun") === undefined ? "Bun is not installed" : undefined,
    },
    {
        name: "Conformance script on Hermes",
        command: [node, "scripts/hermes.ts", ...(hermesFound ? ["--require"] : [])],
        note: hermesFound ? undefined : "bundled and run under Node only: build Hermes with `npm run build:hermes`",
    },
    { name: "Package checks", command: [node, "scripts/check-package.ts"] },
    { name: "Bundler checks", command: [node, "scripts/check-bundlers.ts"] },
    {
        name: "Mutation tests",
        command: [bin("stryker"), "run"],
        missing: quick ? "left out by --quick" : undefined,
    },
]

const results: { name: string; result: string }[] = []
let failed = 0
let skipped = 0

for (const step of steps) {
    if (step.missing !== undefined) {
        skipped++
        results.push({ name: step.name, result: `SKIPPED (${step.missing})` })
        continue
    }
    console.log(`\n=== ${step.name} ===`)
    const [program, ...args] = step.command
    const started = Date.now()
    const { status, error } = spawnSync(program, args, { cwd: ROOT, stdio: "inherit" })
    const seconds = ((Date.now() - started) / 1000).toFixed(1)
    if (error || status !== 0) {
        failed++
        results.push({ name: step.name, result: `FAILED (${error?.message ?? `exit status ${status}`})` })
    } else {
        results.push({ name: step.name, result: `passed in ${seconds} s${step.note ? ` (${step.note})` : ""}` })
    }
}

const width = Math.max(...results.map(({ name }) => name.length))
console.log(`\n=== Summary, Node ${process.version} ===`)
for (const { name, result } of results) console.log(`${name.padEnd(width)}  ${result}`)
console.log(`\n${results.length - failed - skipped} passed, ${failed} failed, ${skipped} skipped`)
if (failed > 0) process.exitCode = 1
