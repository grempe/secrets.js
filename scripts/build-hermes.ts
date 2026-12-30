// Builds Hermes, the JavaScript engine of React Native, for the conformance
// check on Hermes (specification section 9).
//
//   npm run build:hermes
//
// There is no current prebuilt `hermes` program to install. The last release
// that had one is v0.13.0 of August 2024, which cannot run classes, and the
// npm package `hermes-compiler` holds only the compiler, which cannot run
// code. So this fetches the source of the Hermes that React Native ships, at
// a pinned commit, and compiles it.
//
// It needs git, CMake and a C++ compiler, and uses Ninja if it is installed.
// The source is about 240 MB. Compiling takes under a minute on a fast laptop
// and ten minutes on a CI machine, which is why CI does not run this check:
// run it here before a release, and after a change to the source.
//
// The result is test/.work/hermes/build/bin/hermes. `npm run check` and
// `npm run conformance:hermes` use it when it is there. To use another
// Hermes, set the HERMES environment variable to its `hermes` program.
import { existsSync, mkdirSync } from "node:fs"
import { HERMES_BUILD, installed, run, WORK } from "./lib.ts"

// The Hermes of React Native 0.89: the npm package hermes-compiler
// 260318099.0.9, tag hermes-v260318099.0.9 of github.com/meta/hermes.
const COMMIT = "68272abc6b3079246c1972be443f595be07dde08"

const source = `${WORK}hermes/src`
const build = `${WORK}hermes/build`

function checkedOut(): string | undefined {
    // Without its own .git, git would answer for the repository around it.
    if (!existsSync(`${source}/.git`)) return undefined
    return run("git", ["-C", source, "rev-parse", "HEAD"], { capture: true }).trim()
}

if (checkedOut() === COMMIT) {
    console.log(`The Hermes source is already at ${COMMIT}.`)
} else {
    console.log(`Fetching the Hermes source at ${COMMIT}.`)
    mkdirSync(source, { recursive: true })
    run("git", ["init", "--quiet", source])
    run("git", ["-C", source, "fetch", "--quiet", "--depth", "1", "https://github.com/meta/hermes.git", COMMIT])
    run("git", ["-C", source, "-c", "advice.detachedHead=false", "checkout", "--quiet", "FETCH_HEAD"])
    if (checkedOut() !== COMMIT) throw new Error(`The Hermes source is not at ${COMMIT} after the fetch.`)
}

console.log("\nCompiling Hermes.")
const generator = installed("ninja") === undefined ? [] : ["-G", "Ninja"]
run("cmake", ["-S", source, "-B", build, ...generator, "-DCMAKE_BUILD_TYPE=Release"])
run("cmake", ["--build", build, "--target", "hermes", "--parallel"])

run(HERMES_BUILD, ["-version"])
console.log(`\nBuilt ${HERMES_BUILD}`)
