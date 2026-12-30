// What the scripts in this directory share.
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

/** The repository root, with a trailing slash. */
export const ROOT: string = fileURLToPath(new URL("../", import.meta.url))

/** Scratch space for the checks. Ignored by git, and safe to delete. */
export const WORK: string = `${ROOT}test/.work/`

export type Manifest = { readonly name: string; readonly version: string; readonly license: string }

export const manifest: Manifest = JSON.parse(readFileSync(`${ROOT}package.json`, "utf8")) as Manifest

/** The path of a program installed by a development dependency. */
export function bin(name: string): string {
    return `${ROOT}node_modules/.bin/${name}`
}

export type RunOptions = { readonly cwd?: string; readonly capture?: boolean }

/**
 * Runs a program and waits for it. Throws if it cannot be started or exits
 * with a failing status. Returns what it wrote to standard output when
 * `capture` is set, and an empty string otherwise.
 */
export function run(command: string, args: readonly string[], options: RunOptions = {}): string {
    const result = spawnSync(command, args, {
        cwd: options.cwd ?? ROOT,
        encoding: "utf8",
        stdio: ["ignore", options.capture ? "pipe" : "inherit", "inherit"],
        // The largest thing captured is a bundle's one line of output.
        maxBuffer: 64 * 1024 * 1024,
    })
    if (result.error) throw result.error
    if (result.status !== 0) {
        throw new Error(`${command} ${args.join(" ")}: exit status ${result.status ?? result.signal}`)
    }
    return options.capture ? result.stdout : ""
}

/** Whether a program is on the PATH and answers when asked for its version. */
export function installed(command: string, versionFlag: string = "--version"): string | undefined {
    const result = spawnSync(command, [versionFlag], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    if (result.error || result.status !== 0) return undefined
    return result.stdout.trim().split("\n")[0] ?? ""
}

/** Where `npm run build:hermes` puts the `hermes` program. */
export const HERMES_BUILD: string = `${WORK}hermes/build/bin/hermes`

/**
 * The `hermes` program to look for: the one the HERMES environment variable
 * names, or else the one built here if there is one, or else the one on the
 * PATH.
 */
export function hermesProgram(): string {
    return process.env["HERMES"] ?? (existsSync(HERMES_BUILD) ? HERMES_BUILD : "hermes")
}

/** Throws unless two values have the same JSON text. */
export function same(what: string, actual: unknown, expected: unknown): void {
    const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)]
    if (a !== e) throw new Error(`${what}\n  expected: ${e}\n  actual:   ${a}`)
}
