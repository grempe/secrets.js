// Builds dist/ from src/.
//
//   node scripts/build.ts
//
// 1. tsc writes one ES module and one declaration file for each source file.
//    This is what `import "secrets.js-grempe"` gets. There is no bundler in
//    this step (specification section 9).
// 2. esbuild writes each entry point again as a single minified ES module,
//    for <script type="module"> and for content delivery networks:
//    dist/secrets.min.js and dist/legacy.min.js.
import { rmSync } from "node:fs"
import { build } from "esbuild"
import { bin, manifest, ROOT, run } from "./lib.ts"

rmSync(`${ROOT}dist`, { recursive: true, force: true })

run(bin("tsc"), ["-p", "tsconfig.build.json"])

await build({
    absWorkingDir: ROOT,
    entryPoints: { secrets: "src/index.ts", legacy: "src/legacy.ts" },
    outdir: "dist",
    outExtension: { ".js": ".min.js" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    minify: true,
    legalComments: "none",
    banner: { js: `/*! ${manifest.name} ${manifest.version} | ${manifest.license} license */` },
    logLevel: "warning",
})

console.log("Built dist/")
