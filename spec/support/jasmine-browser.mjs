// Runs the specs in a real browser, where the library uses
// crypto.getRandomValues() and is loaded as a plain script.
//
//   npm run test:browser    one run in headless Chrome
//   npm run serve:browser   serves the runner at http://localhost:8888
//
// SECRETS_JS selects the build under test, for example secrets.min.js.
export default {
    srcDir: ".",
    srcFiles: [process.env.SECRETS_JS || "secrets.js"],
    specDir: "spec",
    // The loading and RNG hardening specs need Node.js and skip themselves
    // in a browser.
    specFiles: ["*[sS]pec.js"],
    helpers: ["SpecHelper.js"],
    env: {
        random: true,
        stopSpecOnExpectationFailure: false
    },
    listenAddress: "localhost",
    hostname: "localhost",
    browser: {
        name: "headlessChrome"
    }
}
