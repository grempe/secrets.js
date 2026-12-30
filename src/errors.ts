/**
 * The codes a {@link SecretsError} can carry. Specification section 6.2.
 *
 * `ERR_NO_RANDOM`: `crypto.getRandomValues()` is missing, or returned only
 * zeros.
 */
export type SecretsErrorCode =
    | "ERR_ARGUMENT"
    | "ERR_NO_RANDOM"
    | "ERR_SHARE_FORMAT"
    | "ERR_SHARE_INCOMPLETE"
    | "ERR_SHARE_VERSION"
    | "ERR_SHARE_CHECKSUM"
    | "ERR_LEGACY_SHARE"
    | "ERR_SHARE_MISMATCH"
    | "ERR_TOO_FEW_SHARES"
    | "ERR_COMBINE_FAILED"

/**
 * What some errors carry besides their code. A property that does not apply
 * is absent from the error, not present and `undefined`.
 */
export interface SecretsErrorDetails {
    /** Position of the bad share in the list that was given. */
    readonly index?: number
    /** `ERR_TOO_FEW_SHARES`, when the shares show their threshold. */
    readonly needed?: number
    /** `ERR_TOO_FEW_SHARES`: how many different shares were given. */
    readonly given?: number
}

const DETAILS = ["index", "needed", "given"] as const

// Defined, not assigned: assignment would run a setter planted on a
// prototype. The descriptor has no prototype for the same reason, so that a
// `get` or `set` planted on Object.prototype cannot reach it.
function own(target: object, key: string, value: unknown, enumerable: boolean): void {
    const descriptor = { __proto__: null, value, writable: false, enumerable, configurable: true } as PropertyDescriptor
    Object.defineProperty(target, key, descriptor)
}

/**
 * Every error this library throws. Specification section 6.2.
 *
 * The message never contains share or secret material.
 */
export class SecretsError extends Error {
    declare readonly code: SecretsErrorCode
    declare readonly index?: number
    declare readonly needed?: number
    declare readonly given?: number

    static {
        own(SecretsError.prototype, "name", "SecretsError", false)
    }

    constructor(code: SecretsErrorCode, message: string, details?: SecretsErrorDetails) {
        super(message)
        own(this, "code", code, true)
        if (details === undefined) return
        // By index, and not with `for...of`: that would ask the array for an
        // iterator, which anything in the program can replace.
        for (let i = 0; i !== DETAILS.length; i++) {
            const key = DETAILS[i] as (typeof DETAILS)[number]
            // Read as the object's own property only, so that a value planted
            // on Object.prototype never ends up on an error.
            const value: unknown = Object.hasOwn(details, key) ? details[key] : undefined
            if (value !== undefined) own(this, key, value, true)
        }
    }
}
