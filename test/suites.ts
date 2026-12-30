// Which test files run where. Shared by the Vitest configurations.

/** Run on every platform: Node, the browsers and the Workers runtime. */
export const portableTests: string[] = ["test/*.test.ts"]

/** Need Node itself: the file system, or the published 1.x and 2.x packages. */
export const nodeOnlyTests: string[] = ["test/node/*.test.ts"]

/**
 * Among the Node tests: those that compare with the published packages on
 * input that fast-check makes up anew each run. The mutation tests leave
 * them out (vitest.mutation.config.ts).
 */
export const differentialTests: string[] = ["test/node/legacy-differential.test.ts"]

/**
 * The tests whose whole input fast-check makes up anew each run. The
 * mutation tests leave them out as well: every mutant has to be killed by a
 * test that does the same thing every time.
 */
export const propertyTests: string[] = ["test/properties.test.ts"]

/**
 * The test of the documentation. It runs each sample as a program of its
 * own, where no mutant is switched on, so it can kill none; and it would
 * run again for every mutant of the code that runs when a module loads. The
 * mutation tests leave it out too.
 */
export const documentTests: string[] = ["test/node/readme.test.ts"]

/**
 * The rule on the text of the no-branch code. It reads the source files,
 * and the mutation tests put their own copy in that place, full of the
 * conditional expressions the rule forbids. It runs none of the library's
 * code, so it could kill no mutant. The mutation tests leave it out.
 */
export const sourceTextTests: string[] = ["test/node/no-branch.test.ts"]
