// Builds the stand-in application with webpack, Vite, esbuild and Rollup,
// each for a browser, and runs every bundle (specification section 9).
//
//   node scripts/check-bundlers.ts                 after `npm run build`
//   node scripts/check-bundlers.ts vite rollup     only the ones named
//
// The application imports the packed library by name, through its exports
// map, as an application would. Each bundle must print exactly what the
// application prints when Node runs it without a bundler.
import { readdirSync } from "node:fs"
import { nodeResolve } from "@rollup/plugin-node-resolve"
import { build as esbuild } from "esbuild"
import { rollup } from "rollup"
import { build as vite } from "vite"
import webpack from "webpack"
import { packAndInstall } from "./consumer.ts"
import { run, same } from "./lib.ts"

const { consumer } = packAndInstall()
const entry = `${consumer}app.js`
const out = (bundler: string): string => `${consumer}out/${bundler}/`

/** Each builds the application and returns the file to run. */
const bundlers: { readonly [name: string]: () => Promise<string> } = {
    async esbuild() {
        const outfile = `${out("esbuild")}app.js`
        await esbuild({
            absWorkingDir: consumer,
            entryPoints: [entry],
            outfile,
            bundle: true,
            format: "esm",
            platform: "browser",
            minify: true,
            logLevel: "warning",
        })
        return outfile
    },

    async rollup() {
        const file = `${out("rollup")}app.js`
        const bundle = await rollup({ input: entry, plugins: [nodeResolve({ browser: true })] })
        await bundle.write({ file, format: "es" })
        await bundle.close()
        return file
    },

    // A whole Vite application build, starting from index.html.
    async vite() {
        const outDir = out("vite")
        await vite({
            root: consumer,
            configFile: false,
            logLevel: "warn",
            // Vite's module preload polyfill needs a document, and the bundle
            // is run under Node, where there is none.
            build: { outDir, emptyOutDir: true, modulePreload: { polyfill: false } },
        })
        const scripts = readdirSync(`${outDir}assets`).filter((name) => name.endsWith(".js"))
        if (scripts.length !== 1) throw new Error(`Vite wrote ${scripts.length} scripts, and one was expected`)
        return `${outDir}assets/${scripts[0]}`
    },

    webpack() {
        const path = out("webpack")
        const compiler = webpack({
            context: consumer,
            entry,
            mode: "production",
            target: "web",
            output: { path, filename: "app.js" },
        })
        return new Promise((resolve, reject) => {
            compiler.run((error, stats) => {
                const problem =
                    error ?? (stats?.hasErrors() || stats?.hasWarnings() ? new Error(stats.toString()) : null)
                compiler.close((closeError) => {
                    const failure = problem ?? closeError
                    if (failure) reject(failure)
                    else resolve(`${path}app.js`)
                })
            })
        })
    },
}

const names = process.argv.slice(2)
for (const name of names) {
    if (!Object.hasOwn(bundlers, name)) throw new Error(`Unknown bundler "${name}"`)
}

const expected = run(process.execPath, [entry], { capture: true })
JSON.parse(expected)

for (const name of names.length > 0 ? names : Object.keys(bundlers)) {
    const file = await (bundlers[name] as () => Promise<string>)()
    const actual = run(process.execPath, [file], { capture: true })
    same(`The ${name} bundle does not print what the application prints unbundled.`, actual, expected)
    console.log(`${name}: built, ran, and printed the same as the unbundled application`)
}
