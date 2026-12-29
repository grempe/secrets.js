"use strict"

// Fails if `npm pack` would publish anything other than the expected files.
// This guards against shipping tests, examples or local working files.
//
//   node scripts/check-package.js

var execFileSync = require("child_process").execFileSync

var expected = [
    "LICENSE",
    "README.md",
    "SECURITY.md",
    "package.json",
    "secrets.js",
    "secrets.js.d.ts",
    "secrets.min.js"
]

var out = execFileSync("npm", ["pack", "--dry-run", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"]
})

var actual = JSON.parse(out)[0]
    .files.map(function(file) {
        return file.path
    })
    .sort()

if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    console.error("Unexpected package contents.")
    console.error("  expected: " + expected.join(", "))
    console.error("  actual:   " + actual.join(", "))
    process.exit(1)
}

console.log("Package contents are as expected: " + actual.join(", "))
