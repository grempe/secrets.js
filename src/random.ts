/**
 * Random bytes from the platform. Internal: the package exports nothing
 * from this module.
 *
 * `crypto.getRandomValues()` is the only source the library has
 * (specification section 1, decision D4). There is no other way in, on
 * purpose: tests that need chosen bytes replace that platform function.
 *
 * @module
 */
import { SecretsError } from "./errors.ts"

// The library is built without any platform's types, so that it cannot come
// to depend on one platform by accident. This is all it uses of them.
type Platform = { readonly crypto?: { getRandomValues?: unknown } | undefined }
type Fill = (this: unknown, bytes: Uint8Array) => unknown

// The most bytes the platform fills in one call.
const QUOTA = 65536

/**
 * `length` random bytes. Throws `ERR_NO_RANDOM` if the platform has no
 * `crypto.getRandomValues()`. It is looked for at each call, not when the
 * module loads.
 */
export function randomBytes(length: number): Uint8Array {
    const source = (globalThis as Platform).crypto
    const fill = source?.getRandomValues
    if (typeof fill !== "function") {
        throw new SecretsError("ERR_NO_RANDOM", "crypto.getRandomValues() is not available on this platform")
    }
    // The bytes are read from the array made here, whatever the call returns.
    const bytes = new Uint8Array(length)
    for (let at = 0; at < length; at += QUOTA) {
        ;(fill as Fill).call(source, bytes.subarray(at, at + QUOTA))
    }
    return bytes
}
