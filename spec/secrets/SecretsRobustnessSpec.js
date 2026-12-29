/*eslint-env node, browser, jasmine */
/*global secrets, describe, it, expect, beforeEach */

describe("Robustness", function() {
    "use strict"

    var key

    beforeEach(function() {
        secrets.init()
        key = secrets.random(128)
    })

    describe("a failed init()", function() {
        var badArguments = [[2], [21], [1.5], ["8"], [-8], [8, "nope"]]

        it("leaves the previous configuration in place", function() {
            var before, i

            secrets.init(10)
            before = secrets.getConfig()

            for (i = 0; i < badArguments.length; i++) {
                /*eslint-disable no-loop-func */
                expect(function() {
                    secrets.init.apply(secrets, badArguments[i])
                }).toThrowError()
                /*eslint-enable no-loop-func */
                expect(secrets.getConfig()).toEqual(before)
            }
        })

        it("leaves the library able to share and combine", function() {
            var shares, i

            for (i = 0; i < badArguments.length; i++) {
                /*eslint-disable no-loop-func */
                expect(function() {
                    secrets.init.apply(secrets, badArguments[i])
                }).toThrowError()
                /*eslint-enable no-loop-func */

                shares = secrets.share(key, 5, 3)
                expect(secrets.combine(shares.slice(0, 3))).toEqual(key)
            }
        })

        it("does not make a later combine() return a wrong secret", function() {
            // Before the fix the configuration was empty after the failed
            // call, and combine() parsed the shares with the wrong id width.
            var shares = secrets.share(key, 5, 3)

            expect(function() {
                secrets.init(2)
            }).toThrowError()

            expect(secrets.combine(shares.slice(2, 5))).toEqual(key)
        })

        it("keeps a custom RNG that was set before the call", function() {
            var calls = 0

            secrets.setRNG(function(bits) {
                var out = "",
                    i

                calls++

                for (i = 0; i < bits; i++) {
                    out += (i + calls) % 2
                }

                return out
            })

            expect(function() {
                secrets.init(2)
            }).toThrowError()

            calls = 0
            secrets.share(key, 3, 2)
            expect(calls).toBeGreaterThan(0)
        })
    })

    describe("combine()", function() {
        it("throws when shares have different lengths", function() {
            var shares = secrets.share(key, 5, 3)

            expect(function() {
                secrets.combine([shares[0], shares[1], shares[2].slice(0, -2)])
            }).toThrowError("Mismatched shares: Different lengths.")

            expect(function() {
                secrets.combine([shares[0], shares[1].slice(0, -1), shares[2]])
            }).toThrowError("Mismatched shares: Different lengths.")

            expect(function() {
                secrets.combine([shares[0] + "00", shares[1], shares[2]])
            }).toThrowError("Mismatched shares: Different lengths.")
        })

        it("throws when shares of two secrets with different padding are mixed", function() {
            var short = secrets.share(key, 3, 2),
                long = secrets.share(key, 3, 2, 1024)

            expect(function() {
                secrets.combine([short[0], long[1]])
            }).toThrowError("Mismatched shares: Different lengths.")
        })

        it("accepts every share that newShare() makes, at every bits setting", function() {
            // newShare() can return a share that is longer than the shares
            // it was made from, with zeros at the front. This happens when
            // the number of bits is not a multiple of 4.
            var bits, shares, first, second, third, again, sets, i

            for (bits = 3; bits <= 20; bits++) {
                secrets.init(bits)
                shares = secrets.share(key, 4, 2)
                first = secrets.newShare(5, shares)
                second = secrets.newShare(6, [shares[0], first])
                third = secrets.newShare(7, [first, second])
                again = secrets.newShare(1, [shares[1], second])
                sets = [
                    [shares[0], first],
                    [first, second],
                    [second, third],
                    [shares[3], third],
                    [again, shares[2]],
                    [shares[0], again, third],
                    shares.concat([first, second, third, again])
                ]

                for (i = 0; i < sets.length; i++) {
                    expect(secrets.combine(sets[i])).toEqual(key)
                }
            }
        })

        it("accepts extra zeros at the front of a share when bits is not a multiple of 4", function() {
            var shares, padded

            secrets.init(10)
            shares = secrets.share(key, 5, 3)
            // One character for the bits, three for the id, then the data.
            padded = shares[1].slice(0, 4) + "0000" + shares[1].slice(4)

            expect(secrets.combine([shares[0], padded, shares[2]])).toEqual(key)
            // The same share, with and without the extra zeros.
            expect(
                secrets.combine([shares[0], shares[1], padded, shares[2]])
            ).toEqual(key)
        })

        it("throws for any difference in length when bits is a multiple of 4", function() {
            var message = "Mismatched shares: Different lengths.",
                settings = [4, 8, 12, 16, 20],
                check = function(list) {
                    expect(function() {
                        secrets.combine(list)
                    }).toThrowError(message)
                },
                shares,
                start,
                i

            for (i = 0; i < settings.length; i++) {
                secrets.init(settings[i])
                shares = secrets.share(key, 5, 3)
                // Where the data starts: after the bits and the id.
                start = 1 + secrets.getConfig().maxShares.toString(16).length

                // One digit lost at the end, with three shares and with two.
                check([shares[0], shares[1].slice(0, -1), shares[2]])
                check([shares[3].slice(0, -1), shares[4]])
                // One digit lost at the front.
                check([shares[0], shares[1].slice(0, start) + shares[1].slice(start + 1), shares[2]])
                // One zero added at the front.
                check([shares[0], shares[1].slice(0, start) + "0" + shares[1].slice(start), shares[2]])
            }
        })

        it("still accepts the same share more than once", function() {
            var shares = secrets.share(key, 5, 3)

            expect(
                secrets.combine([shares[0], shares[0], shares[1], shares[2]])
            ).toEqual(key)

            // Hex digits may be written in either case.
            expect(
                secrets.combine([
                    shares[0],
                    shares[1],
                    shares[0].toUpperCase(),
                    shares[2],
                    shares[1].toUpperCase()
                ])
            ).toEqual(key)
        })

        it("throws when shares from two splits of one secret have the same id", function() {
            // Each call to share() uses new random coefficients, so its
            // shares only combine with each other. Up to 2.0.1 and 1.1.1
            // this returned the key when the first split came first.
            var message = "Mismatched shares: Different data for the same id.",
                first = secrets.share(key, 5, 3),
                second = secrets.share(key, 5, 3)

            expect(function() {
                secrets.combine(first.slice(0, 3).concat(second.slice(0, 3)))
            }).toThrowError(message)

            expect(function() {
                secrets.combine(first.concat([second[0]]))
            }).toThrowError(message)
        })

        it("throws when two shares have the same id and different data", function() {
            var message = "Mismatched shares: Different data for the same id.",
                shares = secrets.share(key, 5, 3),
                other = secrets.share(secrets.random(128), 5, 3),
                last = shares[1].slice(-1),
                altered = shares[1].slice(0, -1) + (last === "0" ? "1" : "0")

            // A share of another secret, whichever of the two comes first.
            expect(function() {
                secrets.combine(shares.concat([other[0]]))
            }).toThrowError(message)

            expect(function() {
                secrets.combine([other[0]].concat(shares))
            }).toThrowError(message)

            // A copy of a share with one digit changed.
            expect(function() {
                secrets.combine([shares[0], shares[1], shares[2], altered])
            }).toThrowError(message)

            expect(function() {
                secrets.newShare(9, [shares[0], altered, shares[1], shares[2]])
            }).toThrowError(message)
        })

        it("accepts a share given as a String object", function() {
            var shares = secrets.share(key, 5, 3)

            /*eslint-disable no-new-wrappers */
            expect(
                secrets.combine([
                    new String(shares[0]),
                    shares[1],
                    new String(shares[2])
                ])
            ).toEqual(key)
            expect(
                secrets.extractShareComponents(new String(shares[1])).id
            ).toEqual(2)
            /*eslint-enable no-new-wrappers */
        })

        it("combines shares made with another bits setting, and keeps that setting", function() {
            var shares

            secrets.init(10)
            shares = secrets.share(key, 5, 3)
            secrets.init(8)

            expect(secrets.combine(shares.slice(1, 4))).toEqual(key)
            expect(secrets.getConfig().bits).toEqual(10)
        })

        it("throws a clear error for a share that is not a string", function() {
            var values = [42, null, undefined, {}, ["801ab"], true],
                i

            for (i = 0; i < values.length; i++) {
                /*eslint-disable no-loop-func */
                expect(function() {
                    secrets.combine([values[i]])
                }).toThrowError("Invalid share : Share must be a string.")
                /*eslint-enable no-loop-func */
            }
        })
    })

    describe("extractShareComponents()", function() {
        it("throws a clear error for a share that is not a string", function() {
            expect(function() {
                secrets.extractShareComponents(42)
            }).toThrowError("Invalid share : Share must be a string.")

            expect(function() {
                secrets.extractShareComponents()
            }).toThrowError("Invalid share : Share must be a string.")
        })

        it("never puts the share in an error message", function() {
            var share = secrets.share(key, 3, 2)[0],
                data = share.slice(3),
                broken = [
                    "Z" + share.slice(1),
                    "2" + share.slice(1),
                    share.slice(0, 1) + "zz" + data,
                    share.slice(0, 1) + "00" + data,
                    share + "zz",
                    share.slice(0, 3) + "g" + data,
                    " " + share,
                    share + " ",
                    "0" + share.slice(1)
                ],
                threw = 0,
                i

            for (i = 0; i < broken.length; i++) {
                try {
                    secrets.extractShareComponents(broken[i])
                } catch (e) {
                    threw++
                    expect(e.message.indexOf(data)).toEqual(-1)
                    expect(e.message.indexOf(data.slice(0, 8))).toEqual(-1)
                }
            }

            expect(threw).toEqual(broken.length)
        })
    })

    describe("newShare()", function() {
        it("throws the documented error when the id is missing", function() {
            var shares = secrets.share(key, 3, 2)

            expect(function() {
                secrets.newShare(undefined, shares)
            }).toThrowError(
                "Invalid 'id' or 'shares' Array argument to newShare()."
            )

            expect(function() {
                secrets.newShare(null, shares)
            }).toThrowError(
                "Invalid 'id' or 'shares' Array argument to newShare()."
            )
        })
    })
})
