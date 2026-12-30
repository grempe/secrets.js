// Type checked against the packed library, as an application would see it.
import {
    bytesToHex,
    bytesToShare,
    combine,
    hexToBytes,
    inspect,
    newShare,
    normalizeShare,
    SecretsError,
    type SecretsErrorCode,
    type SecretsErrorDetails,
    shareToBytes,
    split,
} from "secrets.js-grempe"
import * as legacy from "secrets.js-grempe/legacy"

const code: SecretsErrorCode = "ERR_TOO_FEW_SHARES"
const details: SecretsErrorDetails = { needed: 3, given: 2 }
const error: Error = new SecretsError(code, "a message", details)

// @ts-expect-error: not one of the codes
const notACode: SecretsErrorCode = "ERR_SOMETHING_ELSE"

// @ts-expect-error: the properties of an error are read-only
new SecretsError(code, "a message").code = "ERR_ARGUMENT"

// The main entry point, as section 6.1 of the specification declares it.
const secret: Uint8Array = hexToBytes("000102")
const shares: string[] = split(secret, { shares: 5, threshold: 3 })
const all: string[] = split(secret, { shares: 5, threshold: 3, padTo: 32, showThreshold: true, labels: false })
const fixed: readonly string[] = shares
const recovered: Uint8Array = combine(fixed)
const another: string = newShare(6, fixed)
const bare: string = newShare(7, shares, { labels: false })
const about: { format: "v3"; id: number; setId: string; dataBytes: number; threshold?: number } = inspect(another)
const text: string = normalizeShare(bare, { labels: true })
const nested: string[] = split(shareToBytes(text), { shares: 3, threshold: 2 })
const share: string = bytesToShare(combine(nested), { labels: false })
const hex: string = bytesToHex(recovered)

// An option that is undefined takes its default, as one that is left out
// does. So an application may pass a value it has or has not, also under
// exactOptionalPropertyTypes, which this file is checked with.
const maybe = undefined as number | undefined
const flag = undefined as boolean | undefined
const defaults: string[] = split(secret, {
    shares: 5,
    threshold: 3,
    padTo: undefined,
    showThreshold: undefined,
    labels: undefined,
})
const chosen: string[] = split(secret, { shares: 5, threshold: 3, padTo: maybe, showThreshold: flag, labels: flag })
const made: string = newShare(8, shares, { labels: undefined })
const written: string = normalizeShare(made, { labels: flag })
const fromBytes: string = bytesToShare(shareToBytes(written), { labels: undefined })
const noOptions: string = newShare(9, shares, undefined)
const old: string[] = legacy.share("c0ffee", 3, 2, { bits: undefined, padLength: undefined })
// @ts-expect-error: null is not undefined, and is refused
split(secret, { shares: 5, threshold: 3, padTo: null })
// @ts-expect-error: the number of shares and the threshold have no default
split(secret, { shares: undefined, threshold: 3 })

// @ts-expect-error: a secret is bytes, not text
split("a secret", { shares: 5, threshold: 3 })
// @ts-expect-error: the threshold has no default
split(secret, { shares: 5 })
// @ts-expect-error: the number of shares has no default
split(secret, { threshold: 3 })
// @ts-expect-error: there are no other options
split(secret, { shares: 5, threshold: 3, bits: 8 })
// @ts-expect-error: one share is not a list of shares
combine(another)
// @ts-expect-error: an id is a number
newShare("6", shares)
// @ts-expect-error: what combine returns is bytes, not text
const notText: string = combine(shares)

export { about, all, chosen, defaults, error, fromBytes, hex, legacy, noOptions, notACode, notText, old, share }
