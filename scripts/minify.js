"use strict"

// Builds secrets.min.js from secrets.js.
//
//   node scripts/minify.js          writes secrets.min.js
//   node scripts/minify.js --check  fails if secrets.min.js is out of date
//
// The output depends only on secrets.js, the version in package.json and
// the uglify-js version pinned in package-lock.json, so anyone can rebuild
// the published file and compare it byte for byte.
//
// Both files must stay valid ES5, because the library is loaded directly
// by old browsers and by bundlers that do not transpile dependencies. The
// build fails if either file uses newer syntax.

var fs = require("fs")
var path = require("path")
var acorn = require("acorn")
var UglifyJS = require("uglify-js")
var pkg = require("../package.json")

var root = path.join(__dirname, "..")
var srcPath = path.join(root, "secrets.js")
var minPath = path.join(root, "secrets.min.js")
var check = process.argv.indexOf("--check") !== -1

var banner =
    "/*! " +
    pkg.name +
    " v" +
    pkg.version +
    " | MIT License | " +
    pkg.homepage +
    " */\n" +
    // The 1.x minified file has always carried these lines.
    "// @preserve author Alexander Stetsyuk\n" +
    "// @preserve author Glenn Rempe <glenn@rempe.us>\n" +
    "// @license MIT"

function assertES5(name, code) {
    try {
        acorn.parse(code, { ecmaVersion: 5 })
    } catch (e) {
        console.error(name + " is not valid ES5: " + e.message)
        process.exit(1)
    }
}

var src = fs.readFileSync(srcPath, "utf8")
assertES5("secrets.js", src)

// `ie` keeps the output compatible with old browsers. Without it uglify-js
// rewrites some functions as arrow functions.
var result = UglifyJS.minify(src, {
    ie: true,
    output: { preamble: banner }
})

if (result.error) {
    throw result.error
}

var built = result.code + "\n"
assertES5("secrets.min.js", built)

if (check) {
    if (!fs.existsSync(minPath) || fs.readFileSync(minPath, "utf8") !== built) {
        console.error(
            "secrets.min.js is out of date. Run `npm run build` and commit the result."
        )
        process.exit(1)
    }
    console.log("secrets.min.js is up to date.")
} else {
    fs.writeFileSync(minPath, built)
    console.log(
        "Wrote secrets.min.js (" + Buffer.byteLength(built) + " bytes)."
    )
}
