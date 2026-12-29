/*eslint-disable no-console */

// A dependency-free check that the library loads and works. It is written
// in ES5 so that it also runs on Node.js versions that are too old for the
// test tooling.
//
//   node scripts/smoke.js
//
// SECRETS_JS selects the build under test, for example secrets.min.js.

var crypto = require("crypto")
var secrets = require("../" + (process.env.SECRETS_JS || "secrets.js"))

var config = secrets.getConfig()
var failures = 0
var i, key, shares, extra

function check(name, ok) {
    if (!ok) {
        failures++
        console.error("FAIL " + name)
    }
}

check("uses crypto.randomBytes()", config.typeCSPRNG === "nodeCryptoRandomBytes")
check("defaults to 8 bits", config.bits === 8)

for (i = 0; i < 200; i++) {
    key = crypto.randomBytes(1 + (i % 48)).toString("hex")
    shares = secrets.share(key, 6, 3)
    extra = secrets.newShare(9, shares.slice(0, 3))

    check("six shares are created", shares.length === 6)
    check("three shares combine", secrets.combine(shares.slice(3, 6)) === key)
    check("all shares combine", secrets.combine(shares) === key)
    check(
        "a new share combines",
        secrets.combine([shares[0], shares[4], extra]) === key
    )
    check("two shares do not combine", secrets.combine(shares.slice(0, 2)) !== key)
}

key = "correct horse battery staple \u2713"
shares = secrets.share(secrets.str2hex(key), 4, 2, 1024)
check("text round trip", secrets.hex2str(secrets.combine(shares.slice(1, 3))) === key)
check("random() length", secrets.random(256).length === 64)

if (failures) {
    console.error(failures + " smoke check(s) failed on Node.js " + process.version)
    process.exit(1)
}

console.log("Smoke checks passed on Node.js " + process.version)
