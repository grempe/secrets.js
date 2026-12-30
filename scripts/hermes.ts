// Runs the plain conformance script under Hermes, the JavaScript engine of
// React Native (specification section 9).
//
//   node scripts/hermes.ts               runs it if Hermes is found, and says so if not
//   node scripts/hermes.ts --require     fails if Hermes is not found (CI)
//
// Hermes is found through the HERMES environment variable (the path of the
// `hermes` program), or else on the PATH. There is no current prebuilt
// program to download: the `hermes` job in .github/workflows/ci.yml shows
// how to build it from source, which takes about a minute on a fast machine.
//
// Hermes runs a single script. It has no module loader, so esbuild first
// bundles test/conformance/plain.ts, the library source and both vector
// files into one file, as Metro does for a React Native application. That
// file is run under Node as well, which shows the bundle itself is sound on
// a machine that has no Hermes.
import { spawnSync } from "node:child_process"
import { mkdirSync } from "node:fs"
import { build } from "esbuild"
import { ROOT, run, WORK } from "./lib.ts"

/** What `hermes -version` says of itself, or undefined if it does not run. */
function hermesVersion(program: string): string | undefined {
    const result = spawnSync(program, ["-version"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    if (result.error || result.status !== 0) return undefined
    // The output starts with lines about LLVM. These two name Hermes.
    const release = /Hermes release version: *(\S+)/.exec(result.stdout)?.[1] ?? "unknown"
    const bytecode = /HBC bytecode version: *(\S+)/.exec(result.stdout)?.[1] ?? "unknown"
    return `release ${release}, bytecode ${bytecode}`
}

const outfile = `${WORK}hermes/conformance.js`
mkdirSync(`${WORK}hermes`, { recursive: true })

await build({
    absWorkingDir: ROOT,
    entryPoints: ["test/conformance/plain.ts"],
    outfile,
    bundle: true,
    format: "iife",
    platform: "neutral",
    // esbuild cannot turn classes into ES5, so it refuses a `hermes` target.
    // The Hermes that React Native ships runs classes itself. ES2020 keeps
    // them and rewrites what is newer, such as static blocks.
    target: "es2020",
    logLevel: "warning",
})
console.log(`Bundled the conformance script for Hermes: ${outfile.slice(ROOT.length)}`)

console.log("\nUnder Node:")
run(process.execPath, [outfile])

const hermes = process.env["HERMES"] ?? "hermes"
const version = hermesVersion(hermes)
if (version === undefined) {
    const message = `Hermes was not found (looked for "${hermes}"). The bundle was not run under Hermes.`
    if (process.argv.includes("--require")) throw new Error(message)
    console.log(`\nSKIPPED: ${message}`)
} else {
    console.log(`\nUnder Hermes, ${version}:`)
    run(hermes, [outfile])
}
