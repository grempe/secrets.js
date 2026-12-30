// Writes test/fixtures/legacy-vectors.json: calls of the 1.x and 2.x API,
// and what the published 2.1.0 gives for each.
//
//   node scripts/legacy-vectors.ts
//
// The list of calls is in test/node/legacy-reference.ts, and nothing in it
// is random, so this writes the same file every time. A test
// (test/node/legacy-vectors.test.ts) checks that the file in the repository
// is exactly what 2.1.0 gives, and that 1.2.0 gives the same. The other
// engines then replay the file against the legacy entry point
// (test/conformance/legacy.ts).
import { writeFileSync } from "node:fs"
import { buildVectors, v120, v210 } from "../test/node/legacy-reference.ts"
import { ROOT, same } from "./lib.ts"

const vectors = buildVectors(v210)
same("1.2.0 does not give what 2.1.0 gives.", buildVectors(v120), vectors)

const file = "test/fixtures/legacy-vectors.json"
writeFileSync(`${ROOT}${file}`, `${JSON.stringify(vectors, null, 1)}\n`)
const counts = Object.entries(vectors).flatMap(([name, cases]) =>
    Array.isArray(cases) ? [`${name} ${cases.length}`] : [],
)
console.log(`Wrote ${file}: ${counts.join(", ")}`)
