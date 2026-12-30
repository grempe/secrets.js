// A tiny application that uses both entry points. It is run as it is under
// Node, and again after each bundler has built it for a browser; every run
// must print the same line.
import * as main from "secrets.js-grempe"
import * as legacy from "secrets.js-grempe/legacy"

const error = new main.SecretsError("ERR_SHARE_CHECKSUM", "from the application", { index: 3 })

console.log(
    JSON.stringify({
        main: Object.keys(main).sort(),
        legacy: Object.keys(legacy).sort(),
        error: {
            isError: error instanceof Error,
            name: error.name,
            message: error.message,
            own: { ...error },
        },
    }),
)
