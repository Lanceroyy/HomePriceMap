const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const vm = require("node:vm");

const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const study = JSON.parse(read("data/analysis/mortgage-under-1500-2026-10.json"));

async function lookup(hash, { denied = false, covered = true, offline = false } = {}) {
  const fields = {};
  function field(id) {
    return fields[id] ||= {
      options: [], value: id === "studyRate" ? "6" : "", hidden: false,
      add(o) { this.options.push(o); },
      replaceChildren(...options) { this.options = options; },
      scrollIntoView() {}, removeAttribute(key) { delete this[key]; },
      addEventListener(name, fn) { this[name] = fn; },
      prepend() {}, focus() { this.focused = true; }, select() { this.selected = true; },
    };
  }
  field("studyRate").options = ["5", "5.5", "6", "6.5", "7", "7.5", "8"].map(value => ({ value }));
  const events = {};
  const location = { origin: "https://example.org", pathname: "/mortgage-under-1500.html", hash };
  const context = {
    document: { getElementById: id => /^(study|copyStudy)/.test(id) ? field(id) : null },
    window: { addEventListener(name, fn) { events[name] = fn; } },
    location, history: { replaceState(a, b, fragment) { location.hash = fragment; } },
    navigator: { clipboard: { async writeText(value) {
      if (denied) throw new Error("denied");
      events.copied = value;
    } } },
    URLSearchParams,
    Option: function (label, value) { this.value = value; },
    async fetch(url) {
      if (url.includes("/analysis/")) return { ok: true, json: async () => study };
      assert.equal(url, "/data/county_prices.json");
      const counties = covered ? { "22005": { name: "Ascension Parish", state: "LA", value: 200000 } } : {};
      return { ok: !offline, json: async () => ({ counties }) };
    },
  };
  vm.createContext(context);
  vm.runInContext(read("js/mortgage.js"), context);
  await vm.runInContext(read("js/payment-research.js"), context);
  await new Promise(resolve => setImmediate(resolve));
  return { fields, events, location };
}

test("shared result restores public geography and preset, not arbitrary parameters or current prices", async () => {
  const { fields, events, location } = await lookup("#county=22005&rate=7&extra=private");
  assert.equal(fields.studyState.value, "LA");
  assert.equal(fields.studyCounty.value, "22005");
  assert.match(fields.studyPayment.textContent, /1,629\.47/);
  assert.equal(fields.studyProfile.href, "/counties/la-ascension-parish.html#mortgage-calculator");
  assert.equal(fields.studyProfile.hidden, false);
  await fields.copyStudy.click();
  assert.equal(events.copied, "https://example.org/mortgage-under-1500.html#county=22005&rate=7");
  fields.studyRate.value = "6";
  fields.studyRate.change();
  assert.equal(location.hash, "#county=22005&rate=6");
  assert.equal(fields.studyStatus.textContent, "");
  location.hash = "#county=01001&rate=5.5";
  events.hashchange();
  assert.equal(fields.studyState.value, "AL");
  assert.equal(fields.studyCounty.value, "01001");
  assert.equal(fields.studyRate.value, "5.5");
});

test("invalid or ambiguous links explain the fallback; denied copies expose a safe selectable URL", async () => {
  for (const hash of ["#county=11111&rate=7", "#county=22005&rate=NaN", "#county=22005&rate=7&rate=5", "#county=22005"]) {
    const { fields } = await lookup(hash, { denied: true });
    assert.equal(fields.studyCounty.value, "48113");
    assert.equal(fields.studyRate.value, "6");
    assert.match(fields.studyStatus.textContent, /unavailable/);
    await fields.copyStudy.click();
    assert.ok(fields.studyLink.selected && fields.studyLink.focused && !fields.studyLink.hidden);
    assert.equal(fields.studyLink.value, "https://example.org/mortgage-under-1500.html#county=48113&rate=6");
  }
});

test("a missing current profile does not break the older analysis or its link sharing", async () => {
  for (const options of [{ covered: false }, { offline: true }]) {
    const { fields, events } = await lookup("#county=22005&rate=7", options);
    assert.equal(fields.studyProfile.hidden, true);
    assert.equal(fields.studyControls.hidden, false);
    assert.match(fields.studyPayment.textContent, /1,629\.47/);
    await fields.copyStudy.click();
    assert.ok(events.copied.endsWith("#county=22005&rate=7"));
  }
});
