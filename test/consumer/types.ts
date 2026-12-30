// Type checked against the packed library, as an application would see it.
import { SecretsError, type SecretsErrorCode, type SecretsErrorDetails } from "secrets.js-grempe"
import * as legacy from "secrets.js-grempe/legacy"

const code: SecretsErrorCode = "ERR_TOO_FEW_SHARES"
const details: SecretsErrorDetails = { needed: 3, given: 2 }
const error: Error = new SecretsError(code, "a message", details)

// @ts-expect-error: not one of the codes
const notACode: SecretsErrorCode = "ERR_SOMETHING_ELSE"

// @ts-expect-error: the properties of an error are read-only
new SecretsError(code, "a message").code = "ERR_ARGUMENT"

export { error, legacy, notACode }
