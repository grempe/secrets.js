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
        var src = fs.readFileSync(
            path.join(__dirname, "..", "secrets.js"),
            "utf8"
        )
        var invalid = "Random number generator returned invalid data."

        // Evaluate secrets.js as a CommonJS module whose require("crypto")
        // returns `cryptoImpl` and whose `window` is `win`.
        function loadWith(cryptoImpl, win) {
            var mod = { exports: {} }
            /*eslint-disable no-new-func */
            new Function(
                "module",
                "exports",
                "require",
                "window",
                "sjcl",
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

        it("produces every non-zero 8 bit value when randomBytes() returns a Buffer", function() {
            var lib = loadWith(nodeCrypto)
            expect(distinctCoefficients(lib, 8, 20000)).toEqual(255)
        })

        it("produces every non-zero 8 bit value when randomBytes() returns a plain Uint8Array", function() {
            var lib = loadWith({
                randomBytes: function(n) {
                    return new Uint8Array(nodeCrypto.randomBytes(n))
                }
            })
            // Before the fix only 98 of 256 values were reachable.
            expect(distinctCoefficients(lib, 8, 20000)).toEqual(255)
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
            // The zero byte is skipped and redrawn.
            expect(bufOut).toEqual([
                "00000111",
                "00001001",
                "00001010",
                "00010000",
                "01100011",
                "01100100"
            ])
        })

        it("throws instead of hanging when randomBytes() only returns zeros", function() {
            expect(function() {
                loadWith({
                    randomBytes: function(n) {
                        return Buffer.alloc(n)
                    }
                })
            }).toThrowError(invalid)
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

        it("throws instead of hanging when getRandomValues() does not fill the array it is given", function() {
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
                }).toThrowError(invalid)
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
    })
}
