const map = L.map("map", { zoomControl: true, minZoom: 3, maxZoom: 12 }).setView([39.5, -98.35], 4);
map.zoomControl.setPosition("topright");

L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=cb1_2tab_1_882b300870963eb677e951f7", {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  subdomains: "abcd",
  maxZoom: 19,
}).addTo(map);

const infoBox = document.getElementById("infoBox");
const legendEl = document.getElementById("legend");
const searchBox = document.getElementById("searchBox");
const countyListEl = document.getElementById("countyList");

const layerByKey = {};
const layerByFips = {};

let crimeByFips = {};
let incomeByFips = {};

// Clicking a county "locks" the info panel (so hovering other counties on
// the way to the CTA button inside it doesn't wipe it out before you can
// click it). Hovering only live-updates the panel while nothing is locked;
// clicking the locked county again unlocks it and goes back to hover-preview.
let selectedFips = null;
let selectedLyr = null;
// Restore the same hint visitors saw before selection, even when its wording changes.
const PLACEHOLDER_HTML = infoBox.innerHTML;

function countyProfileUrl(rec) {
  return `counties/${rec.state.toLowerCase()}-${slugifyRegion(rec.name)}.html`;
}

function countyShareUrl(fips) {
  const url = new URL(window.location.href);
  url.search = "";
  const params = new URLSearchParams();
  params.set("fips", fips);
  url.hash = params.toString();
  return url.href;
}

function setCountyUrl(fips) {
  const url = new URL(window.location.href);
  url.search = "";
  const params = new URLSearchParams();
  if (fips) params.set("fips", fips);
  url.hash = params.toString();
  window.history.replaceState(null, "", url.pathname + url.hash);
}

Promise.all([
  fetch("data/county_prices.json").then(r => r.json()),
  fetch("https://cdn.jsdelivr.net/npm/us-atlas@3/counties-10m.json").then(r => r.json()),
  fetch("data/crime_data_county.json").then(r => r.ok ? r.json() : null).catch(() => null),
  fetch("data/income_data_county.json").then(r => r.ok ? r.json() : null).catch(() => null),
]).then(([priceData, topo, crimeData, incomeData]) => {
  const counties = priceData.counties;
  if (crimeData) crimeByFips = crimeData.counties;
  if (incomeData) incomeByFips = incomeData.counties;
  const breaks = PRICE_BREAKS;
  renderLegend(legendEl, breaks);

  const geojson = topojson.feature(topo, topo.objects.counties);

  function selectCounty(fips, lyr, rec, method) {
    if (selectedLyr) selectedLyr.setStyle({ weight: 0.5, color: "#0f1419" });

    if (selectedFips === fips) {
      // Clicking the already-locked county again unlocks it.
      selectedFips = null;
      selectedLyr = null;
      infoBox.innerHTML = PLACEHOLDER_HTML;
      setCountyUrl(null);
      return;
    }

    selectedFips = fips;
    selectedLyr = lyr;
    setCountyUrl(fips);
    lyr.setStyle({ weight: 2, color: "#ffffff" });
    const key = `${rec.name}, ${rec.state}`;
    showInfo(infoBox, {
      title: key, value: rec.value, yoy: rec.yoy_pct,
      crime: crimeByFips[fips], income: incomeByFips[fips],
      track: method || "map_click",
      regionType: "county",
      fips,
      profileUrl: countyProfileUrl(rec),
      shareUrl: countyShareUrl(fips),
    });
  }

  const layer = L.geoJSON(geojson, {
    style: feature => {
      const fips = String(feature.id).padStart(5, "0");
      const rec = counties[fips];
      return {
        fillColor: colorForValue(rec ? rec.value : null, breaks),
        fillOpacity: 0.85,
        color: "#0f1419",
        weight: 0.5,
      };
    },
    onEachFeature: (feature, lyr) => {
      const fips = String(feature.id).padStart(5, "0");
      const rec = counties[fips];
      if (!rec) return;

      const key = `${rec.name}, ${rec.state}`;
      layerByKey[key] = lyr;
      layerByFips[fips] = lyr;

      lyr.bindTooltip(`${rec.name}, ${rec.state}<br><b>${fmtMoney(rec.value)}</b>`, { sticky: true });

      lyr.on("mouseover", () => {
        if (selectedFips) return; // a county is locked -- don't disturb the panel
        lyr.setStyle({ weight: 2, color: "#ffffff" });
        showInfo(infoBox, {
          title: key, value: rec.value, yoy: rec.yoy_pct,
          crime: crimeByFips[fips], income: incomeByFips[fips],
          regionType: "county", profileUrl: countyProfileUrl(rec),
          shareUrl: countyShareUrl(fips),
        });
      });
      lyr.on("mouseout", () => {
        if (selectedFips === fips) return; // keep the locked county highlighted
        lyr.setStyle({ weight: 0.5, color: "#0f1419" });
      });
      lyr.on("click", () => {
        map.fitBounds(lyr.getBounds(), { maxZoom: 8 });
        selectCounty(fips, lyr, rec);
      });
    },
  }).addTo(map);

  // Populate search datalist
  const names = Object.keys(layerByKey).sort();
  countyListEl.innerHTML = names.map(n => `<option value="${n}"></option>`).join("");

  searchBox.addEventListener("change", () => {
    const query = searchBox.value.trim().toLowerCase();
    const key = names.find(name => name.toLowerCase() === query);
    const lyr = layerByKey[key];
    if (lyr) {
      searchBox.value = key;
      map.fitBounds(lyr.getBounds(), { maxZoom: 8 });
      const fips = Object.keys(counties).find(f => `${counties[f].name}, ${counties[f].state}` === key);
      const rec = counties[fips];
      if (rec) {
        // Search always locks its result, even when repeated. Retain the old
        // layer so selectCounty() can clear its outline before selecting again.
        selectedFips = null;
        selectCounty(fips, lyr, rec, "search");
      }
    }
  });

  // Selection state lives in the fragment so crawlers see one map URL rather
  // than a separate page for every county. Keep reading the old query-string
  // form so previously shared links still work; selectCounty() normalizes it.
  const fragmentParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const legacyParams = new URLSearchParams(window.location.search);
  const params = fragmentParams.has("fips") ? fragmentParams : legacyParams;
  const linkedFips = params.get("fips");
  if (linkedFips && layerByFips[linkedFips]) {
    const lyr = layerByFips[linkedFips];
    const rec = counties[linkedFips];
    map.fitBounds(lyr.getBounds(), { maxZoom: 8 });
    if (rec) selectCounty(linkedFips, lyr, rec, "deep_link");
  }
}).catch(err => {
  console.error(err);
  infoBox.innerHTML = `<div class="placeholder">Couldn't load map data. Check your connection and try again.</div>`;
});
