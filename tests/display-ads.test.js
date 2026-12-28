const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/display-ads.js"), "utf8");

function preview(options = {}) {
  const { placement = "home", pathname = "/", origin = "https://homepricemap.us",
    enabled = true, fits = true, map = false, alreadyLoaded = false } = options;
  const loads = [], boxes = [];
  let observe, pushes = 0, top = 1150;
  const heading = { getBoundingClientRect: () => ({ top }) };
  const marker = {
    dataset: { placement }, nextElementSibling: heading,
    after(box) { boxes.push(box); },
  };
  const document = {
    currentScript: marker,
    documentElement: { clientHeight: 800, classList: { contains: () => map } },
    querySelector: () => alreadyLoaded ? {} : null,
    head: { append: script => loads.push(script) },
    createElement: tag => ({
      tag, dataset: {}, style: {}, children: [], offsetHeight: 90, offsetWidth: 728,
      getBoundingClientRect: () => ({ top }),
      setAttribute(name, value) { this[name] = value; },
      append(...nodes) { this.children.push(...nodes); },
      remove() { boxes.splice(boxes.indexOf(this), 1); },
    }),
  };
  const ctx = {
    document, location: { origin, pathname, search: "?ads=1&preview=true" },
    matchMedia: () => ({ matches: fits }),
    MutationObserver: class {
      constructor(cb) { this.callback = cb; }
      observe(target) { target.update = this.callback; }
      disconnect() {}
    },
    IntersectionObserver: class {
      constructor(cb) { observe = cb; }
      observe(target) { assert.equal(target, heading); }
      disconnect() { observe = null; }
    },
  };
  ctx.window = ctx;
  // Exercise the shipped IDs by default. Simulate a per-placement rollback
  // without introducing a production override.
  const code = enabled ? source : source.replace(new RegExp(placement + ': "[0-9]+"'), placement + ": null");
  vm.runInNewContext(code, ctx);
  return {
    loads, boxes, ctx,
    get pushes() { return pushes; },
    approach(y = 1150) { top = y; if (observe) observe([{ isIntersecting: true, target: heading }]); },
    finish(fail = false) {
      ctx.adsbygoogle = { push() { if (fail) throw new Error("unavailable"); pushes++; } };
      loads[0].onload();
    },
  };
}

test("no ad on rollback, wrong host, small screen, duplicate provider or map", () => {
  for (const options of [{ enabled: false },
    { enabled: false, placement: "state", pathname: "/states/texas.html" },
    { enabled: false, placement: "article", pathname: "/home-price-trends-by-state-2026.html" },
    { enabled: false, placement: "article", pathname: "/cheapest-counties-arent-the-most-affordable.html" },
    { origin: "http://localhost" }, { fits: false },
    { alreadyLoaded: true }, { map: true }, { pathname: "/cities.html" }, { pathname: "/counties.html" },
    { placement: "state", pathname: "/states.html" }, { placement: "article", pathname: "/compare.html" },
    { placement: "state", pathname: "/counties.html" }, { placement: "article", pathname: "/cities.html" },
    { placement: "article", pathname: "/mortgage-under-1500.html" }, { placement: "home", pathname: "/compare.html" }]) {
    const p = preview(options);
    p.approach();
    assert.equal(p.loads.length, 0, JSON.stringify(options));
    assert.equal(p.boxes.length, 0);
  }
});

test("one labeled manual unit per allowed break, with distinct IDs by placement", () => {
  const slots = new Map();
  for (const [placement, pathname] of [["home", "/"], ["home", "/index.html"], ["state", "/states/texas.html"],
    ["article", "/home-price-trends-by-state-2026.html"], ["article", "/cheapest-counties-arent-the-most-affordable.html"]]) {
    const p = preview({ placement, pathname });
    assert.equal(p.loads.length, 0);
    p.approach();
    p.approach();
    assert.equal(p.loads.length, 1);
    assert.equal(p.boxes.length, 0);
    p.finish();
    assert.equal(p.pushes, 1);
    assert.equal(p.boxes.length, 1);
    const [label, unit] = p.boxes[0].children;
    assert.equal(label.textContent, "Advertisements");
    assert.match(unit.dataset.adSlot, /^\d+$/);
    if (slots.has(placement)) assert.equal(slots.get(placement), unit.dataset.adSlot);
    slots.set(placement, unit.dataset.adSlot);
    assert.equal(unit.tag, "ins");
    assert.equal(unit.className, "adsbygoogle");
  }
  assert.equal(new Set(slots.values()).size, 3);
});

test("skip when already reading, on fast scrolling or provider failure", () => {
  const visible = preview();
  visible.approach(799);
  assert.equal(visible.loads.length, 0);
  for (const failure of ["slow", "unavailable", "throws"]) {
    const p = preview();
    p.approach();
    if (failure === "slow") p.approach(400);
    if (failure === "unavailable") p.loads[0].onload();
    else p.finish(failure === "throws");
    assert.equal(p.boxes.length, 0);
    assert.equal(p.pushes, 0);
  }
});

test("reclaim an empty box below the viewport without moving visible text", () => {
  for (const [top, status] of [[950, "unfilled"], [400, "unfilled"], [400, "filled"], [400, "unfill-optimized"]]) {
    const p = preview();
    p.approach();
    p.finish();
    p.approach(top);
    const box = p.boxes[0];
    const unit = box.children[1];
    unit.dataset.adStatus = status;
    unit.update();
    assert.equal(p.boxes.length, top === 950 ? 0 : 1);
    assert.equal(box.style.visibility === "hidden", top === 400 && status === "unfilled");
  }
});
