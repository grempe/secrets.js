// Loaded before every test file in the mutation tests, and only there
// (vitest.mutation.config.ts). It makes fast-check produce the same input
// in every run, so that a mutant is killed in every run or in none.
import * as fc from "fast-check"

fc.configureGlobal({ seed: 20_261_230 })
