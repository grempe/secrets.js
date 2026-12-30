/**
 * Small operations on arrays of bytes: recognising one, copying, comparing
 * and wiping. Internal: the package exports nothing from this module.
 *
 * @module
 */

// The built-in getters of typed arrays, taken when the module loads. They
// read an array's own internal slots, so neither a subclass nor a property
// defined on one array can change what they give, and they work on an array
// made in another realm (specification section 6.1).
type Getter = (this: unknown) => unknown
const TYPED_ARRAY = Object.getPrototypeOf(Uint8Array.prototype) as object
const kindOf = (Object.getOwnPropertyDescriptor(TYPED_ARRAY, Symbol.toStringTag) as { get: Getter }).get
const lengthOf = (Object.getOwnPropertyDescriptor(TYPED_ARRAY, "length") as { get: Getter }).get

/**
 * Whether `value` is a `Uint8Array`: one from this realm or another, a Node
 * `Buffer`, or an instance of a subclass. An object cannot pretend to be
 * one, and a proxy of one is not one.
 */
export function isBytes(value: unknown): value is Uint8Array {
    return kindOf.call(value) === "Uint8Array"
}

/** The true length of a `Uint8Array`, whatever its `length` property says. */
export function byteLength(bytes: Uint8Array): number {
    return lengthOf.call(bytes) as number
}

/**
 * Copies the first `length` bytes of `source` to `target`, from position
 * `at` on. Each byte is read once and by its index, which a typed array
 * answers itself: nothing on a prototype is consulted.
 */
export function copyBytes(target: Uint8Array, at: number, source: Uint8Array, length: number): void {
    for (let i = 0; i !== length; i++) target[at + i] = source[i] as number
}

/**
 * Zero when the first `length` bytes of `a` equal those of `b`, and another
 * number when they do not. Every byte is compared: it does not stop at the
 * first difference (specification sections 2.5 and 4.3).
 */
export function differ(a: Uint8Array, b: Uint8Array, length: number): number {
    let difference = 0
    for (let i = 0; i !== length; i++) difference |= (a[i] as number) ^ (b[i] as number)
    return difference
}

/**
 * Overwrites working memory with zeros (specification section 6.1). Every
 * buffer that held a payload, a key or coefficients goes through here.
 */
export function wipe(memory: Uint8Array | Int32Array): void {
    memory.fill(0)
}
