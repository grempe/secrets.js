import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { SecretsError, type SecretsErrorCode, type SecretsErrorDetails } from "../src/index.ts"
import { ITERATOR_PLACES, nothing, one, withIterator } from "./planted.ts"

// Specification section 6.2. The type check fails if a code is added to the
// library and not to this list, or the other way round.
const CODES = [
    "ERR_ARGUMENT",
    "ERR_NO_RANDOM",
    "ERR_SHARE_FORMAT",
    "ERR_SHARE_INCOMPLETE",
    "ERR_SHARE_VERSION",
    "ERR_SHARE_CHECKSUM",
    "ERR_LEGACY_SHARE",
    "ERR_SHARE_MISMATCH",
    "ERR_TOO_FEW_SHARES",
    "ERR_COMBINE_FAILED",
] as const satisfies readonly SecretsErrorCode[]
type Unlisted = Exclude<SecretsErrorCode, (typeof CODES)[number]>
const everyCodeIsListed: [Unlisted] extends [never] ? true : never = true

const DETAIL_KEYS = ["index", "needed", "given"] as const

/**
 * Plants a property on Object.prototype while `make` runs, and returns what
 * it made. Nothing is asserted while the property is planted: the test
 * framework's own code would trip over it.
 */
function withPlanted<T>(key: string, descriptor: PropertyDescriptor, make: () => T): T {
    Object.defineProperty(Object.prototype, key, { ...descriptor, configurable: true })
    try {
        return make()
    } finally {
        delete (Object.prototype as Record<string, unknown>)[key]
    }
}

describe("SecretsError", () => {
    it("has the ten codes of the specification", () => {
        expect(everyCodeIsListed).toBe(true)
        expect(new Set(CODES).size).toBe(10)
    })

    it.each(CODES)("carries the code %s and its message", (code) => {
        const error = new SecretsError(code, "what went wrong")
        expect(error).toBeInstanceOf(SecretsError)
        expect(error).toBeInstanceOf(Error)
        expect(error.code).toBe(code)
        expect(error.message).toBe("what went wrong")
        expect(error.name).toBe("SecretsError")
        expect(String(error)).toBe("SecretsError: what went wrong")
    })

    it("has no index, needed or given unless they are given", () => {
        for (const error of [new SecretsError("ERR_ARGUMENT", "m"), new SecretsError("ERR_ARGUMENT", "m", {})]) {
            expect(Object.keys(error)).toEqual(["code"])
            for (const key of DETAIL_KEYS) {
                expect(key in error).toBe(false)
            }
        }
    })

    it("carries index, needed and given when they are given", () => {
        const error = new SecretsError("ERR_TOO_FEW_SHARES", "m", { index: 0, needed: 3, given: 2 })
        expect(Object.keys(error)).toEqual(["code", "index", "needed", "given"])
        expect(error.index).toBe(0)
        expect(error.needed).toBe(3)
        expect(error.given).toBe(2)
    })

    it("leaves out a detail that is undefined", () => {
        const details = { index: undefined, given: 1 } as unknown as SecretsErrorDetails
        const error = new SecretsError("ERR_TOO_FEW_SHARES", "m", details)
        expect(Object.keys(error)).toEqual(["code", "given"])
    })

    it("keeps its name on the prototype, where it is not listed", () => {
        const error = new SecretsError("ERR_ARGUMENT", "m")
        expect(Object.hasOwn(error, "name")).toBe(false)
        expect(Object.getOwnPropertyDescriptor(SecretsError.prototype, "name")).toEqual({
            value: "SecretsError",
            writable: false,
            enumerable: false,
            configurable: true,
        })
    })

    it("cannot be changed by assignment", () => {
        const error = new SecretsError("ERR_SHARE_FORMAT", "m", { index: 4 })
        const open = error as { code: string; index: number }
        expect(() => {
            open.code = "ERR_ARGUMENT"
        }).toThrow(TypeError)
        expect(() => {
            open.index = 5
        }).toThrow(TypeError)
        expect(error.code).toBe("ERR_SHARE_FORMAT")
        expect(error.index).toBe(4)
    })

    // Specification section 6.1, "Hostile callers in the same program".
    describe("with something planted on Object.prototype", () => {
        it.each(DETAIL_KEYS)("does not pick up a planted %s", (key) => {
            const error = withPlanted(
                key,
                { value: 7, writable: true },
                () => new SecretsError("ERR_ARGUMENT", "m", {}),
            )
            expect(Object.keys(error)).toEqual(["code"])
        })

        it.each(["code", ...DETAIL_KEYS])("is not stopped by a planted setter for %s", (key) => {
            let calls = 0
            const accessor = {
                get: () => "planted",
                set: () => {
                    calls++
                },
            }
            const error = withPlanted(
                key,
                accessor,
                () => new SecretsError("ERR_TOO_FEW_SHARES", "m", { index: 1, needed: 3, given: 2 }),
            )
            expect({ ...error }).toEqual({ code: "ERR_TOO_FEW_SHARES", index: 1, needed: 3, given: 2 })
            expect(calls).toBe(0)
        })

        it.each(["get", "set"])("is not broken by a planted %s", (key) => {
            const planted = { value: () => "planted", writable: true }
            const error = withPlanted(key, planted, () => new SecretsError("ERR_SHARE_CHECKSUM", "m", { index: 2 }))
            expect({ ...error }).toEqual({ code: "ERR_SHARE_CHECKSUM", index: 2 })
        })

        it.each(["value", "writable", "enumerable", "configurable"])("is not changed by a planted %s", (key) => {
            const planted = { value: true, writable: true }
            const error = withPlanted(key, planted, () => new SecretsError("ERR_SHARE_CHECKSUM", "m", { index: 2 }))
            expect(Object.getOwnPropertyDescriptor(error, "index")).toEqual({
                value: 2,
                writable: false,
                enumerable: true,
                configurable: true,
            })
        })
    })

    it.each(ITERATOR_PLACES)(
        "reads its details without an iterator: one planted on %s changes nothing",
        (_, target) => {
            for (const iterator of [nothing, one]) {
                const error = withIterator(
                    target,
                    iterator,
                    () => new SecretsError("ERR_TOO_FEW_SHARES", "m", { index: 1, needed: 3, given: 2 }),
                )
                expect({ ...error }).toEqual({ code: "ERR_TOO_FEW_SHARES", index: 1, needed: 3, given: 2 })
            }
        },
    )

    it("has exactly the details it was given, whatever they are", async () => {
        const count = fc.option(fc.nat(), { nil: undefined })
        await fc.assert(
            fc.property(
                fc.constantFrom(...CODES),
                fc.string(),
                count,
                count,
                count,
                (code, message, index, needed, given) => {
                    const details = {
                        ...(index === undefined ? {} : { index }),
                        ...(needed === undefined ? {} : { needed }),
                        ...(given === undefined ? {} : { given }),
                    }
                    const error = new SecretsError(code, message, details)
                    expect(error.message).toBe(message)
                    expect({ ...error }).toEqual({ code, ...details })
                },
            ),
        )
    })
})
