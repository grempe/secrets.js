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
