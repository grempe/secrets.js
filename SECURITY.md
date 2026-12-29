# Security Policy

## Supported versions

| Version | Status |
| --- | --- |
| 2.0.1 and later 2.x releases | Supported |
| 1.1.1 and later 1.x releases | Security fixes only |
| 2.0.0, 1.1.0, 1.0.0 | Not supported. Please upgrade. |

The 1.x and 2.x lines keep their interface and share format. Shares created by any released version can be combined by any other.

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue or pull request for them.

Use GitHub's private vulnerability reporting for this repository:

https://github.com/grempe/secrets.js/security/advisories/new

It helps to include:

- the version of `secrets.js-grempe` you are using
- where it runs: Node.js version, browser, bundler, React Native or another runtime
- where `crypto` comes from in that environment, if it is a shim or polyfill
- the smallest example that shows the problem
- what an attacker could learn or change

This project is maintained on a best-effort basis. You will get a reply as soon as the maintainer is able to look at the report. Fixes are released for the supported versions above, and reporters are credited in the advisory unless they ask not to be.

Published advisories are listed at https://github.com/grempe/secrets.js/security/advisories

## Known limitations

These are properties of the design in the 1.x and 2.x lines. They are documented here so that they are not a surprise, and they are not treated as vulnerabilities.

- **Shares are not authenticated.** A share that has been altered, truncated or swapped for a share from another secret combines to a wrong result without an error. If you need to detect this, store a hash or MAC of the secret, or of each share, alongside the shares.
- **Share length reveals secret length.** Secrets are zero-padded to a multiple of 128 bits by default, so the length is only revealed to that granularity.
- **Fewer shares than the threshold give no error.** `combine()` cannot know the threshold and returns a wrong result.
- **Not constant time.** The field arithmetic uses lookup tables and data-dependent branches, and secrets are held in JavaScript strings that cannot be wiped from memory.
- **`testRandom` is not random.** The `"testRandom"` generator exists for the test suite. Never select it in an application.
- **Custom random number generators are your responsibility.** `setRNG()` checks the format of the output, not its quality.
