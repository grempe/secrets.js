// The suite the mutation tests run (stryker.config.json): the one on Node,
// without the differential tests, the property tests and the test of the
// documentation, and with fast-check making up the same input in every run.
//
// Whether a mutant is killed must not depend on what was made up, so every
// mutant has to be killed by the tests that always do the same thing. The
// differential tests compare the legacy entry point with the published
// 2.1.0 and 1.2.0, and the property tests try the main entry point, on
// input that fast-check makes up anew each run. Both are left out. The
// other files have a few tests that use fast-check among tests that do
// not: for those, test/mutation.setup.ts fixes the seed.
//
// The differential tests are also many times slower on the instrumented
// code, and Stryker sets its time limit for a mutant from how long the
// whole suite takes.
//
// The test of the documentation runs its samples as programs of their own,
// where no mutant is switched on (test/suites.ts).
//
// The rule on the text of the no-branch code reads the source files, which
// are here the copy that the mutation tests have rewritten (test/suites.ts).
import { configDefaults, defineConfig, mergeConfig } from "vitest/config"
import { differentialTests, documentTests, propertyTests, sourceTextTests } from "./test/suites.ts"
import onNode from "./vitest.config.ts"

export default mergeConfig(
    onNode,
    defineConfig({
        test: {
            exclude: [
                ...configDefaults.exclude,
                ...differentialTests,
                ...documentTests,
                ...propertyTests,
                ...sourceTextTests,
            ],
            setupFiles: ["test/mutation.setup.ts"],
        },
    }),
)
