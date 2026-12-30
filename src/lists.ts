/**
 * The library's own lists. Internal: the package exports nothing from this
 * module.
 *
 * @module
 */

/**
 * Adds `value` to the end of a list of the library's, as an entry of the
 * list's own, and returns it.
 *
 * The entry is defined, not assigned, so `push()` is not used. An
 * assignment to an index that the array does not have yet asks the
 * prototypes first. An accessor planted at that index of `Array.prototype`
 * or `Object.prototype` would then be given the value, and the list would
 * later be read through it; a value planted there that cannot be written
 * would make the assignment throw. A defined entry asks nothing, and a list
 * is read afterwards only at entries it was given this way, which a
 * prototype cannot answer for (specification sections 6.1 and 7).
 *
 * The descriptor has no prototype for the same reason, as in errors.ts.
 */
export function add<T>(list: T[], value: T): T {
    const entry = { __proto__: null, value, writable: true, enumerable: true, configurable: true } as PropertyDescriptor
    Object.defineProperty(list, list.length, entry)
    return value
}
