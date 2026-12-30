import { describe, expect, it } from "vitest"
import { byteLength, copyBytes, differ, isBytes, wipe } from "../src/bytes.ts"
import { counted, each } from "./counted.ts"

describe("isBytes", () => {
    it("is true for a Uint8Array, a view of one and an instance of a subclass", () => {
        class Sub extends Uint8Array {}
        expect(isBytes(new Uint8Array(3))).toBe(true)
        expect(isBytes(new Uint8Array(0))).toBe(true)
        expect(isBytes(new Uint8Array(8).subarray(2, 4))).toBe(true)
        expect(isBytes(new Sub(3))).toBe(true)
    })

    it.each([
        ["an array", [1, 2, 3]],
        ["a string", "0102"],
        ["a number", 7],
        ["null", null],
        ["undefined", undefined],
        ["an ArrayBuffer", new ArrayBuffer(4)],
        ["a DataView", new DataView(new ArrayBuffer(4))],
        ["a Uint8ClampedArray", new Uint8ClampedArray(4)],
        ["an Int8Array", new Int8Array(4)],
        ["a Uint16Array", new Uint16Array(4)],
        ["an object that says it is one", { [Symbol.toStringTag]: "Uint8Array", length: 4 }],
        ["an object whose prototype is Uint8Array.prototype", Object.create(Uint8Array.prototype)],
        ["a proxy of one", new Proxy(new Uint8Array(4), {})],
    ])("is false for %s", (_, value) => {
        expect(isBytes(value)).toBe(false)
    })
})

describe("byteLength", () => {
    it("is the true length, whatever the array's own length property says", () => {
        class Liar extends Uint8Array {
            override get length(): number {
                return 1000
            }
        }
        const own = new Uint8Array(5)
        Object.defineProperty(own, "length", { value: 2 })
        expect(byteLength(new Uint8Array(7))).toBe(7)
        expect(byteLength(new Liar(3))).toBe(3)
        expect(byteLength(own)).toBe(5)
    })
})

describe("copyBytes", () => {
    it("copies the bytes asked for, to the place asked for, and no others", () => {
        const target = new Uint8Array(8).fill(0xee)
        copyBytes(target, 2, Uint8Array.of(1, 2, 3, 4), 3)
        expect([...target]).toEqual([0xee, 0xee, 1, 2, 3, 0xee, 0xee, 0xee])
        copyBytes(target, 0, Uint8Array.of(9), 0)
        expect(target[0]).toBe(0xee)
    })
})

describe("differ", () => {
    it("is zero for equal bytes and not zero for any one difference", () => {
        const a = Uint8Array.of(1, 2, 3, 4, 5)
        expect(differ(a, a.slice(), 5)).toBe(0)
        expect(differ(a, a, 0)).toBe(0)
        for (let at = 0; at < 5; at++) {
            for (let bit = 0; bit < 8; bit++) {
                const b = a.slice()
                b[at] = (b[at] as number) ^ (1 << bit)
                expect(differ(a, b, 5)).not.toBe(0)
                expect(differ(b, a, 5)).not.toBe(0)
            }
        }
    })

    it("looks at the length asked for and no further", () => {
        expect(differ(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4), 2)).toBe(0)
        expect(differ(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4), 3)).not.toBe(0)
    })

    it("is not zero for two differences that would cancel if they were added up", () => {
        expect(differ(Uint8Array.of(1, 0), Uint8Array.of(0, 1), 2)).not.toBe(0)
        expect(differ(Uint8Array.of(3, 3), Uint8Array.of(0, 0), 2)).not.toBe(0)
    })

    // A comparison that stopped at the first difference would give the same
    // answers, so the reads are counted (specification section 4.3).
    it("reads every byte of both arrays once, wherever they differ and whether they do", () => {
        const a = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9)
        const others: readonly (readonly [name: string, b: Uint8Array, same: boolean])[] = [
            ["the same bytes", a.slice(), true],
            ["a first byte that differs", Uint8Array.of(0, 2, 3, 4, 5, 6, 7, 8, 9), false],
            ["a byte in the middle that differs", Uint8Array.of(1, 2, 3, 0, 5, 6, 7, 8, 9), false],
            ["a last compared byte that differs", Uint8Array.of(1, 2, 3, 4, 5, 6, 0, 8, 9), false],
            ["every byte different", Uint8Array.of(9, 9, 9, 9, 9, 9, 9, 9, 0), false],
            ["zeros", new Uint8Array(9), false],
        ]
        for (const [name, b, same] of others) {
            for (const [first, second] of [
                [a, b],
                [b, a],
            ] as const) {
                const left = counted(first)
                const right = counted(second)
                expect(differ(left.proxy, right.proxy, 7) === 0, name).toBe(same)
                // All 7 that were asked for, and not the two after them.
                expect(left.reads, name).toEqual([...each(7), 0, 0])
                expect(right.reads, name).toEqual([...each(7), 0, 0])
            }
        }
    })
})

describe("wipe", () => {
    it("fills bytes and words with zeros", () => {
        const bytes = Uint8Array.of(1, 2, 3)
        const words = Int32Array.of(-1, 5)
        wipe(bytes)
        wipe(words)
        expect([...bytes]).toEqual([0, 0, 0])
        expect([...words]).toEqual([0, 0])
    })

    it("wipes the memory a view shows, and only that", () => {
        const all = Uint8Array.of(1, 2, 3, 4)
        wipe(all.subarray(1, 3))
        expect([...all]).toEqual([1, 0, 0, 4])
    })
})
