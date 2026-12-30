// Packs the library as `npm publish` would, and installs the result into a
// copy of test/consumer/, the stand-in application. The package checks and
// the bundler checks both work on that copy, so that what they test is what
// would be published, not the working tree.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { manifest, ROOT, run, WORK } from "./lib.ts"

export type Packed = {
    /** The packed library. */
    readonly tarball: string
    /** The files in it, sorted. */
    readonly files: readonly string[]
    /** The copy of test/consumer/ with the library in its node_modules. */
    readonly consumer: string
    /** Where the library was unpacked. */
    readonly installed: string
}

type PackReport = readonly [{ readonly filename: string; readonly files: readonly { readonly path: string }[] }]

export function packAndInstall(): Packed {
    if (!existsSync(`${ROOT}dist/index.js`)) {
        throw new Error("dist/ is missing. Run `npm run build` first.")
    }
    const packDir = `${WORK}pack/`
    const consumer = `${WORK}consumer/`
    const installed = `${consumer}node_modules/${manifest.name}/`
    for (const dir of [packDir, consumer]) rmSync(dir, { recursive: true, force: true })
    mkdirSync(packDir, { recursive: true })

    const report = JSON.parse(
        run("npm", ["pack", "--json", "--pack-destination", packDir], { capture: true }),
    ) as PackReport
    const tarball = `${packDir}${report[0].filename}`
    const files = report[0].files.map((file) => file.path).sort()

    cpSync(`${ROOT}test/consumer/`, consumer, { recursive: true })
    mkdirSync(installed, { recursive: true })
    // Every path in an npm tarball starts with "package/".
    run("tar", ["-xzf", tarball, "-C", installed, "--strip-components=1"])

    return { tarball, files, consumer, installed }
}
