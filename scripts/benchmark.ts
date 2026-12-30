// Times split() and combine() at the sizes of the table in section 7.1 of
// docs/specification.md, so that the table can be compared with this
// machine and this engine.
//
//   npm run benchmark
//   deno run scripts/benchmark.ts
//   bun run scripts/benchmark.ts
//
// It uses nothing that only Node has. The whole run takes about a minute.
// Each figure is the median of repeated calls: at least 3, and as many as
// fit in 0.3 s, up to 2,000; one call when a call takes more than 2 s.
import { combine, split } from "../src/index.ts"

function median(call: () => void): number {
    const runs: number[] = []
    let total = 0
    for (;;) {
        const start = performance.now()
        call()
        const ms = performance.now() - start
        runs.push(ms)
        total += ms
        if (ms > 2000 || runs.length >= 2000 || (runs.length >= 3 && total > 300)) break
    }
    runs.sort((a, b) => a - b)
    return runs[runs.length >> 1] as number
}

function shown(ms: number): string {
    if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`
    if (ms >= 10) return `${ms.toFixed(1)} ms`
    return `${ms.toFixed(3)} ms`
}

function same(a: Uint8Array, b: Uint8Array): boolean {
    return a.length === b.length && a.every((byte, i) => byte === b[i])
}

// [bytes of secret, its name, threshold, shares], as in the table.
const ROWS: readonly (readonly [bytes: number, name: string, threshold: number, shares: number])[] = [
    [32, "32 bytes", 3, 5],
    [32, "32 bytes", 10, 20],
    [32, "32 bytes", 128, 255],
    [1024, "1 KiB", 50, 100],
    [65_520, "65,520 bytes", 3, 5],
    [65_520, "65,520 bytes", 50, 100],
    [65_520, "65,520 bytes", 128, 255],
    [65_520, "65,520 bytes", 255, 255],
]

console.log("| Secret | Shares | Split | Combine, from the threshold | Combine, from all |")
console.log("|---|---|---|---|---|")
for (const [bytes, name, threshold, shares] of ROWS) {
    const secret = new Uint8Array(bytes)
    // crypto.getRandomValues() gives at most 65,536 bytes a call.
    crypto.getRandomValues(secret)
    const options = { shares, threshold }
    const made = split(secret, options)
    const enough = made.slice(0, threshold)
    if (!same(combine(enough), secret) || !same(combine(made), secret)) {
        throw new Error(`a wrong result at ${name}, ${threshold} of ${shares}`)
    }
    const splitting = median(() => split(secret, options))
    const fromThreshold = median(() => combine(enough))
    const fromAll = shares === threshold ? fromThreshold : median(() => combine(made))
    console.log(
        `| ${name} | ${threshold} of ${shares} | ${shown(splitting)} | ${shown(fromThreshold)} | ${shown(fromAll)} |`,
    )
}
