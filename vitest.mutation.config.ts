// The suite the mutation tests run (stryker.config.json): the one on Node,
// without the differential tests.
//
// Those compare the legacy entry point with the published 2.1.0 and 1.2.0 on
// input that fast-check makes up anew each run. Whether a mutant is killed
// must not depend on what was made up, so every mutant has to be killed by
// the tests that always do the same thing. The differential tests are also
// many times slower on the instrumented code, and Stryker sets its time
// limit for a mutant from how long the whole suite takes.
import { configDefaults, defineConfig, mergeConfig } from "vitest/config"
import { differentialTests } from "./test/suites.ts"
import onNode from "./vitest.config.ts"

export default mergeConfig(
    onNode,
    defineConfig({
        test: {
            exclude: [...configDefaults.exclude, ...differentialTests],
        },
    }),
)
