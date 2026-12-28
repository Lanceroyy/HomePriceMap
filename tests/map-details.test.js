const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "js", "common.js"), "utf8");
const context = { document: { addEventListener() {} } };
vm.runInNewContext(source, context);

test("CJ source labels and GA placement agree without changing creative or sending loan inputs", () => {
  const events = [];
  let click;
  const app = {
    document: { addEventListener(type, fn) { if (type === "click") click = fn; } },
    gtag(_, event, params) { events.push([event, params]); },
  };
  vm.runInNewContext(source, app);
  for (const type of ["city", "county"]) {
    const card = {};
    const place = { title: 'A & B', value: 245000, regionType: type, profileUrl: "example.html" };
    app.showInfo(card, place);
    assert.doesNotMatch(card.innerHTML, /#mortgage-calculator/);
    assert.equal(events.length, 0);
    for (const offer of ["house-plans", "mortgage"]) {
      const placement = type + "map";
      const income = offer === "mortgage" ? { median_household_income: 75000 } : null;
      app.showInfo(card, { ...place, track: "search", income });
      assert.ok(card.innerHTML.includes('href="example.html#mortgage-calculator"'));
      assert.ok(card.innerHTML.includes("?sid=" + placement + '"'));
      if (income) assert.match(card.innerHTML, /Financing a \$245,000 home\?/);
      assert.ok(card.innerHTML.includes('data-placement="' + placement + '"'));
      assert.deepEqual(events.map(([name]) => name), ["region_select", "affiliate_cta_view"]);
      assert.equal(events[1][1].affiliate_placement, placement);
      assert.equal(events[1][1].affiliate, offer);
      click({ target: { closest: () => ({ dataset: { affiliate: offer, placement, regionType: type } }) } });
      assert.equal(events[2][0], "affiliate_click");
      assert.equal(events[2][1].affiliate_placement, placement);
      events.length = 0;
    }
    const profile = app.affiliateCta("A & B", 245000, type, "calculator", true);
    assert.ok(profile.includes("?sid=" + type + 'profile"'));
    assert.match(profile, /Get Matched with a Top Home Loan Lender/);
    assert.match(profile, /Mortgage Research Center/);
    assert.doesNotMatch(profile, /data-value=/);
  }
  app.gtag = () => { throw new Error("blocked"); };
  assert.doesNotThrow(() => click({ target: { closest: () => ({ dataset: {} }) } }));
  delete app.gtag;
  assert.doesNotThrow(() => click({ target: { closest: () => ({ dataset: {} }) } }));
});

test("each eligible offer identifies its commission next to the sponsored link", () => {
  for (const track of ["search", "map_click", "deep_link"]) {
    const card = {};
    const place = { title: "Example, LA", value: 300000, yoy: 0, track };
    context.showInfo(card, place);
    assert.match(card.innerHTML, /may earn a commission if you buy plans from Architectural Designs/);
    assert.match(card.innerHTML, /id="offerDisclosure"[^>]*>[^<]+<\/p>\s*<a [^>]*data-affiliate="house-plans"/);
    assert.match(card.innerHTML, /aria-describedby="offerDisclosure"/);
    assert.match(card.innerHTML, /target="_blank" rel="noopener sponsored"/);
    assert.equal((card.innerHTML.match(/may earn a commission/g) || []).length, 1);
    for (const value of [300001, null]) {
      context.showInfo(card, { ...place, value });
      assert.doesNotMatch(card.innerHTML, /offerDisclosure|mortgage-cta/);
    }
    for (const annual of [0, -1, NaN, Infinity, "80000"]) {
      context.showInfo(card, { ...place, income: { median_household_income: annual } });
      assert.doesNotMatch(card.innerHTML, /data-affiliate="mortgage"/);
    }
    context.showInfo(card, { ...place, income: { median_household_income: 80000 } });
    assert.match(card.innerHTML, /may earn a commission if you submit a request/);
    assert.match(card.innerHTML, /id="offerDisclosure"[^>]*>[^<]+<\/p>\s*<a [^>]*data-affiliate="mortgage"/);
    assert.match(card.innerHTML, /aria-describedby="offerDisclosure"/);
    assert.match(card.innerHTML, /target="_top" rel="sponsored"/);
    assert.doesNotMatch(card.innerHTML, /house-plans/);
  }
});

test("map tools preselect only eligible priced places, before the sponsored option", () => {
  const card = {};
  for (const [regionType, profileUrl, expected] of [
    ["city", "cities/tx-austin.html", "city%3Atx-austin"],
    ["county", "counties/ca-los-angeles-county.html", "county%3A06037"],
  ]) {
    const place = { title: "Test Place", regionType, profileUrl, value: 240000, fips: "06037" };
    for (const income of [null, { median_household_income: 65000 }]) {
      context.showInfo(card, { ...place, income });
      assert.doesNotMatch(card.innerHTML, /compare\.html|mortgage-calculator|data-affiliate|offerDisclosure/);
      for (const track of ["search", "map_click", "deep_link"]) {
        context.showInfo(card, { ...place, track, income });
        const markup = card.innerHTML;
        const compare = markup.indexOf('href="compare.html#places=' + expected + '"');
        assert.ok(compare > 0 && compare < markup.indexOf("offerDisclosure"));
        assert.ok(markup.includes('aria-label="Compare this ' + regionType + ' with another place"'));
        assert.ok(markup.includes('aria-label="Estimate payment per month"'));
        assert.ok(markup.indexOf("#mortgage-calculator") > 0);
        assert.ok(markup.indexOf("#mortgage-calculator") < markup.indexOf("offerDisclosure"));
      }
    }
    for (const invalid of [{ profileUrl: null }, { value: null }, { value: 0 },
      regionType === "city" ? { profileUrl: "cities/tx-austin.html?other" } : { fips: "6037" }]) {
      context.showInfo(card, { ...place, track: "search", ...invalid });
      assert.doesNotMatch(card.innerHTML, /compare\.html/);
    }
  }
});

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
  const page = fs.readFileSync(path.join(__dirname, "..", "counties.html"), "utf8");
  elements.infoBox.innerHTML = page.match(/<div class="placeholder">[^<]+<\/div>/)[0];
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
  assert.equal(app.selections[0].fips, "17031");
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
  const prompt = app.elements.infoBox.innerHTML;
  assert.match(prompt, /typical home value/);
  app.search("Cook County, IL");
  app.click("17031");
  assert.equal(app.elements.infoBox.innerHTML, prompt);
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

async function cityMapFixture(suffix = "", narrow = false) {
  const cities = [
    { name: "Austin", state: "TX", county: "Travis County", lat: 30, lon: -98, value: 450000 },
    { name: "Oak Hill", state: "TX", county: "East County", lat: 31, lon: -96, value: 310000 },
    { name: "Oak Hill", state: "TX", county: "West County", lat: 32, lon: -99, value: 390000 },
    { name: "LaSalle", state: "IL", county: "North County", lat: 41, lon: -89, value: 150000 },
    { name: "Lasalle", state: "IL", county: "South County", lat: 40, lon: -90, value: 180000 },
  ];
  const window = {
    location: new URL("https://homepricemap.us/cities.html" + suffix),
    history: { replaceState(_state, _title, next) { window.location = new URL(next, window.location); } },
  };
  const selections = [], views = [], tooltips = [], fits = [];
  const map = {
    zoomControl: { setPosition() {} },
    getSize: () => ({ x: narrow ? 390 : 1440, y: 800 }),
    fitBounds(points, options) { fits.push({ points, options }); },
    setView(coords, zoom) { views.push([...coords, zoom]); return this; },
  };
  let change;
  const searchBox = { value: "", parentElement: { offsetTop: 8, offsetHeight: 112 } };
  const infoBox = { offsetLeft: 8, offsetWidth: 246, offsetTop: 390 };
  const elements = { searchBox, cityList: {}, infoBox, legend: { querySelector: () => ({ addEventListener() {} }) } };
  await new Promise((resolve, reject) => {
    searchBox.addEventListener = (event, handler) => {
      if (event === "change") change = handler;
    };
    const sandbox = vm.createContext({
      window, URL, URLSearchParams, console: { error: reject },
      document: { getElementById: id => elements[id], addEventListener() {} },
      gtag(_type, event, params) { if (event === "region_select") selections.push(params); },
      fetch: async resource => ({ ok: resource === "data/city_prices.json", json: async () => ({ cities }) }),
      L: {
        map: () => map,
        tileLayer: () => ({ addTo() {} }),
        layerGroup: () => ({ addTo() { return this; } }),
        circleMarker: coords => ({
          addTo() {}, on() {}, bindTooltip() {},
          openTooltip() { tooltips.push([...coords]); },
        }),
      },
    });
    vm.runInContext(source, sandbox);
    for (const file of ["city-identity.js", "cities.js"]) {
      vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8"), sandbox);
    }
    setImmediate(resolve);
  });
  return { window, elements, selections, views, tooltips, fits, search(value) { searchBox.value = value; change(); } };
}

test("city map fits search and shared results between the search panel and the current details card", async () => {
  const app = await cityMapFixture("#city=Austin%2C+TX", true);
  assert.equal(app.fits.length, 1);
  assert.deepEqual([...app.fits[0].points[0]], [30, -98]);
  assert.deepEqual([...app.fits[0].options.paddingTopLeft], [0, 120]);
  assert.deepEqual([...app.fits[0].options.paddingBottomRight], [0, 410]);
  app.elements.infoBox.offsetTop = 350;
  app.search("oak hill, tx (east county)");
  assert.equal(app.fits.length, 2);
  assert.deepEqual([...app.fits[1].points[0]], [31, -96]);
  assert.deepEqual([...app.fits[1].options.paddingBottomRight], [0, 450]);
  assert.equal(app.fits[1].options.maxZoom, 10);
  assert.deepEqual(app.selections.map(s => s.selection_method), ["deep_link", "search"]);
});

test("city map normalizes typed labels, zooms and records one search per selection", async () => {
  const app = await cityMapFixture();
  for (const query of ["  austin, tx  ", "AUSTIN,TX", "Austin ,  TX", "Austin, TX"]) {
    app.search(query);
    assert.equal(app.elements.searchBox.value, "Austin, TX");
    assert.match(app.elements.infoBox.innerHTML, /Austin, TX/);
    assert.equal(app.window.location.hash, "#city=Austin%2C+TX");
    assert.deepEqual(app.views.at(-1), [30, -98, 10]);
    assert.deepEqual(app.tooltips.at(-1), [30, -98]);
  }
  assert.equal(app.selections.length, 4);
  assert.ok(app.selections.every(s => s.selection_method === "search" && s.region_type === "city"));
});

test("city map requires the right county for repeated city names", async () => {
  const app = await cityMapFixture();
  for (const [county, value] of [["East", 310000], ["West", 390000]]) {
    app.search(` oak   hill, tx (${county.toUpperCase()} county) `);
    assert.equal(app.elements.searchBox.value, `Oak Hill, TX (${county} County)`);
    assert.equal(app.selections.at(-1).region_value, value);
    assert.equal(app.window.location.hash, `#city=Oak+Hill%2C+TX&county=${county}+County`);
  }
  assert.equal(app.selections.length, 2);
});

test("city map ignores ambiguous, inherited, partial and unknown labels without changing selection", async () => {
  const app = await cityMapFixture();
  app.search("LaSalle, IL");
  const selected = app.window.location.href;
  for (const query of ["", "  ", "Austin", "Oak Hill, TX", "Not Here, TX", "LASALLE, IL", "constructor", "__proto__"]) {
    app.search(query);
    assert.equal(app.window.location.href, selected);
    assert.equal(app.selections.length, 1);
    assert.equal(app.views.length, 2); // Initial view and one selection.
    assert.equal(app.tooltips.length, 1);
  }
  assert.equal(app.selections[0].region_value, 150000);
  app.search("Lasalle, IL");
  assert.equal(app.selections[1].region_value, 180000);
});

test("city map still resolves legacy and fragment links to canonical or county-specific records", async () => {
  for (const prefix of ["?", "#"]) {
    const canonical = await cityMapFixture(prefix + "city=Oak+Hill%2C+TX");
    assert.equal(canonical.selections[0].region_value, 390000);
    assert.equal(canonical.selections[0].selection_method, "deep_link");
    assert.equal(canonical.window.location.search, "");
    const east = await cityMapFixture(prefix + "city=Oak+Hill%2C+TX&county=East+County");
    assert.equal(east.selections[0].region_value, 310000);
    assert.equal(east.window.location.hash, "#city=Oak+Hill%2C+TX&county=East+County");
  }
});

