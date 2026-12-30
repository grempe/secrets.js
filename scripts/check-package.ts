// Checks the package that would be published.
//
//   node scripts/check-package.ts        after `npm run build`
//
// 1. It holds the built library and its documents, and nothing else: no
//    source, tests, vectors or working files.
// 2. publint finds nothing wrong with its package.json.
// 3. Are The Types Wrong finds that every entry point resolves, for types
//    and for code, as an ES module.
// 4. An application can type check against it and run it under Node.
// 5. The single-file builds export what the entry points export.
import { readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { packAndInstall } from "./consumer.ts"
import { bin, ROOT, run, same } from "./lib.ts"

const packed = packAndInstall()

// 1. One .js and one .d.ts for each source file, the two single-file builds,
// and the documents. npm adds package.json, the README and the licence
// itself.
const sources = readdirSync(`${ROOT}src`, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => name.replaceAll("\\", "/").slice(0, -".ts".length))
const expectedFiles = [
    "LICENSE",
    "README.md",
    "SECURITY.md",
    "package.json",
    "dist/secrets.min.js",
    "dist/legacy.min.js",
    ...sources.flatMap((name) => [`dist/${name}.js`, `dist/${name}.d.ts`]),
].sort()
same("The package does not hold exactly the expected files.", packed.files, expectedFiles)
console.log(`Package contents are as expected: ${packed.files.length} files`)

// 2 and 3.
run(bin("publint"), ["run", packed.tarball, "--strict"])
run(bin("attw"), [packed.tarball, "--profile", "esm-only"])

// 4.
run(bin("tsc"), ["-p", `${packed.consumer}tsconfig.json`])
const unbundled = run(process.execPath, ["app.js"], { cwd: packed.consumer, capture: true })
const app = JSON.parse(unbundled) as { main: string[]; legacy: string[] }
const source = {
    main: Object.keys(await import("../src/index.ts")).sort(),
    legacy: Object.keys(await import("../src/legacy.ts")).sort(),
}
same("The packed entry points do not export what the source does.", { main: app.main, legacy: app.legacy }, source)
console.log("An application type checks against the package and runs it")

// 5.
const single = {
    main: Object.keys(await import(pathToFileURL(`${packed.installed}dist/secrets.min.js`).href)).sort(),
    legacy: Object.keys(await import(pathToFileURL(`${packed.installed}dist/legacy.min.js`).href)).sort(),
}
same("The single-file builds do not export what the source does.", single, source)
console.log("The single-file builds export the same names")
