// The same application on the two single-file builds, which are for a page
// that loads the library with a script tag and no bundler. The package's
// "exports" do not name them, so they are loaded by their paths.
import * as legacy from "./node_modules/secrets.js-grempe/dist/legacy.min.js"
import * as main from "./node_modules/secrets.js-grempe/dist/secrets.min.js"
import { report } from "./report.js"

console.log(report(main, legacy))
