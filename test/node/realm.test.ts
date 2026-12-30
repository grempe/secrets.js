import { runInNewContext } from "node:vm"
import { describe, expect, it } from "vitest"
import { bytesToHex, bytesToShare, combine, split } from "../../src/index.ts"
import { TWO_OF_THREE } from "../samples.ts"

// Specification section 6.1: a Uint8Array from another realm and a Node
// Buffer are both accepted. In Node another realm is a `vm` context; in a
// browser it is an iframe.
describe("bytes that are not an instance of this realm's Uint8Array", () => {
    const one = TWO_OF_THREE.result[0] as string
    const foreign = (hexText: string): Uint8Array =>
        runInNewContext("Uint8Array.from(text.match(/../g), (pair) => parseInt(pair, 16))", {
            text: hexText,
        }) as Uint8Array

    it("are accepted when they are a Uint8Array of another realm", () => {
        const secret = foreign("00c0ffee")
        expect(secret instanceof Uint8Array).toBe(false)
        expect(bytesToHex(secret)).toBe("00c0ffee")
        expect(bytesToHex(combine(split(secret, { shares: 3, threshold: 2 })))).toBe("00c0ffee")
        expect(bytesToShare(foreign(one), { labels: false })).toBe(one)
    })

    it("are accepted when they are a Node Buffer", () => {
        const secret = Buffer.from("00c0ffee", "hex")
        expect(bytesToHex(secret)).toBe("00c0ffee")
        expect(bytesToHex(combine(split(secret, { shares: 3, threshold: 2 })))).toBe("00c0ffee")
        expect(bytesToShare(Buffer.from(one, "hex"), { labels: false })).toBe(one)
        // A Buffer is often a view of a larger, shared pool.
        const pooled = Buffer.from("00c0ffee", "hex").subarray(1, 3)
        expect(bytesToHex(pooled)).toBe("c0ff")
    })

    it("are refused when they are an array or an ArrayBuffer of another realm", () => {
        for (const source of [
            "[1, 2, 3]",
            "new ArrayBuffer(4)",
            "new Uint16Array(4)",
            "new Proxy(new Uint8Array(4), {})",
        ]) {
            expect(() => bytesToHex(runInNewContext(source) as Uint8Array), source).toThrow(
                "bytes must be a Uint8Array",
            )
        }
    })
})
