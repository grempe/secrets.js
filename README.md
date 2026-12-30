# secrets.js

[Shamir's secret sharing](https://en.wikipedia.org/wiki/Shamir%27s_secret_sharing) for JavaScript. A secret is split into shares, and a number of them that you choose, the threshold, is needed to get the secret back.

> **This is the `next` branch, where version 3.0 is being built.** Nothing on this branch is released, and what is here may still change. It makes and combines shares in the new format, and reads and writes the shares of 1.x and 2.x. To use the library today, install the current release.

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
- The main entry point, `secrets.js-grempe`, shown below. It passes all 372 vectors on every platform the checks run on.
- The `secrets.js-grempe/legacy` entry point, shown after it.
- The project's tools: the build, the tests and the checks at the end of this page.

Not written yet: the guide for moving from 2.x, and the full documentation of 3.0. Nothing is published to npm from this branch.

### The main entry point

`secrets.js-grempe` has nine functions, and the class `SecretsError` that every error it throws is an instance of.

```ts
import { bytesToHex, combine, hexToBytes, newShare, SecretsError, split } from "secrets.js-grempe"

const secret = hexToBytes("000102030405060708090a0b0c0d0e0f")

// Five shares. Any three of them give the secret back.
const shares = split(secret, { shares: 5, threshold: 3 })
console.log(shares.length)
// => 5
console.log(bytesToHex(combine(shares.slice(2))))
// => 000102030405060708090a0b0c0d0e0f

// A sixth share, made from three of the five. It takes the place of any other.
const sixth = newShare(6, shares.slice(0, 3))
console.log(bytesToHex(combine([sixth, ...shares.slice(3)])))
// => 000102030405060708090a0b0c0d0e0f

// Two shares are too few. These shares do not say how many are needed,
// so the error does not say it either.
try {
    combine(shares.slice(0, 2))
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code)
}
// => ERR_COMBINE_FAILED
```

A share is text. This is share 1 of the worked example in section 5 of the specification, in the two forms a share can be written in:

```ts
import { combine, inspect, normalizeShare, SecretsError } from "secrets.js-grempe"

const labelled = "v3_set57108747_share1_c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9_end"
const bare = normalizeShare(labelled, { labels: false })
console.log(bare)
// => 03000157108747c720a7b714f2de8643ed072248d43a0c11968aa424e1c5471cade8ecdae1ea27908665f9
console.log(JSON.stringify(inspect(bare)))
// => {"format":"v3","id":1,"setId":"57108747","dataBytes":32}

// Upper case, spaces and line breaks do not matter.
console.log(normalizeShare(`  ${labelled.toUpperCase()}\n`) === labelled)
// => true

// One wrong digit does. The error says which share of the list it is in.
const second = "0300025710874701a8936dbba9e58ac47fceb7cdd7721821370c5947d59e962359d0d1becdd8d36cfa2efa"
try {
    combine([second, bare.replace("c720", "c721")])
} catch (error) {
    if (error instanceof SecretsError) console.log(error.code, error.index)
}
// => ERR_SHARE_CHECKSUM 1
```

| Function | What it does |
|---|---|
| `split` | Splits a secret, a `Uint8Array` of 1 to 65,520 bytes, into shares. Its options: `shares`, how many to make, and `threshold`, how many are needed, each from 2 to 255. `padTo`, by default 16, hides the length of the secret up to the next multiple of it. `showThreshold` writes the threshold on each share when it is `true`. `labels` writes bare hex when it is `false` |
| `combine` | Returns the secret as a `Uint8Array`, from a list of 1 to 255 shares in either form and in any order |
| `newShare` | Makes the share with a given id, 1 to 255, from enough shares of a set. It takes the `labels` option |
| `inspect` | Returns what one share says of itself: its id, its set id, the length of its data, and its threshold if it shows one |
| `normalizeShare` | Returns one share in lower case with nothing extra, in the form the `labels` option asks for |
| `shareToBytes`, `bytesToShare` | Convert one share between text and bytes. The bytes of a share can be split again |
| `hexToBytes`, `bytesToHex` | Convert between hex text and bytes |

- `split` gets its random bytes from the platform's `crypto.getRandomValues()`. It throws `ERR_NO_RANDOM` if there is none, or if the first 11 bytes it draws are all zero.
- A share that shows its threshold gives a more exact error when there are too few: `ERR_TOO_FEW_SHARES`, with the number `needed` and the number `given`. By default the threshold is hidden.
- Every share is checked before any is used. Shares of different splits give `ERR_SHARE_MISMATCH`, and a share of 1.x or 2.x gives `ERR_LEGACY_SHARE`.
- `combine` and `newShare` do the same work whatever the shares contain, and whether they are accepted or not. The functions wipe their copies of the secret before they return. JavaScript gives no guarantee about timing or about erased memory: section 7 of the specification says what follows from that.
- No function is asynchronous. Splitting or combining hundreds of very large shares takes seconds, and blocks until it is done.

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
| `npm run benchmark` | Time `split` and `combine` at the sizes of the table in section 7.1 of the specification |
| `npm run timing` | Check that `combine` takes the same time whatever the threshold of the shares is, and whatever is wrong with them. It needs a machine that is doing nothing else, and is not part of `npm run check` |
| `npm run build:hermes` | Build Hermes, the engine React Native uses, from source. `npm run check` then also runs on it. Needs git, CMake and a C++ compiler |

[package.json](package.json) lists the rest. GitHub Actions runs the checks on Node.js 22, 24 and 26, the three browsers, the Workers runtime, Deno and Bun. The check on Hermes runs only on your machine.

## Security

Please report security problems privately, as the [security policy](SECURITY.md) describes. Do not open a public issue for them.

## Credits and license

secrets.js was written by Alexander Stetsyuk. This is a fork of [the original](https://github.com/amper5and/secrets.js), maintained by Glenn Rempe.

Released under the MIT License. See [LICENSE](LICENSE).
