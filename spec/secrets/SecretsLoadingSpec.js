/*eslint-env node, browser, jasmine */
/*global describe, it, expect */

// How the library finds a random source in the environments it is loaded in.
// See https://github.com/grempe/secrets.js/issues/20
//
// These specs evaluate the file under a controlled set of globals, so they
// only run under Node.js.

if (typeof require === "function" && typeof module === "object") {
    describe("Loading", function() {
        "use strict"

        var fs = require("fs")
        var path = require("path")
        var nodeCrypto = require("crypto")
        // SECRETS_JS selects the build under test, for example secrets.min.js.
        var src = fs.readFileSync(
            path.join(
                __dirname,
                "..",
                "..",
                process.env.SECRETS_JS || "secrets.js"
            ),
            "utf8"
        )

        var webCrypto = {
            getRandomValues: function(arr) {
                var bytes = nodeCrypto.randomBytes(arr.length * 4),
                    i

                for (i = 0; i < arr.length; i++) {
                    arr[i] = bytes.readUInt32LE(i * 4)
                }

                return arr
            }
        }

        var nodeLike = {
            randomBytes: function(n) {
                return nodeCrypto.randomBytes(n)
            }
        }

        // Evaluates the library with exactly the globals given in `env`.
        // Anything not given is undefined, including the real global crypto.
        //   env.kind        "commonjs", "amd" or "global"
        //   env.required    what require("crypto") returns (commonjs)
        //   env.root        the object `this` refers to (global)
        //   env.globalThis, env.self, env.window, env.global
        function load(env) {
            var mod = { exports: {} },
                defined,
                define

            if (env.kind === "amd") {
                define = function(deps, factory) {
                    defined = factory()
                }
                define.amd = {}
            }

            /*eslint-disable no-new-func */
            new Function(
                "module",
                "exports",
                "require",
                "define",
                "globalThis",
                "self",
                "window",
                "global",
                src
            ).call(
                env.root || {},
                env.kind === "commonjs" ? mod : undefined,
                env.kind === "commonjs" ? mod.exports : undefined,
                function() {
                    return env.required
                },
                define,
                env.globalThis,
                env.self,
                env.window,
                env.global
            )
            /*eslint-enable no-new-func */

            if (env.kind === "amd") {
                return defined
            }

            return env.kind === "commonjs" ? mod.exports : env.root.secrets
        }

        function roundTrips(lib) {
            var key = lib.random(256),
                shares = lib.share(key, 5, 3)

            return lib.combine(shares.slice(1, 4)) === key
        }

        it("uses crypto.randomBytes() from require('crypto') under CommonJS", function() {
            var lib = load({ kind: "commonjs", required: nodeLike })

            expect(lib.getConfig().typeCSPRNG).toEqual("nodeCryptoRandomBytes")
            expect(roundTrips(lib)).toEqual(true)
        })

        it("prefers require('crypto') over the global crypto object when both work", function() {
            var lib = load({
                kind: "commonjs",
                required: nodeLike,
                globalThis: { crypto: webCrypto }
            })

            expect(lib.getConfig().typeCSPRNG).toEqual("nodeCryptoRandomBytes")
        })

        it("uses the crypto object of `this` when loaded as a plain script", function() {
            var root = { crypto: webCrypto },
                lib = load({ kind: "global", root: root })

            expect(lib).toBe(root.secrets)
            expect(lib.getConfig().typeCSPRNG).toEqual(
                "browserCryptoGetRandomValues"
            )
            expect(roundTrips(lib)).toEqual(true)
        })

        it("falls back to the global crypto object when loaded by an AMD loader", function() {
            // Bundlers such as webpack take this branch. The wrapper passes
            // no crypto object to the factory, which made 2.0.0 throw.
            var lib = load({ kind: "amd", globalThis: { crypto: webCrypto } })

            expect(lib.getConfig().typeCSPRNG).toEqual(
                "browserCryptoGetRandomValues"
            )
            expect(roundTrips(lib)).toEqual(true)
        })

        it("falls back to the global crypto object when require('crypto') is an empty module", function() {
            // What a bundler configured with `crypto: false` provides.
            var lib = load({
                kind: "commonjs",
                required: {},
                globalThis: { crypto: webCrypto }
            })

            expect(lib.getConfig().typeCSPRNG).toEqual(
                "browserCryptoGetRandomValues"
            )
            expect(roundTrips(lib)).toEqual(true)
        })

        it("falls back when require('crypto') returns nothing at all", function() {
            var values = [undefined, null, false, 0, ""],
                i,
                lib

            for (i = 0; i < values.length; i++) {
                lib = load({
                    kind: "commonjs",
                    required: values[i],
                    globalThis: { crypto: webCrypto }
                })
                expect(lib.getConfig().typeCSPRNG).toEqual(
                    "browserCryptoGetRandomValues"
                )
            }
        })

        it("finds the global scope as self, window or global when globalThis is missing", function() {
            var names = ["self", "window", "global"],
                env,
                i

            for (i = 0; i < names.length; i++) {
                env = { kind: "amd" }
                env[names[i]] = { crypto: webCrypto }
                expect(load(env).getConfig().typeCSPRNG).toEqual(
                    "browserCryptoGetRandomValues"
                )
            }
        })

        it("accepts msCrypto, the name Internet Explorer 11 uses", function() {
            var lib = load({ kind: "amd", window: { msCrypto: webCrypto } })

            expect(lib.getConfig().typeCSPRNG).toEqual(
                "browserCryptoGetRandomValues"
            )
            expect(roundTrips(lib)).toEqual(true)
        })

        it("still refuses to load when there is no random source anywhere", function() {
            expect(function() {
                load({ kind: "amd" })
            }).toThrowError("Initialization failed.")

            expect(function() {
                load({ kind: "commonjs", required: {} })
            }).toThrowError("Initialization failed.")

            expect(function() {
                load({ kind: "commonjs", required: {}, globalThis: {} })
            }).toThrowError("Initialization failed.")

            expect(function() {
                load({
                    kind: "commonjs",
                    required: {},
                    globalThis: { crypto: {} }
                })
            }).toThrowError("Initialization failed.")
        })

        it("does not fall back to a global crypto object that is stuck at zero", function() {
            expect(function() {
                load({
                    kind: "amd",
                    globalThis: {
                        crypto: {
                            getRandomValues: function(arr) {
                                return arr
                            }
                        }
                    }
                })
            }).toThrowError(/Output is always zero/)
        })
    })
}
