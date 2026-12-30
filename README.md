# secrets.js

[Shamir's secret sharing](https://en.wikipedia.org/wiki/Shamir%27s_secret_sharing) for JavaScript. A secret is split into shares, and a number of them that you choose, the threshold, is needed to get the secret back.

> **This is the `next` branch, where version 3.0 is being built.** Nothing on this branch is released. It can read and write the shares of 1.x and 2.x, and it cannot make or combine shares in the new format yet. To use the library today, install the current release.

## Current release

The released version is 2.x, published on npm as [secrets.js-grempe](https://www.npmjs.com/package/secrets.js-grempe):

```bash
npm install secrets.js-grempe
```

- Its documentation is in the [README on the `main` branch](https://github.com/grempe/secrets.js/tree/main#readme).
- What changed in each version, and what has changed on this branch, is in the [changelog](CHANGELOG.md).
- Version 1.x is deprecated and gets fixes for serious security problems only.

## Version 3.0

Version 3.0 is a rewrite in TypeScript with a new share format. It is a breaking change. The design is in [docs/specification.md](docs/specification.md), and this list is a summary of it:

- **Shares are checked.** A share that was mistyped, cut short or changed, shares from different splits, and too few shares all give an error. In 1.x and 2.x most of these give a wrong secret without an error.
- **Secrets are bytes.** `split` takes a `Uint8Array` of up to 65,520 bytes and makes up to 255 shares. `combine` returns the bytes.
- **ES module only**, with type declarations, for Node.js 22.12 or later, browsers, Deno, Bun and Cloudflare Workers. For React Native it is checked on the Hermes engine alone, not inside a React Native application.
- **No dependencies.** Random bytes come only from the platform's `crypto.getRandomValues()`. Where that is missing, or returns only zeros, `split` throws an error.
- **Old shares still work** through a separate entry point, `secrets.js-grempe/legacy`, which reads and writes the shares of 1.x and 2.x.

Section 7 of the specification says what the new format protects against and what it does not. Read it before relying on 3.0.

After 3.0.0 is released, 2.x gets security fixes for 12 months and 1.x gets none.

### What is on this branch now

- The specification, and the 372 test vectors that any implementation of the format must pass, in [test/fixtures](test/fixtures).
- The project's tools: the build, the tests and the checks below.
- The error class the library throws, `SecretsError`.
- The `secrets.js-grempe/legacy` entry point, shown below.
- The arithmetic that the new format will use. Nothing exports it yet: `split`, `combine` and the rest of the main entry point are not written.

### The legacy entry point

`secrets.js-grempe/legacy` has six functions of 2.x: `share`, `combine`, `newShare`, `extractShareComponents`, `str2hex` and `hex2str`. They read the shares that 1.x and 2.x made, and make shares that 1.x and 2.x read.

```ts
import { combine, hex2str, newShare, share, str2hex } from "secrets.js-grempe/legacy"

// Two of the three shares that version 2.1.0 made of the text "hi".
const first = "80132afcfe38ac93429cf046bb3f0373b94"
const third = "80356ec4c3883465c7b4c0cbdca0d8b4d71"
console.log(hex2str(combine([first, third])))
// => hi

// A fourth share for that set.
const fourth = newShare(4, [first, third])
console.log(fourth)
// => 804c8861bab1203d0a41b10b1f3e70cecbf
console.log(hex2str(combine([fourth, third])))
// => hi

// New shares in the old format: any 3 of these 5 give the secret back.
const shares = share(str2hex("hi"), 5, 3, { bits: 8, padLength: 128 })
console.log(hex2str(combine(shares.slice(2))))
// => hi
```

What differs from 2.x:

- `bits` and `padLength` are options of `share`, with the defaults shown. There is no `init()`, `getConfig()`, `setRNG()` or `random()`.
- Every error the library throws is a `SecretsError` with a `code`, and the messages are not those of 2.x. The engine's own error for a result too long to hold passes through.
- The list of shares must be an array, and the id given to `newShare` a number or a string. 2.x converted some other values.
- `share` tests the random source in every call, where 2.x tested it in `init()`: it draws 16 bytes for nothing else, and throws if all are zero. As in 2.x it also throws once its coefficients hold 128 zero bits in a row, but it counts them within one call, where 2.x counted from one call to the next.

For the same arguments, and for `share` the same random bytes for its coefficients as 2.1.0 draws under Node, each function otherwise returns what 2.1.0 returns and throws where 2.1.0 throws. In a browser 2.1.0 draws four bytes for each coefficient, which this does not follow. The tests compare it with the published 2.1.0 and 1.2.0 at every `bits` setting from 3 to 20.

The old share format has no check. Too few shares, a share of another secret or a changed share can give a wrong secret and no error.

## Working on this branch

```bash
mise install
npm ci
npm run check
```

[mise](https://mise.jdx.dev) installs the versions of Node.js, Deno, Bun and the workflow linters that [.tool-versions](.tool-versions) pins. It is optional. Without it you need Node.js 22.19 or later, and `npm run check` reports whatever else it cannot find as skipped.

`npm run check` runs everything that can run on your machine. The parts can be run on their own:

| Command | What it does |
|---|---|
| `npm test` | The tests on Node.js, which fail below 100% coverage of `src/` |
| `npm run test:browser` | The tests in Chromium, Firefox and WebKit. Install them first with `npx playwright install`. On Linux that is `npx playwright install --with-deps` |
| `npm run test:workers` | The tests in the Cloudflare Workers runtime |
| `npm run test:mutation` | Mutation tests |
| `npm run lint` | Lint and format check. `npm run format` fixes what it can |
| `npm run typecheck` | Type check |
| `npm run build` | Build the package into `dist/` |
| `npm run check:package` | Check the contents and types of the package that would be published. Run `npm run build` first |
| `npm run check:bundlers` | Build and run a small application with webpack, Vite, esbuild and Rollup. Run `npm run build` first |
| `npm run build:hermes` | Build Hermes, the engine React Native uses, from source. `npm run check` then also runs on it. Needs git, CMake and a C++ compiler |

[package.json](package.json) lists the rest. GitHub Actions runs the checks on Node.js 22, 24 and 26, the three browsers, the Workers runtime, Deno and Bun. The check on Hermes runs only on your machine.

## Security

Please report security problems privately, as the [security policy](SECURITY.md) describes. Do not open a public issue for them.

## Credits and license

secrets.js was written by Alexander Stetsyuk. This is a fork of [the original](https://github.com/amper5and/secrets.js), maintained by Glenn Rempe.

Released under the MIT License. See [LICENSE](LICENSE).
