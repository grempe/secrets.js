// The conformance script for runtimes that have no test framework: Deno, Bun
// and the Hermes engine that React Native uses (specification section 9). It
// uses nothing but the language, so that it runs anywhere the library does.
//
//   node test/conformance/plain.ts
//   deno run test/conformance/plain.ts
//   bun run test/conformance/plain.ts
//   node scripts/hermes.ts              bundles it, then runs it under Hermes
//
// For now it is a stub: it loads both entry points and both vector files and
// reports what it found. It runs the vectors and a round trip from milestone
// M3 on. Any failure is an uncaught error, which every runtime turns into a
// failing exit status.
import * as main from "../../src/index.ts"
import * as legacy from "../../src/legacy.ts"
import { checkArithmetic } from "./arithmetic.ts"
import { summarize } from "./vectors.ts"

// Hermes has print() and no console.
declare const print: (line: string) => void
const say: (line: string) => void = typeof console === "undefined" ? print : (line) => console.log(line)

const error = new main.SecretsError("ERR_COMBINE_FAILED", "a check of the error class", { index: 1 })
if (!(error instanceof Error) || error.code !== "ERR_COMBINE_FAILED" || error.index !== 1 || "given" in error) {
    throw new Error("SecretsError does not work on this runtime")
}

// The field arithmetic, checked on this engine (specification section 7.1).
const arithmetic = checkArithmetic()

const summary = summarize()
say("secrets.js-grempe conformance: the arithmetic is checked; the vectors are loaded and counted, not yet run")
for (const line of arithmetic.lines) say(line)
say(`${arithmetic.total} arithmetic cases, all as expected`)
say(`main entry exports: ${Object.keys(main).sort().join(", ") || "nothing"}`)
say(`legacy entry exports: ${Object.keys(legacy).sort().join(", ") || "nothing"}`)
for (const line of summary.lines) say(line)
say(`${summary.total} vectors`)
