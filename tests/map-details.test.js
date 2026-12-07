const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "common.js"), "utf8");
const context = { document: { addEventListener() {} } };
vm.runInNewContext(source, context);

test("each deliberate map selection starts at the top of a scrolled details card", () => {
  for (const track of ["search", "map_click", "deep_link"]) {
    const card = { innerHTML: "", scrollTop: 192 };
    context.showInfo(card, { title: "New place", value: 400000, yoy: 0, track });
    assert.match(card.innerHTML, /New place/);
    assert.equal(card.scrollTop, 0, track);
  }
});

test("county hover previews do not write the details card scroll position", () => {
  const card = { innerHTML: "", scrollTop: 192 };
  context.showInfo(card, { title: "Preview", value: 400000, yoy: 0 });
  assert.match(card.innerHTML, /Preview/);
  assert.equal(card.scrollTop, 192);
});

async function countyMapFixture(url = "https://homepricemap.us/counties.html") {
  const elements = Object.fromEntries(["infoBox", "legend", "searchBox", "countyList"].map(id => [
    id, { innerHTML: "", value: "", handlers: {}, addEventListener(event, handler) { this.handlers[event] = handler; } },
  ]));
  const records = {
    "17031": { name: "Cook County", state: "IL", value: 400000, yoy_pct: 1 },
    "06037": { name: "Los Angeles County", state: "CA", value: 800000, yoy_pct: -1 },
    "13075": { name: "Cook County", state: "GA", value: 300000, yoy_pct: 2 },
  };
  const layers = {};
  const selections = [];
  const bounds = [];
  const window = {
    location: new URL(url),
    history: { replaceState(_state, _title, next) { window.location = new URL(next, window.location); } },
  };
  let ready, fail;
  const initialized = new Promise((resolve, reject) => { ready = resolve; fail = reject; });
  const fakeMap = {
    zoomControl: { setPosition() {} },
    setView() { return this; },
    fitBounds(value) { bounds.push(value); },
  };
  const sandbox = {
    document: { getElementById(id) { return elements[id]; } },
    window, URL, URLSearchParams, console: { error: fail },
    PRICE_BREAKS: [150000],
    renderLegend() {}, colorForValue() { return "#440154"; },
    slugifyRegion(value) { return value.toLowerCase().replace(/\s+/g, "-"); },
    fmtMoney(value) { return String(value); },
    showInfo(box, details) { box.innerHTML = details.title; selections.push(details); },
    fetch: async resource => ({
      ok: true,
      json: async () => resource === "data/county_prices.json"
        ? { counties: records } : { counties: {}, objects: { counties: {} } },
    }),
    topojson: { feature() { return Object.keys(records).map(id => ({ id })); } },
    L: {
      map() { return fakeMap; },
      tileLayer() { return { addTo() {} }; },
      geoJSON(features, options) {
        for (const feature of features) {
          const layer = {
            style: options.style(feature), handlers: {},
            setStyle(next) { Object.assign(this.style, next); },
            bindTooltip() {}, getBounds() { return feature.id; },
            on(event, handler) { this.handlers[event] = handler; },
          };
          layers[feature.id] = layer;
          options.onEachFeature(feature, layer);
        }
        return { addTo() { ready(); } };
      },
    },
  };
  const countySource = fs.readFileSync(path.join(__dirname, "..", "js", "counties.js"), "utf8");
  vm.runInNewContext(countySource, sandbox);
  await initialized;
  return {
    elements, layers, selections, bounds, window,
    search(value) { elements.searchBox.value = value; elements.searchBox.handlers.change(); },
    click(fips) { layers[fips].handlers.click(); },
  };
}

test("county search clears the previously locked county outline", async () => {
  const app = await countyMapFixture();
  app.search("Cook County, IL");
  app.search("Los Angeles County, CA");
  assert.equal(app.layers["17031"].style.color, "#0f1419");
  assert.equal(app.layers["17031"].style.weight, 0.5);
  assert.equal(app.layers["06037"].style.color, "#ffffff");
  assert.equal(Object.values(app.layers).filter(layer => layer.style.color === "#ffffff").length, 1);
  assert.equal(app.window.location.hash, "#fips=06037");
});

test("county search accepts lowercase full names and surrounding whitespace", async () => {
  const app = await countyMapFixture();
  app.search("  cook county, il  ");
  assert.equal(app.elements.infoBox.innerHTML, "Cook County, IL");
  assert.equal(app.elements.searchBox.value, "Cook County, IL");
  assert.equal(app.window.location.hash, "#fips=17031");
  assert.equal(app.selections.length, 1);
  assert.equal(app.selections[0].track, "search");
  assert.equal(app.selections[0].regionType, "county");
  assert.equal(app.selections[0].title, "Cook County, IL");
});

test("repeated county searches keep the same result locked", async () => {
  const app = await countyMapFixture();
  app.search("Cook County, IL");
  app.search("Cook County, IL");
  assert.equal(app.elements.infoBox.innerHTML, "Cook County, IL");
  assert.equal(app.layers["17031"].style.color, "#ffffff");
  assert.equal(app.window.location.hash, "#fips=17031");
  assert.equal(app.selections.length, 2);
  assert.ok(app.selections.every(selection => selection.track === "search"));
});

test("unknown or blank county searches do not navigate or record a selection", async () => {
  const app = await countyMapFixture();
  app.search("Cook County, IL");
  for (const query of ["", "   ", "Cook", "Unknown County, IL"]) {
    app.search(query);
    assert.equal(app.window.location.hash, "#fips=17031");
    assert.equal(app.elements.infoBox.innerHTML, "Cook County, IL");
    assert.equal(app.layers["17031"].style.color, "#ffffff");
    assert.equal(app.selections.length, 1);
    assert.equal(app.bounds.length, 1);
  }
});

test("a county map click still toggles a locked county off after search", async () => {
  const app = await countyMapFixture();
  app.search("Cook County, IL");
  app.click("17031");
  assert.match(app.elements.infoBox.innerHTML, /Hover or click a county/);
  assert.equal(app.window.location.hash, "");
  assert.equal(app.layers["17031"].style.color, "#0f1419");
  assert.equal(app.selections.length, 1);
  app.click("06037");
  assert.equal(app.window.location.hash, "#fips=06037");
  assert.equal(app.selections.length, 2);
  assert.equal(app.selections[1].track, "map_click");
});

test("county search keeps identically named counties in different states distinct", async () => {
  const app = await countyMapFixture();
  app.search("cook county, ga");
  assert.equal(app.elements.infoBox.innerHTML, "Cook County, GA");
  assert.equal(app.window.location.hash, "#fips=13075");
  app.search("cook county, il");
  assert.equal(app.elements.infoBox.innerHTML, "Cook County, IL");
  assert.equal(app.window.location.hash, "#fips=17031");
  assert.equal(app.layers["13075"].style.color, "#0f1419");
  assert.equal(app.layers["17031"].style.color, "#ffffff");
});

test("county deep links stay compatible with fragment and legacy query URLs", async () => {
  for (const url of [
    "https://homepricemap.us/counties.html#fips=17031",
    "https://homepricemap.us/counties.html?fips=17031",
  ]) {
    const app = await countyMapFixture(url);
    assert.equal(app.window.location.hash, "#fips=17031");
    assert.equal(app.window.location.search, "");
    assert.equal(app.elements.infoBox.innerHTML, "Cook County, IL");
    assert.equal(app.selections[0].track, "deep_link");
    app.search("Los Angeles County, CA");
    assert.equal(app.layers["17031"].style.color, "#0f1419");
  }
});

test("county hover previews are untracked and do not overwrite a search lock", async () => {
  const app = await countyMapFixture();
  app.layers["17031"].handlers.mouseover();
  assert.equal(app.selections[0].track, undefined);
  app.search("Los Angeles County, CA");
  const calls = app.selections.length;
  app.layers["17031"].handlers.mouseover();
  app.layers["17031"].handlers.mouseout();
  assert.equal(app.selections.length, calls);
  assert.equal(app.elements.infoBox.innerHTML, "Los Angeles County, CA");
  assert.equal(app.layers["06037"].style.color, "#ffffff");
});

