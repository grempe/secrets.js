// A tiny application that uses both entry points. It is run as it is under
// Node, and again after each bundler has built it for a browser; every run
// must print the same line.
import * as main from "secrets.js-grempe"
import * as legacy from "secrets.js-grempe/legacy"
import { report } from "./report.js"

console.log(report(main, legacy))
