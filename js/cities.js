const map = L.map("map", { zoomControl: true, minZoom: 3, maxZoom: 14 }).setView([39.5, -98.35], 4);
map.zoomControl.setPosition("topright");

L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key=cb1_2tab_1_882b300870963eb677e951f7", {
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
  subdomains: "abcd",
  maxZoom: 19,
}).addTo(map);

const infoBox = document.getElementById("infoBox");
const legendEl = document.getElementById("legend");
const searchBox = document.getElementById("searchBox");
const cityListEl = document.getElementById("cityList");

const markerBySearchLabel = Object.create(null);
const markerByCityCounty = {};
const canonicalMarkerByKey = {};
let crimeByCityKey = {};
let incomeByCityKey = {};

function cityProfileUrl(rec, crime, isCanonicalRecord) {
  if (!isCanonicalRecord || !crime || (crime.population || 0) < 5000) return null;
  return `cities/${rec.state.toLowerCase()}-${slugifyRegion(rec.name)}.html`;
}

function cityShareUrl(key, county) {
  const url = new URL(window.location.href);
  url.search = "";
  const params = new URLSearchParams();
  params.set("city", key);
  if (county) params.set("county", county);
  url.hash = params.toString();
  return url.href;
}

function setCityUrl(key, county) {
  const url = new URL(window.location.href);
  url.search = "";
  const params = new URLSearchParams();
  if (key) params.set("city", key);
  if (county) params.set("county", county);
  url.hash = params.toString();
  window.history.replaceState(null, "", url.pathname + url.hash);
}

Promise.all([
  fetch("data/city_prices.json").then(r => r.json()),
  fetch("data/crime_data_city.json").then(r => r.ok ? r.json() : null).catch(() => null),
  fetch("data/income_data_city.json").then(r => r.ok ? r.json() : null).catch(() => null),
])
  .then(([priceData, crimeData, incomeData]) => {
    if (crimeData) crimeByCityKey = crimeData.cities;
    if (incomeData) incomeByCityKey = incomeData.cities;

    const cities = priceData.cities;
    const cityCandidates = window.CityIdentity.groups(cities);
    const mappableCities = cities.filter(window.CityIdentity.hasCoordinates);
    const breaks = PRICE_BREAKS;
    renderLegend(legendEl, breaks);

    const cluster = L.layerGroup().addTo(map);

    // Zillow occasionally has two same-named places in one state. Standalone
    // pages intentionally keep only the highest-priced record for each slug,
    // so make that same record the canonical target for unqualified city links.
    // County-qualified links preserve access to every individual map marker.
    const cityCountByKey = {};
    const canonicalRecordByKey = {};
    mappableCities.forEach(rec => {
      const key = `${rec.name}, ${rec.state}`;
      cityCountByKey[key] = (cityCountByKey[key] || 0) + 1;
      const current = canonicalRecordByKey[key];
      if (!current || (rec.value ?? -Infinity) > (current.value ?? -Infinity)) {
        canonicalRecordByKey[key] = rec;
      }
    });

    function selectCity(hit, method) {
      const countyParam = hit.isDuplicate ? hit.rec.county : null;
      setCityUrl(hit.key, countyParam);
      showInfo(infoBox, {
        title: hit.label, value: hit.rec.value, yoy: hit.rec.yoy_pct,
        crime: hit.crime, income: hit.income, track: method,
        regionType: "city",
        profileUrl: cityProfileUrl(hit.rec, hit.crime, canonicalRecordByKey[hit.key] === hit.rec),
        shareUrl: cityShareUrl(hit.key, countyParam),
      });
    }

    mappableCities.forEach(rec => {
      const key = `${rec.name}, ${rec.state}`;
      const isDuplicate = cityCountByKey[key] > 1;
      const label = isDuplicate ? `${key} (${rec.county})` : key;
      const crime = window.CityIdentity.matchedSource(rec, crimeByCityKey, cityCandidates);
      const income = window.CityIdentity.matchedSource(rec, incomeByCityKey, cityCandidates, true);
      const radius = 4 + Math.min(10, Math.sqrt(rec.value) / 120);
      const marker = L.circleMarker([rec.lat, rec.lon], {
        radius,
        fillColor: colorForValue(rec.value, breaks),
        fillOpacity: 0.85,
        color: "#0f1419",
        weight: 1,
      });

      marker.bindTooltip(`${label}<br><b>${fmtMoney(rec.value)}</b>`, { sticky: true });
      marker.on("click", () => {
        map.setView([rec.lat, rec.lon], Math.max(map.getZoom(), 9));
        selectCity({ marker, rec, crime, income, key, label, isDuplicate }, "map_click");
      });

      marker.addTo(cluster);
      const hit = { marker, rec, crime, income, key, label, isDuplicate };
      markerBySearchLabel[label] = hit;
      markerByCityCounty[`${key}|${rec.county}`] = hit;
      if (canonicalRecordByKey[key] === rec) canonicalMarkerByKey[key] = hit;
    });

    const names = Object.keys(markerBySearchLabel).sort();
    cityListEl.innerHTML = names.map(n => `<option value="${escapeAttr(n)}"></option>`).join("");

    function focusCity(hit, method) {
      selectCity(hit, method);
      const point = [hit.rec.lat, hit.rec.lon];
      const size = map.getSize();
      const panel = searchBox.parentElement;
      const top = panel.offsetTop + panel.offsetHeight;
      // On phones the card can cover the map center. Measure after rendering:
      // income and crime data change how much room the selected city needs.
      if (infoBox.offsetLeft + infoBox.offsetWidth > size.x / 2 && infoBox.offsetTop > top) {
        map.fitBounds([point, point], {
          maxZoom: 10,
          paddingTopLeft: [0, top],
          paddingBottomRight: [0, size.y - infoBox.offsetTop],
        });
      } else {
        map.setView(point, 10);
      }
      hit.marker.openTooltip();
    }

    function normalizeLabel(label) {
      return label.trim().toLowerCase().replace(/\s+/g, " ").replace(/ ?, ?/g, ", ");
    }

    searchBox.addEventListener("change", () => {
      const query = searchBox.value.trim();
      if (!query) return;
      let hit = markerBySearchLabel[query];
      if (!hit) {
        // Keep the county qualifier and never guess between similar labels.
        const normalized = normalizeLabel(query);
        const matches = names.filter(name => normalizeLabel(name) === normalized);
        if (matches.length !== 1) return;
        hit = markerBySearchLabel[matches[0]];
      }
      searchBox.value = hit.label;
      focusCity(hit, "search");
    });

    // Store selection in the fragment so it does not create thousands of
    // crawlable map URLs. Legacy query-string links remain backward compatible.
    const fragmentParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const legacyParams = new URLSearchParams(window.location.search);
    const params = fragmentParams.has("city") ? fragmentParams : legacyParams;
    const linkedCity = params.get("city");
    const linkedCounty = params.get("county");
    const linkedHit = linkedCity && (linkedCounty
      ? markerByCityCounty[`${linkedCity}|${linkedCounty}`]
      : canonicalMarkerByKey[linkedCity]);
    if (linkedHit) focusCity(linkedHit, "deep_link");
  })
  .catch(err => {
    console.error(err);
    infoBox.innerHTML = `<div class="placeholder">Couldn't load map data. Check your connection and try again.</div>`;
  });
