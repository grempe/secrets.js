import { describe, expect, it } from "vitest"
import { SecretsError } from "../src/errors.ts"
import { randomBytes } from "../src/random.ts"
import {
    hasPlatformRandom,
    withoutCrypto,
    withoutGetRandomValues,
    withRandomBytes,
    withRandomSource,
} from "./conformance/random.ts"

function thrownBy(fn: () => unknown): unknown {
    try {
        fn()
    } catch (error) {
        return error
    }
    throw new Error("nothing was thrown")
}

// The one source of random bytes: crypto.getRandomValues() (specification
// section 1, decision D4, and section 6.2 for ERR_NO_RANDOM).
describe("random bytes", () => {
    it("come from the platform", () => {
        expect(hasPlatformRandom()).toBe(true)
        const bytes = randomBytes(64)
        expect(bytes).toBeInstanceOf(Uint8Array)
        expect(bytes.length).toBe(64)
        // 64 zero bytes from a working source: once in 2^512 runs.
        expect(bytes.some((byte) => byte !== 0)).toBe(true)
        expect([...randomBytes(64)]).not.toEqual([...bytes])
    })

    it("are exactly the bytes the platform gave, in order", () => {
        const supplied = Uint8Array.from({ length: 300 }, (_, i) => (i * 7 + 1) & 0xff)
        const drawn = withRandomBytes(supplied, () => [randomBytes(1), randomBytes(199), randomBytes(100)])
        expect(drawn.map((bytes) => bytes.length)).toEqual([1, 199, 100])
        expect(drawn.flatMap((bytes) => [...bytes])).toEqual([...supplied])
    })

    it("are asked for in calls of at most 65,536 bytes, which is all a platform gives at once", () => {
        const sizes = (length: number): number[] => {
            const calls: number[] = []
            const bytes = withRandomSource(
                (target) => {
                    calls.push(target.length)
                    target.fill(0xa5)
                },
                () => randomBytes(length),
            )
            expect(bytes.length).toBe(length)
            expect(bytes.every((byte) => byte === 0xa5)).toBe(true)
            return calls
        }
        expect(sizes(0)).toEqual([])
        expect(sizes(1)).toEqual([1])
        expect(sizes(65535)).toEqual([65535])
        expect(sizes(65536)).toEqual([65536])
        expect(sizes(65537)).toEqual([65536, 1])
        expect(sizes(131072)).toEqual([65536, 65536])
        expect(sizes(200000)).toEqual([65536, 65536, 65536, 3392])
    })

    it("are drawn with the platform's crypto object as `this`, as it requires", () => {
        const receivers: unknown[] = []
        const crypto = (globalThis as { crypto?: object }).crypto
        withoutGetRandomValues(
            () => randomBytes(3),
            function (this: unknown, bytes: Uint8Array) {
                receivers.push(this)
                return bytes
            },
        )
        expect(receivers).toEqual([crypto])
        expect(receivers[0]).toBe(crypto)
    })

    it("are read from the array the library made, whatever the platform's function returns", () => {
        const bytes = withoutGetRandomValues(
            () => randomBytes(4),
            (target: Uint8Array) => {
                target.set([1, 2, 3, 4])
                return Uint8Array.of(9, 9, 9, 9)
            },
        )
        expect([...bytes]).toEqual([1, 2, 3, 4])
    })

    it.each([
        ["there is no crypto object", (fn: () => unknown) => withoutCrypto(fn)],
        ["crypto has no getRandomValues", (fn: () => unknown) => withoutGetRandomValues(fn)],
        ["getRandomValues is not a function", (fn: () => unknown) => withoutGetRandomValues(fn, { length: 1 })],
    ])("give ERR_NO_RANDOM when %s", (_what, without) => {
        const error = thrownBy(() => without(() => randomBytes(8)))
        expect(error).toBeInstanceOf(SecretsError)
        expect(error).toMatchObject({
            code: "ERR_NO_RANDOM",
            message: "crypto.getRandomValues() is not available on this platform",
        })
        // The platform's own source is back in place afterwards.
        expect(randomBytes(8).length).toBe(8)
    })
})
