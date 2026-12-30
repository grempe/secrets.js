// Which test files run where. Shared by the three Vitest configurations.

/** Run on every platform: Node, the browsers and the Workers runtime. */
export const portableTests: string[] = ["test/*.test.ts"]

/** Need Node itself: the file system, or the published 1.x and 2.x packages. */
export const nodeOnlyTests: string[] = ["test/node/*.test.ts"]
