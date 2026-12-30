// The conformance script for runtimes that have no test framework: Deno, Bun
// and the Hermes engine that React Native uses (specification section 9). It
// uses nothing but the language, so that it runs anywhere the library does.
//
//   node test/conformance/plain.ts
//   deno run test/conformance/plain.ts
//   bun run test/conformance/plain.ts
//   node scripts/hermes.ts              bundles it, then runs it under Hermes
//
// It runs every conformance vector of share format 3 (specification section
// 5), checks the field arithmetic, and holds the legacy entry point to what
// version 2.1.0 does, as recorded in test/fixtures/legacy-vectors.json. Any
// failure is an uncaught error, which every runtime turns into a failing
// exit status.
import * as main from "../../src/index.ts"
import * as legacy from "../../src/legacy.ts"
import { checkArithmetic } from "./arithmetic.ts"
import { runVectors } from "./cases.ts"
import { checkLegacy } from "./legacy.ts"
import { hasPlatformRandom } from "./random.ts"

// Hermes has print() and no console.
declare const print: (line: string) => void
const say: (line: string) => void = typeof console === "undefined" ? print : (line) => console.log(line)

const error = new main.SecretsError("ERR_COMBINE_FAILED", "a check of the error class", { index: 1 })
if (!(error instanceof Error) || error.code !== "ERR_COMBINE_FAILED" || error.index !== 1 || "given" in error) {
    throw new Error("SecretsError does not work on this runtime")
}

// The field arithmetic, checked on this engine (specification section 7.1).
const arithmetic = checkArithmetic()

// The legacy entry point, against the recorded cases of 2.1.0. Its share()
// is given the random bytes that 2.1.0 was given.
const recorded = checkLegacy()

// A round trip with the platform's own random bytes. Hermes by itself has no
// crypto.getRandomValues(); React Native adds one. There, share() must say so.
let roundTrip: string
if (hasPlatformRandom()) {
    const shares = legacy.share("00c0ffee", 5, 3, { bits: 10, padLength: 64 })
    const sixth = legacy.newShare(6, shares.slice(0, 3))
    if (legacy.combine([sixth, shares[4] as string, shares[3] as string]) !== "00c0ffee") {
        throw new Error("legacy: shares made here do not combine to the secret")
    }
    roundTrip = "legacy round trip with this platform's random bytes: as expected"
} else {
    let code: unknown
    try {
        legacy.share("00c0ffee", 5, 3)
    } catch (thrown) {
        code = thrown instanceof main.SecretsError ? thrown.code : thrown
    }
    if (code !== "ERR_NO_RANDOM") throw new Error("legacy: share() without a random source did not throw ERR_NO_RANDOM")
    roundTrip = "legacy round trip: this platform has no crypto.getRandomValues(), and share() throws ERR_NO_RANDOM"
}

// The vectors of share format 3: all 372 cases.
const vectors = runVectors()
if (vectors.total !== 372) throw new Error(`${vectors.total} vectors were run, and there are 372`)

// A round trip of the main entry point with the platform's own random
// bytes. Without any, split() must say so.
let mainRoundTrip: string
const secret = main.hexToBytes("00c0ffee00")
if (hasPlatformRandom()) {
    const shares = main.split(secret, { shares: 5, threshold: 3 })
    const sixth = main.newShare(6, [shares[0] as string, shares[2] as string, shares[4] as string], { labels: false })
    if (main.bytesToHex(main.combine([sixth, shares[3] as string, shares[1] as string])) !== "00c0ffee00") {
        throw new Error("shares made here do not combine to the secret")
    }
    mainRoundTrip = "round trip with this platform's random bytes: as expected"
} else {
    let code: unknown
    try {
        main.split(secret, { shares: 5, threshold: 3 })
    } catch (thrown) {
        code = thrown instanceof main.SecretsError ? thrown.code : thrown
    }
    if (code !== "ERR_NO_RANDOM") throw new Error("split() without a random source did not throw ERR_NO_RANDOM")
    mainRoundTrip = "round trip: this platform has no crypto.getRandomValues(), and split() throws ERR_NO_RANDOM"
}

say("secrets.js-grempe conformance: the vectors of share format 3, the arithmetic and the legacy entry point")
for (const line of vectors.lines) say(line)
say(`${vectors.total} vectors, all as expected`)
say(mainRoundTrip)
for (const line of arithmetic.lines) say(line)
say(`${arithmetic.total} arithmetic cases, all as expected`)
for (const line of recorded.lines) say(`legacy: ${line}`)
say(`${recorded.total} recorded cases of version 2.1.0, all as expected`)
say(roundTrip)
say(`main entry exports: ${Object.keys(main).sort().join(", ")}`)
say(`legacy entry exports: ${Object.keys(legacy).sort().join(", ")}`)
