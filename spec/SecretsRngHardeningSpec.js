/*eslint-env node, browser, jasmine */

// Regression tests for https://github.com/grempe/secrets.js/issues/108
// These load a private copy of the library with a substitute `crypto`
// module, so they only run under Node.js.

if (typeof require === "function" && typeof module === "object") {
    describe("RNG hardening", function() {
        "use strict"

        var fs = require("fs")
        var path = require("path")
        var nodeCrypto = require("crypto")
        // SECRETS_JS selects the build under test, for example secrets.min.js.
        var src = fs.readFileSync(
            path.join(__dirname, "..", process.env.SECRETS_JS || "secrets.js"),
            "utf8"
        )
        var invalid = "Random number generator returned invalid data."

        // Evaluate secrets.js as a CommonJS module whose require("crypto")
        // returns `cryptoImpl` and whose `window` is `win`. The other names
        // for the global scope are hidden, so that the real global crypto
        // object of Node.js cannot be picked up instead.
        function loadWith(cryptoImpl, win) {
            var mod = { exports: {} }
            /*eslint-disable no-new-func */
            new Function(
                "module",
                "exports",
                "require",
                "window",
                "sjcl",
                "self",
                "globalThis",
                "global",
                src
            ).call(
                {},
                mod,
                mod.exports,
                function() {
                    return cryptoImpl
                },
                win,
                win && win.sjcl
            )
            /*eslint-enable no-new-func */
            return mod.exports
        }

        function distinctCoefficients(lib, bits, samples) {
            var rng = lib._getRNG("nodeCryptoRandomBytes"),
                seen = {},
                count = 0,
                i,
                v

            for (i = 0; i < samples; i++) {
                v = parseInt(rng(bits), 2)
                if (!seen[v]) {
                    seen[v] = true
                    count++
                }
            }
            return count
        }

        it("produces every 8 bit value, including zero, when randomBytes() returns a Buffer", function() {
            var lib = loadWith(nodeCrypto)
            expect(distinctCoefficients(lib, 8, 20000)).toEqual(256)
        })

        it("produces every 8 bit value, including zero, when randomBytes() returns a plain Uint8Array", function() {
            var lib = loadWith({
                randomBytes: function(n) {
                    return new Uint8Array(nodeCrypto.randomBytes(n))
                }
            })
            // Before the fix only 98 of 256 values were reachable.
            expect(distinctCoefficients(lib, 8, 20000)).toEqual(256)
        })

        it("produces unbiased 10 and 16 bit values when randomBytes() returns a plain Uint8Array", function() {
            var lib = loadWith({
                randomBytes: function(n) {
                    return new Uint8Array(nodeCrypto.randomBytes(n))
                }
            })
            // Before the fix only about 40 of 1024 values were reachable at 10 bits.
            expect(distinctCoefficients(lib, 10, 20000)).toBeGreaterThan(1000)
            expect(distinctCoefficients(lib, 16, 20000)).toBeGreaterThan(15000)
        })

        it("gives the same bits for a Buffer and a Uint8Array holding the same bytes", function() {
            var bytes = [0, 7, 9, 10, 16, 99, 100, 200, 255, 1, 128, 37]
            var pos = 0
            function next(n) {
                var out = bytes.slice(pos, pos + n)
                pos = (pos + n) % bytes.length
                return out
            }
            var asBuffer = loadWith({
                randomBytes: function(n) {
                    return Buffer.from(next(n))
                }
            })
            // loading runs the self-test, which consumes bytes
            pos = 0
            var bufOut = []
            var rng = asBuffer._getRNG("nodeCryptoRandomBytes")
            for (var i = 0; i < 6; i++) {
                bufOut.push(rng(8))
            }

            pos = 0
            var asU8 = loadWith({
                randomBytes: function(n) {
                    return new Uint8Array(next(n))
                }
            })
            // loading runs the self-test, which consumes bytes
            pos = 0
            var u8Out = []
            rng = asU8._getRNG("nodeCryptoRandomBytes")
            for (i = 0; i < 6; i++) {
                u8Out.push(rng(8))
            }

            expect(u8Out).toEqual(bufOut)
            // Fixed vector, so the encoding cannot drift from 2.0.0.
            // The zero byte is a valid value and is returned, not redrawn.
            expect(bufOut).toEqual([
                "00000000",
                "00000111",
                "00001001",
                "00001010",
                "00010000",
                "01100011"
            ])
        })

        it("refuses to initialize when randomBytes() only returns zeros", function() {
            expect(function() {
                loadWith({
                    randomBytes: function(n) {
                        return Buffer.alloc(n)
                    }
                })
            }).toThrowError(/Output is always zero/)
        })

        it("uses getRandomValues() when randomBytes() is not available", function() {
            var lib = loadWith(
                {},
                {
                    crypto: {
                        getRandomValues: function(arr) {
                            return nodeCrypto.getRandomValues(arr)
                        }
                    }
                }
            )
            var key = lib.random(256)

            expect(lib.getConfig().typeCSPRNG).toEqual(
                "browserCryptoGetRandomValues"
            )
            expect(lib.combine(lib.share(key, 5, 3).slice(1, 4))).toEqual(key)
        })

        it("refuses to initialize when getRandomValues() does not fill the array it is given", function() {
            var bad = [
                // fills a different array and returns it
                function(arr) {
                    return nodeCrypto.getRandomValues(
                        new Uint32Array(arr.length)
                    )
                },
                // does nothing
                function() {},
                function(arr) {
                    return arr
                }
            ]

            bad.forEach(function(getRandomValues) {
                expect(function() {
                    loadWith({}, { crypto: { getRandomValues: getRandomValues } })
                }).toThrowError(/Output is always zero/)
            })
        })

        it("refuses random() output when a custom RNG returns junk after passing the self-test", function() {
            var lib = loadWith(nodeCrypto),
                good = lib._getRNG("nodeCryptoRandomBytes"),
                broken = false

            lib.setRNG(function(bits) {
                return broken ? "" : good(bits)
            })
            broken = true

            expect(function() {
                lib.random(128)
            }).toThrowError(invalid)
        })

        it("refuses to initialize when randomBytes() returns something that is not bytes", function() {
            var bad = [
                function() {
                    return "c8"
                },
                function() {
                    return Promise.resolve(new Uint8Array(1))
                },
                function(n) {
                    return new Uint8Array(n + 1)
                },
                function() {
                    return [256]
                },
                function() {
                    return [1.5]
                },
                function() {
                    return ["200"]
                },
                function() {
                    return undefined
                }
            ]

            bad.forEach(function(randomBytes) {
                expect(function() {
                    loadWith({ randomBytes: randomBytes })
                }).toThrowError(invalid)
            })
        })

        it("refuses to share when a custom RNG returns junk after passing the self-test", function() {
            var lib = loadWith(nodeCrypto),
                good = lib._getRNG("nodeCryptoRandomBytes"),
                broken = false

            lib.setRNG(function(bits) {
                return broken ? new Array(bits + 1).join("x") : good(bits)
            })
            broken = true

            // Before the fix every share was the secret in plain text.
            expect(function() {
                lib.share("deadbeefcafe", 3, 2)
            }).toThrowError(invalid)
        })

        it("refuses a custom RNG whose output contains non binary characters after a valid prefix", function() {
            var lib = loadWith(nodeCrypto)

            expect(function() {
                lib.setRNG(function() {
                    return "1NaN0000"
                })
            }).toThrowError(/Binary string output not parseable/)
        })

        it("refuses a custom RNG that only ever returns zeros", function() {
            var lib = loadWith(nodeCrypto)

            expect(function() {
                lib.setRNG(function(bits) {
                    return new Array(bits + 1).join("0")
                })
            }).toThrowError(/Output is always zero/)
        })

        it("accepts a uniform custom RNG that sometimes returns zero", function() {
            var lib = loadWith(nodeCrypto),
                calls = 0

            expect(
                lib.setRNG(function(bits) {
                    calls++
                    // zero on the first few calls, as a uniform RNG will do
                    // about once in every 256 calls at 8 bits.
                    return calls < 6
                        ? new Array(bits + 1).join("0")
                        : new Array(bits + 1).join("1")
                })
            ).toEqual(true)
        })

        it("still accepts the signed words returned by the SJCL fallback", function() {
            // Minimal stand-in for sjcl.random, which returns signed 32 bit
            // integers. The library replaces sjcl.random with `new sjcl.prng()`.
            function Prng() {}
            Prng.prototype.isReady = function() {
                return 2
            }
            Prng.prototype.startCollectors = function() {}
            Prng.prototype.randomWords = function(n) {
                var out = [],
                    i
                for (i = 0; i < n; i++) {
                    out.push(nodeCrypto.randomBytes(4).readInt32BE(0))
                }
                return out
            }

            var lib = loadWith({}, { sjcl: { random: new Prng(), prng: Prng } })
            var key = lib.random(256)

            expect(lib.getConfig().typeCSPRNG).toEqual("browserSJCLRandom")
            expect(lib.combine(lib.share(key, 5, 3).slice(1, 4))).toEqual(key)
        })

        // Regression tests for https://github.com/grempe/secrets.js/issues/107
        // Coefficients must be uniform over the whole field, zero included.
        // If zero never occurs, each share rules out one value of the secret.

        // Coefficient of a 2-of-2 split at 8 bits is the first share's data
        // XOR the padded secret, because the first share has id 1.
        function coefficientsOf(lib, splits) {
            var out = [],
                r,
                i,
                secret,
                padded,
                y

            for (r = 0; r < splits; r++) {
                secret = nodeCrypto.randomBytes(15)
                padded = Buffer.concat([Buffer.from([1]), secret])
                y = Buffer.from(
                    lib.share(secret.toString("hex"), 2, 2)[0].slice(3),
                    "hex"
                )
                for (i = 0; i < 16; i++) {
                    out.push(y[i] ^ padded[i])
                }
            }
            return out
        }

        it("draws zero coefficients at the uniform rate with randomBytes()", function() {
            var lib = loadWith(nodeCrypto),
                zeros = coefficientsOf(lib, 4000).filter(function(c) {
                    return c === 0
                }).length

            // 64000 draws, expected 250, standard deviation about 16.
            expect(zeros).toBeGreaterThan(150)
            expect(zeros).toBeLessThan(350)
        })

        it("draws zero coefficients at the uniform rate with getRandomValues()", function() {
            var lib = loadWith(
                    {},
                    {
                        crypto: {
                            getRandomValues: function(arr) {
                                return nodeCrypto.getRandomValues(arr)
                            }
                        }
                    }
                ),
                zeros = coefficientsOf(lib, 4000).filter(function(c) {
                    return c === 0
                }).length

            expect(lib.getConfig().typeCSPRNG).toEqual(
                "browserCryptoGetRandomValues"
            )
            expect(zeros).toBeGreaterThan(150)
            expect(zeros).toBeLessThan(350)
        })

        it("lets a share symbol take every value for a fixed secret, so no value can be ruled out", function() {
            var lib = loadWith(nodeCrypto),
                seen = {},
                count = 0,
                i,
                v

            for (i = 0; i < 6000; i++) {
                // One symbol of the first share. Before the fix this never
                // equalled the secret symbol 0xab.
                v = lib.share("ab", 2, 2)[0].slice(-2)
                if (!seen[v]) {
                    seen[v] = true
                    count++
                }
            }

            expect(count).toEqual(256)
            expect(seen.ab).toEqual(true)
        })

        it("splits and combines correctly when coefficients are zero", function() {
            var lib = loadWith(nodeCrypto),
                good = lib._getRNG("nodeCryptoRandomBytes"),
                calls = 0,
                secret = "0123456789abcdef0123456789abcdef",
                shares

            // Every other coefficient is zero, including the highest one of
            // each polynomial, but never 128 zero bits in a row.
            lib.setRNG(function(bits) {
                calls++
                return calls % 2 ? new Array(bits + 1).join("0") : good(bits)
            })

            shares = lib.share(secret, 6, 4)

            expect(lib.combine(shares.slice(0, 4))).toEqual(secret)
            expect(lib.combine(shares.slice(2, 6))).toEqual(secret)
            expect(
                lib.combine([shares[5], shares[0], shares[3], shares[1]])
            ).toEqual(secret)
            expect(
                lib.combine([
                    lib.newShare(9, shares.slice(0, 4)),
                    shares[1],
                    shares[4],
                    shares[2]
                ])
            ).toEqual(secret)
        })

        it("accepts a short run of zero draws from a custom RNG", function() {
            var lib = loadWith(nodeCrypto),
                good = lib._getRNG("nodeCryptoRandomBytes"),
                calls = 0,
                secret = "deadbeefcafe",
                shares

            // 15 zero draws in a row at 8 bits is 120 bits, under the limit.
            // The draws on either side are fixed non-zero values, so the run
            // is exactly 15 draws long on every test run.
            lib.setRNG(function(bits) {
                calls++
                if (calls === 1 || calls === 17) {
                    return new Array(bits + 1).join("1")
                }
                return calls <= 16 ? new Array(bits + 1).join("0") : good(bits)
            })

            shares = lib.share(secret, 3, 2)
            expect(lib.combine(shares.slice(1, 3))).toEqual(secret)
        })

        it("refuses to share when a custom RNG gets stuck at zero after passing the self-test", function() {
            var lib = loadWith(nodeCrypto),
                good = lib._getRNG("nodeCryptoRandomBytes"),
                stuck = false

            lib.setRNG(function(bits) {
                return stuck ? new Array(bits + 1).join("0") : good(bits)
            })
            stuck = true

            // All zero coefficients would make every share the secret.
            expect(function() {
                lib.share("deadbeefcafe", 3, 2)
            }).toThrowError(invalid)
            expect(function() {
                lib.random(256)
            }).toThrowError(invalid)
        })

        it("refuses to share when randomBytes() gets stuck at zero after loading", function() {
            var stuck = false,
                lib = loadWith({
                    randomBytes: function(n) {
                        return stuck ? Buffer.alloc(n) : nodeCrypto.randomBytes(n)
                    }
                })

            stuck = true

            expect(function() {
                lib.share("deadbeefcafe", 3, 2)
            }).toThrowError(invalid)
        })

        it("uses an all zero draw from the SJCL fallback as a zero coefficient", function() {
            // In 1.1.0 an all zero draw came back as null, became a NaN
            // coefficient and made the matching share symbol equal the secret
            // for every share. A zero coefficient is valid, and the shares
            // must still combine.
            var calls = 0
            function Prng() {}
            Prng.prototype.isReady = function() {
                return 2
            }
            Prng.prototype.startCollectors = function() {}
            Prng.prototype.randomWords = function(n) {
                var out = [],
                    i
                calls++
                for (i = 0; i < n; i++) {
                    out.push(
                        calls % 2 ? 0 : nodeCrypto.randomBytes(4).readInt32BE(0)
                    )
                }
                return out
            }

            var lib = loadWith({}, { sjcl: { random: new Prng(), prng: Prng } })
            var secret = "0123456789abcdef0123456789abcdef"
            var shares = lib.share(secret, 6, 4)

            expect(lib.getConfig().typeCSPRNG).toEqual("browserSJCLRandom")
            shares.forEach(function(share) {
                expect(share).toMatch(/^8[0-9a-f]+$/)
            })
            expect(lib.combine(shares.slice(1, 5))).toEqual(secret)
            expect(lib.combine([shares[5], shares[0], shares[3], shares[2]])).toEqual(secret)
        })
    })
}
