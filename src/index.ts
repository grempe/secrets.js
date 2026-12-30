/**
 * secrets.js-grempe: Shamir's threshold secret sharing, share format 3.
 *
 * This is the main entry point. Shares made by versions 1.x and 2.x are
 * handled by the `secrets.js-grempe/legacy` entry point.
 *
 * @module
 */
export type { SecretsErrorCode, SecretsErrorDetails } from "./errors.ts"
export { SecretsError } from "./errors.ts"
