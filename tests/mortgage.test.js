const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "mortgage.js"), "utf8");
const context = { document: { getElementById() { return null; } } };
vm.runInNewContext(source, context);
const { mortgageEstimate } = context;

test("a fixed payment pays off the original balance across the selected term", () => {
  const example = mortgageEstimate(300000, 20, 6, 30);
  assert.equal(example.monthly.toFixed(2), "1438.92");
  assert.equal(example.downPayment, 60000);
  assert.equal(example.principal, 240000);
  for (const years of [10, 15, 20, 30]) {
    for (const rate of [0, 0.001, 3.125, 7.75]) {
      const result = mortgageEstimate(289641, 3.5, rate, years);
      let balance = 289641 * 0.965;
      for (let i = 0; i < years * 12; i++) balance += balance * rate / 1200 - result.monthly;
      assert.ok(Math.abs(balance) < 0.01, [rate, years, balance].join(", "));
    }
  }
});

test("zero interest, all cash and no down payment are distinct from missing data", () => {
  assert.equal(mortgageEstimate(360000, 0, 0, 30).monthly, 1000);
  assert.equal(mortgageEstimate(300000, 100, 6, 30).monthly, 0);
  for (const [index, invalid] of [
    [0, [0, -1, 1e20]], [1, [-1, 101]], [2, [-0.1, 101]], [3, [0, -30, 17, 30.5]],
  ]) {
    for (const value of [...invalid, NaN, Infinity, null, undefined, "", "6"]) {
      const args = [300000, 20, 6, 30];
      args[index] = value;
      assert.equal(mortgageEstimate(...args), null, JSON.stringify(args));
    }
  }
});

// Exercise the real renderer, offer guard and delegated click without opening
// a CJ link. The browser checks cover native number-field validation and layout.
function calculator(eligible, profile = true, disableLender = false) {
  const events = [], handlers = {};
  const node = () => ({
    children: [], hidden: false,
    set innerHTML(value) { this.html = value; this.firstElementChild = !!value; },
    set textContent(value) { this.text = value; this.children = []; },
    replaceChildren() { this.children = []; },
    append(...items) { this.children.push(...items); },
    appendChild(item) { this.children.push(item); },
  });
  const controls = {
    "#paymentPrice": { defaultValue: "351927" }, "#paymentDown": { defaultValue: "20" },
    "#paymentRate": { focus() { this.focused = true; } }, "#paymentYears": { value: "30" },
    ".payment-results": node(), ".payment-offer": node(),
    ".payment-reset": { addEventListener(_, fn) { handlers.reset = fn; } },
  };
  for (const key of ["#paymentPrice", "#paymentDown", "#paymentRate"]) {
    const input = controls[key];
    input.value = input.defaultValue || "";
    Object.defineProperties(input, {
      valueAsNumber: { get() { return this.value === "" ? NaN : +this.value; } },
      validity: { get() { return { valid: this.value !== "", valueMissing: this.value === "" }; } },
    });
  }
  const tool = {
    querySelector: key => profile || key !== "#paymentPrice" ? controls[key] : null,
    addEventListener(_, fn) { handlers.input = fn; },
  };
  const section = {
    dataset: { price: "351927", eligible: String(eligible), region: "Test County, TX", regionType: "county" },
    querySelector: () => tool,
  };
  const app = {
    document: {
      getElementById: id => id === (profile ? "mortgage-calculator" : "comparisonMortgage") ? section : null,
      querySelector: () => ({ insertAdjacentElement(_, link) { controls.jump = link; } }),
      createElement: node, addEventListener(_, fn) { handlers.click = fn; },
    },
    window: {}, gtag: (_, name, params) => events.push([name, params]),
  };
  const common = fs.readFileSync(path.join(__dirname, "..", "js", "common.js"), "utf8");
  vm.runInNewContext(disableLender ? common.replace(/const AFFILIATE_URL = \{[\s\S]*?\};/, "const AFFILIATE_URL = null;") : common, app);
  vm.runInNewContext(source, app);
  return {
    app, controls, events, handlers, section,
    results: controls[".payment-results"], offer: controls[".payment-offer"],
    change(key, value) { controls["#payment" + key].value = value; handlers.input(); },
  };
}

test("profile events are once per render, never include edits, and reset clears the result", () => {
  const ui = calculator(true);
  assert.equal(ui.controls.jump.href, "#mortgage-calculator");
  assert.equal(ui.offer.hidden, true);
  assert.equal(ui.events.length, 0);
  ui.change("Price", "451231");
  ui.change("Rate", "5.875");
  assert.equal(ui.offer.hidden, false);
  assert.match(ui.offer.html, /\?sid=countyprofile"/);
  assert.equal(ui.results.children.length, 1);
  ui.change("Down", "100");
  assert.equal(ui.offer.hidden, true);
  ui.change("Down", "12.75");
  ui.change("Rate", "");
  assert.equal(ui.offer.hidden, true);
  assert.equal(ui.results.children.length, 0);
  ui.change("Rate", "0");
  assert.equal(ui.offer.hidden, false);
  assert.deepEqual(ui.events.map(([name]) => name), ["calculator_use", "affiliate_cta_view"]);
  assert.equal(ui.events[1][1].affiliate_placement, "countyprofile");
  assert.doesNotMatch(JSON.stringify([ui.events, ui.offer.html]), /451231|351927|5\.875|12\.75/);
  ui.handlers.reset();
  assert.equal(ui.controls["#paymentPrice"].value, "351927");
  assert.equal(ui.controls["#paymentDown"].value, "20");
  assert.equal(ui.controls["#paymentRate"].focused, true);
  assert.equal(ui.offer.hidden, true);
  assert.equal(ui.results.children.length, 0);
});

test("missing income, disabled lender, and comparison never cause a substitute offer", () => {
  for (const eligible of [false, true]) {
    const ui = calculator(eligible, true, eligible);
    ui.change("Rate", "6");
    assert.equal(ui.results.children.length, 1);
    assert.equal(ui.offer.hidden, true);
    assert.deepEqual(ui.events.map(([name]) => name), ["calculator_use"]);
  }
  const compare = calculator(false, false);
  assert.equal(compare.controls.jump, undefined);
  const places = [300000, 400000, 500000].map(value => ({ name: "Test", state: "CA", value }));
  compare.app.window.updateMortgageComparison(places);
  compare.change("Rate", "6");
  assert.equal(compare.results.children.length, 3);
  assert.equal(compare.results.children[0].children[1].text, "$1,438.92");
  compare.app.window.updateMortgageComparison(places.slice(1));
  assert.equal(compare.results.children[0].children[1].text, "$1,918.56");
  compare.app.window.updateMortgageComparison([]);
  assert.equal(compare.section.hidden, true);
  assert.equal(compare.offer.hidden, true);
  assert.equal(JSON.stringify(compare.events), '[["calculator_use",{}]]');
});

test("each comparison payment links to that profile without carrying the buyer's inputs", () => {
  const ui = calculator(false, false);
  const places = [
    { name: "Gonzales", state: "LA", value: 289641, url: "/cities/la-gonzales.html" },
    { name: "Ascension Parish", state: "LA", value: 306153, url: "/counties/la-ascension-parish.html" },
  ];
  ui.app.window.updateMortgageComparison(places);
  ui.change("Down", "14.75");
  ui.change("Rate", "6.125");
  for (const [i, place] of places.entries()) {
    const link = ui.results.children[i].children.at(-1);
    assert.equal(link.href, place.url + "#mortgage-calculator");
    assert.ok(link.text.includes(place.name));
  }
  assert.equal(ui.offer.hidden, true);
});

test("calculator_use counts only the first valid edit, without financial values or identifiers", () => {
  const ui = calculator(false);
  ui.change("Price", "0");
  ui.change("Rate", "8");
  ui.handlers.reset();
  assert.deepEqual(ui.events, []);
  ui.change("Rate", "5.875");
  ui.change("Price", "314827");
  ui.handlers.reset();
  ui.change("Rate", "0");
  assert.equal(JSON.stringify(ui.events), '[["calculator_use",{}]]');
  const blocked = calculator(false);
  blocked.app.gtag = () => { throw Error("blocked"); };
  blocked.change("Rate", "6");
  assert.equal(blocked.results.children.length, 1);
});
