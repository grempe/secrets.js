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

/** What `fn` throws. Throws itself if `fn` returns. */
export function thrownBy(fn: () => unknown): unknown {
    try {
        fn()
    } catch (error) {
        return error
    }
    throw new Error("nothing was thrown")
}
