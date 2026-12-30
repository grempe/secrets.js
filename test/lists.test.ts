import { describe, expect, it } from "vitest"
import { add } from "../src/lists.ts"
import { ENTRY_PLACES, ENTRY_PLANTS, type Touched, withEntries, withProperty } from "./planted.ts"

// The one way the library adds to a list of its own (specification section
// 6.1). What it is for is tested on the whole library, in
// planted-entries.test.ts.

describe("add", () => {
    it("puts the value at the end of the list and returns it", () => {
        const list: string[] = []
        expect(add(list, "a")).toBe("a")
        expect(add(list, "b")).toBe("b")
        expect(list).toEqual(["a", "b"])
        expect(list.length).toBe(2)
    })

    it("makes an entry like any other: it can be written, listed and deleted", () => {
        const list: number[] = [7]
        add(list, 8)
        expect(Object.getOwnPropertyDescriptor(list, 1)).toEqual({
            value: 8,
            writable: true,
            enumerable: true,
            configurable: true,
        })
        // As the entry of an array that is written out has it.
        expect({ ...Object.getOwnPropertyDescriptor(list, 0), value: 8 }).toEqual(
            Object.getOwnPropertyDescriptor(list, 1),
        )
    })

    it.each(ENTRY_PLACES)("makes an entry of the list's own, whatever stands at that index of %s", (_place, target) => {
        for (const [, plant] of ENTRY_PLANTS) {
            const touched: Touched = { given: 0, asked: 0 }
            const list: string[] = []
            const own = withEntries(
                target,
                2,
                () => plant(touched),
                () => {
                    add(list, "a")
                    add(list, "b")
                    return Object.hasOwn(list, 0) && Object.hasOwn(list, 1) && list[0] === "a" && list[1] === "b"
                },
            )
            expect(own).toBe(true)
            expect(list).toEqual(["a", "b"])
            expect(touched).toEqual({ given: 0, asked: 0 })
        }
    })

    it("does not pick up a getter or a setter from Object.prototype for the entry it defines", () => {
        // A descriptor with a value and a getter is refused by the language.
        // The one made here has no prototype to inherit a getter from.
        const planted = (): string => "planted"
        for (const key of ["get", "set"]) {
            const list: string[] = []
            withProperty(Object.prototype, key, { value: planted, writable: true }, () => add(list, "a"))
            expect(Object.getOwnPropertyDescriptor(list, 0)).toEqual({
                value: "a",
                writable: true,
                enumerable: true,
                configurable: true,
            })
        }
    })
})
