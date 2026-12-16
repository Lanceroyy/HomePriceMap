const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ctx = { document: { getElementById() { return null; } } };
for (const file of ["mortgage.js", "affordability.js"]) {
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8"), ctx);
}
const { budgetEstimate, matchingPlaces, mortgageEstimate } = ctx;

test("the ceiling covers the last whole dollar and cash, without rounding a payment up into budget", () => {
  assert.equal(budgetEstimate(72000, 25, 500, 0, 0, 30).price, 360000);
  assert.equal(budgetEstimate(72000, 25, 1499.75, 99.99, 0, 30).price, 900000);
  for (const rate of [0, 0.001, 6, 7.125, 12]) {
    for (const down of [0, 3.5, 20, 95]) {
      for (const term of [10, 15, 20, 30]) {
        const result = budgetEstimate(75000, 28, 450, down, rate, term);
        assert.equal(result.payment, 1300);
        assert.equal(result.cash, result.price * down / 100);
        assert.ok(mortgageEstimate(result.price, down, rate, term).monthly <= 1300 + 1e-8);
        assert.ok(mortgageEstimate(result.price + 1, down, rate, term).monthly > 1300);
      }
    }
  }
});

test("no payment capacity, out-of-range estimates and bad inputs never show a false match", () => {
  for (const [i, bad] of [[0, [0, -1]], [1, [0, 101]], [2, [-1, 1750, 1800]],
    [3, [-1, 100]], [4, [-1, 101]], [5, [0, 31]]]) {
    for (const v of [...bad, NaN, Infinity, null, ""]) {
      const args = [75000, 28, 450, 20, 6, 30];
      args[i] = v;
      assert.equal(budgetEstimate(...args), null);
    }
  }
  assert.equal(budgetEstimate(9999999, 100, 0, 99, 0, 30), null);
});

test("matching uses published prices, not local incomes, and filters by state and type", () => {
  const rows = [180000, 100000, 200001, 200000, null, 0].map(value => ({ type: "county", state: "CT", value }));
  rows.push({ type: "city", state: "TX", value: 180001 });
  assert.deepEqual(Array.from(matchingPlaces(rows, 200000, "CT", "county"), p => p.value), [200000, 180000, 100000]);
  assert.equal(matchingPlaces(rows, 200000, "CT", "city").length, 0);
  assert.equal(matchingPlaces(rows, 200000, "", "city")[0].state, "TX");
  assert.equal(rows[0].value, 180000);
});
