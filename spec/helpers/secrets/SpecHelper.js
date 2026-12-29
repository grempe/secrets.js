// when running in a node.js env.
if (typeof require === "function") {
    crypto = require("crypto")
    // SECRETS_JS selects the build under test, for example secrets.min.js.
    secrets = require("../../../" + (process.env.SECRETS_JS || "secrets.js"))
}

// Start every spec from the default configuration, so that the result of
// one spec cannot depend on which spec ran before it.
beforeEach(function() {
    secrets.init()
})
