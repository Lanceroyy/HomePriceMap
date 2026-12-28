const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "compare.js"), "utf8");

function element() {
  return { dataset: {}, append() {}, appendChild() {}, replaceChildren() {},
    addEventListener() {}, setAttribute() {}, focus() {} };
}

test("a map preset prompts for a second place and explains duplicate selections", async () => {
  const nodes = {}, events = [], handlers = {};
  const a = { id: "city:tx-austin", name: "Austin", state: "TX", type: "city", value: 450000 };
  const b = { id: "county:06037", name: "Los Angeles County", state: "CA", type: "county", value: 800000 };
  const c = { id: "city:ga-canton", name: "Canton", state: "GA", type: "city", value: 350000 };
  const document = { createElement: element, getElementById: id => nodes[id] ??= element() };
  const window = {
    location: { hash: "#places=city%3Atx-austin", pathname: "/compare.html" },
    trackEvent: name => events.push(name),
    HomePriceSearch: { loadCatalog: async () => [a, b, c], attach(_, __, opts) { handlers.pick = opts.onSelect; } },
    addEventListener(name, handler) { handlers[name] = handler; },
  };
  const history = { replaceState(_state, _title, url) { this.url = url; } };
  vm.runInNewContext(source, { document, window, history, console });
  await new Promise(resolve => setImmediate(resolve));
  const help = nodes.compareSearchHelp;
  assert.match(help.textContent, /Austin, TX.*another/);
  assert.equal(nodes.copyComparison.disabled, true);
  handlers.pick(a);
  assert.match(help.textContent, /Austin, TX.*already/);
  assert.deepEqual(events, []);
  handlers.pick(b);
  assert.equal(history.url, "/compare.html#places=city%3Atx-austin,county%3A06037");
  assert.equal(nodes.copyComparison.disabled, false);
  assert.doesNotMatch(help.textContent, /already/);
  assert.deepEqual(events, ["comparison_add"]);
  handlers.pick(c);
  handlers.pick(a);
  assert.equal(nodes.comparisonLimit.hidden, false);
  assert.match(help.textContent, /Remove/);
  assert.doesNotMatch(help.textContent, /different place/);
  assert.deepEqual(events, ["comparison_add", "comparison_add"]);
  window.location.hash = "#places=county%3A06037";
  handlers.hashchange();
  assert.match(help.textContent, /Los Angeles County, CA.*another/);
});

test("comparison gaps use matching months, preserve selection order and never track presets as adds", async () => {
  const nodes = {}, events = [], handlers = {}, updates = [];
  const places = [
    ["a", 289641], ["b", 306153], ["c", 399000], ["equal", 289641],
    ["missing", null], ["older", 500, "2026-09-30"], ["undated", 550, null],
    ["invalid", 550, "2026-02-30"],
  ].map(([id, value, as_of = "2026-10-31"]) => ({ id, name: id, state: "LA", type: "city", value, as_of }));
  const document = { createElement: element, getElementById: id => nodes[id] ??= element() };
  const window = {
    location: { hash: "#places=a,b", pathname: "/compare.html" },
    trackEvent: name => events.push(name),
    updateMortgageComparison: selected => updates.push(selected.map(p => p.id).join(",")),
    HomePriceSearch: { loadCatalog: async () => places, attach() {} },
    addEventListener(name, handler) { handlers[name] = handler; },
  };
  const history = { replaceState(_state, _title, url) { this.url = url; } };
  vm.runInNewContext(source, { document, window, history, console });
  await new Promise(resolve => setImmediate(resolve));
  const summary = nodes.comparisonSummary;
  assert.match(summary.textContent, /October 2026/);
  assert.equal(updates.at(-1), "a,b");
  assert.ok(summary.textContent.includes("$" + (16512).toLocaleString()));
  for (const [ids, expected] of [
    ["b,a,c", "$" + (109359).toLocaleString()], ["a,equal", "same typical home value"],
    ["a", null], ["a,missing", null], ["a,a", null], ["unknown", null],
    ["a,older", "same month"], ["undated,a", "same month"], ["invalid,b", "same month"],
  ]) {
    window.location.hash = "#places=" + ids;
    handlers.hashchange();
    assert.equal(updates.at(-1), ["b,a,c", "a,equal"].includes(ids) ? ids : "", ids);
    if (ids === "b,a,c") assert.equal(history.url, "/compare.html#places=b,a,c");
    assert.equal(summary.hidden, !expected, ids);
    if (expected) assert.ok(summary.textContent.includes(expected), ids);
    else assert.equal(summary.textContent, "");
  }
  assert.deepEqual(events, []);
});
