// Helpers for tests of hostile callers: things planted on prototypes that
// the library must not pick up (specification section 6.1).
//
// Nothing but the library may run while something is planted: the test
// framework needs the same prototypes.

/** Runs `fn` with a property defined on `target`, and puts back what was there. */
export function withProperty<T>(target: object, key: string | symbol, descriptor: PropertyDescriptor, fn: () => T): T {
    const before = Object.getOwnPropertyDescriptor(target, key)
    Object.defineProperty(target, key, { ...descriptor, configurable: true })
    try {
        return fn()
    } finally {
        if (before === undefined) delete (target as Record<string | symbol, unknown>)[key]
        else Object.defineProperty(target, key, before)
    }
}

/** Runs `fn` with `value` as the iterator of `target`. */
export function withIterator<T>(target: object, value: unknown, fn: () => T): T {
    return withProperty(target, Symbol.iterator, { value, writable: true }, fn)
}

/** An iterator that gives nothing. */
export const nothing = function* (): Generator<never> {}

/** An iterator that gives one value. */
export const one = function* (): Generator<number> {
    yield 1
}

/** The prototype every kind of typed array shares. */
export const typedArrayPrototype: object = Object.getPrototypeOf(Uint8Array.prototype) as object

/** The places an iterator can be planted, with a name for each. */
export const ITERATOR_PLACES: readonly (readonly [name: string, target: object])[] = [
    ["Object.prototype", Object.prototype],
    ["Array.prototype", Array.prototype],
    ["the prototype of the typed arrays", typedArrayPrototype],
    ["String.prototype", String.prototype],
]

/** What was done to the entries that {@link ENTRY_PLANTS} planted. */
export type Touched = {
    /** How many times a planted setter was given a value. */
    given: number
    /** How many times a planted getter was asked for one. */
    asked: number
}

/**
 * The things that can stand at an index of a prototype and get in the way
 * of a list that is built by assigning to its indices, `push()` included.
 * A plain value that can be written is not among them: assigning over it
 * makes an entry of the list's own.
 */
export const ENTRY_PLANTS: readonly (readonly [name: string, plant: (touched: Touched) => PropertyDescriptor])[] = [
    [
        // The program goes on working with this one: each list gets back
        // what it was given, and the one who planted it has seen it all.
        "a getter and a setter that keep what each list is given",
        (touched) => {
            const kept = new WeakMap<object, unknown>()
            return {
                get(this: object) {
                    touched.asked++
                    return kept.get(this)
                },
                set(this: object, value: unknown) {
                    touched.given++
                    kept.set(this, value)
                },
            }
        },
    ],
    [
        "a setter that drops what it is given",
        (touched) => ({
            get() {
                touched.asked++
                return undefined
            },
            set() {
                touched.given++
            },
        }),
    ],
    ["a value that cannot be written", () => ({ value: "planted", writable: false })],
]

/** The prototypes an array's missing index is looked for on, with a name for each. */
export const ENTRY_PLACES: readonly (readonly [name: string, target: object])[] = [
    ["Array.prototype", Array.prototype],
    ["Object.prototype", Object.prototype],
]

/**
 * Runs `fn` with a property planted at each of the indices 0 to `count - 1`
 * of `target`. `plant` makes the descriptor for one index.
 */
export function withEntries<T>(target: object, count: number, plant: () => PropertyDescriptor, fn: () => T): T {
    const next = (index: number): T =>
        index === count ? fn() : withProperty(target, String(index), plant(), () => next(index + 1))
    return next(0)
}

/** What `fn` throws. Throws itself if `fn` returns. */
export function thrownBy(fn: () => unknown): unknown {
    try {
        fn()
    } catch (error) {
        return error
    }
    throw new Error("nothing was thrown")
}
