// Chosen random bytes for tests, with nothing added to the library for it.
//
// The library has one source of random bytes, the platform's
// crypto.getRandomValues() (specification section 1, decision D4), and it
// looks for it at each call. So a test that needs to know the bytes puts
// its own function in that place for the length of one call, and puts the
// platform's back afterwards. Nothing in src/ knows about tests.
//
// Shared by the Vitest suite and the plain conformance script, so it uses
// nothing but the language. Hermes has no `crypto` object at all: there the
// whole object is put in place, and taken away again.

type Platform = { crypto?: { getRandomValues?: unknown } | undefined }

const platform = globalThis as Platform

function replaceProperty<T>(target: object, name: string, value: unknown, fn: () => T): T {
    const before = Object.getOwnPropertyDescriptor(target, name)
    Object.defineProperty(target, name, { value, configurable: true, writable: true, enumerable: false })
    try {
        return fn()
    } finally {
        // An own property is put back as it was. One that was inherited, as
        // getRandomValues is from Crypto.prototype, shows again once the
        // replacement is deleted.
        if (before === undefined) delete (target as Record<string, unknown>)[name]
        else Object.defineProperty(target, name, before)
    }
}

/**
 * Runs `fn` with crypto.getRandomValues() replaced by `fill`, which is given
 * each array the library asks to have filled.
 */
export function withRandomSource<T>(fill: (bytes: Uint8Array) => void, fn: () => T): T {
    const source = (bytes: Uint8Array): Uint8Array => {
        fill(bytes)
        return bytes
    }
    const crypto = platform.crypto
    if (typeof crypto !== "object" || crypto === null) {
        return replaceProperty(globalThis, "crypto", { getRandomValues: source }, fn)
    }
    return replaceProperty(crypto, "getRandomValues", source, fn)
}

/**
 * Runs `fn` with crypto.getRandomValues() handing out exactly `bytes`, in
 * order. Throws if `fn` asks for more than there are, or leaves some unused:
 * the number of bytes drawn is part of what is tested.
 */
export function withRandomBytes<T>(bytes: Uint8Array, fn: () => T): T {
    let used = 0
    const result = withRandomSource((target) => {
        if (used + target.length > bytes.length) {
            throw new Error(`more random bytes were asked for than the ${bytes.length} the test supplies`)
        }
        target.set(bytes.subarray(used, used + target.length))
        used += target.length
    }, fn)
    if (used !== bytes.length) throw new Error(`${used} random bytes were drawn, and the test supplies ${bytes.length}`)
    return result
}

/** Runs `fn` on a platform with no `crypto` object. */
export function withoutCrypto<T>(fn: () => T): T {
    return replaceProperty(globalThis, "crypto", undefined, fn)
}

/** Runs `fn` on a platform whose `crypto` object has no usable getRandomValues(). */
export function withoutGetRandomValues<T>(fn: () => T, inItsPlace: unknown = undefined): T {
    const crypto = platform.crypto
    if (typeof crypto !== "object" || crypto === null) {
        return replaceProperty(globalThis, "crypto", { getRandomValues: inItsPlace }, fn)
    }
    return replaceProperty(crypto, "getRandomValues", inItsPlace, fn)
}

/** Whether the platform has a random source of its own. Hermes alone does not. */
export function hasPlatformRandom(): boolean {
    return typeof platform.crypto?.getRandomValues === "function"
}

/** Bytes from hex text. For test data only: it is not the library's conversion. */
export function bytesFromHex(hex: string): Uint8Array {
    const bytes = new Uint8Array(hex.length / 2)
    for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.slice(2 * i, 2 * i + 2), 16)
    return bytes
}
