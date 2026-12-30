// Checks the package that would be published.
//
//   node scripts/check-package.ts        after `npm run build`
//
// 1. It holds the built library and its documents, and nothing else: no
//    source, tests, vectors or working files.
// 2. publint finds nothing wrong with its package.json.
// 3. Are The Types Wrong finds that every entry point resolves, for types
//    and for code, as an ES module.
// 4. An application can type check against it and run it under Node, and
//    gets from it what it gets from the source.
// 5. The single-file builds give the same, with one difference that is
//    known: see below.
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

// 4. What the application prints is one line of JSON: the names each entry
// point exports and the results of using them (test/consumer/report.js).
// The same report is made here from the source in the working tree.
type Report = (main: object, legacy: object) => string
const { report } = (await import(pathToFileURL(`${packed.consumer}report.js`).href)) as { report: Report }
const fromSource = report(await import("../src/index.ts"), await import("../src/legacy.ts"))

run(bin("tsc"), ["-p", `${packed.consumer}tsconfig.json`])
const unbundled = run(process.execPath, ["app.js"], { cwd: packed.consumer, capture: true })
same("The packed library does not do what the source does.", unbundled.trim(), fromSource)
console.log("An application type checks against the package, runs it, and gets what the source gives")

// 5. With one difference that is known. Each single-file build holds its
// own copy of everything, the SecretsError class too, and legacy.min.js does
// not export its copy. So an error that legacy.min.js throws is not an
// instance of the class that secrets.min.js exports. It still has the name
// "SecretsError" and its code.
const together = '"sameClass":{"main":true,"legacy":true}'
const apart = '"sameClass":{"main":true,"legacy":false}'
if (!fromSource.includes(together)) throw new Error(`The report from the source does not hold ${together}`)
const singleFile = run(process.execPath, ["single-file.js"], { cwd: packed.consumer, capture: true })
same("The single-file builds do not do what the source does.", singleFile.trim(), fromSource.replace(together, apart))
console.log("The single-file builds give the same, but for the class of an error from legacy.min.js")
