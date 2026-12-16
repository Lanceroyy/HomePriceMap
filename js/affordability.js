// Invert the same fixed-rate payment used on the profiles. No household
// inputs go into URLs, storage, the place catalog or analytics.
function budgetEstimate(income, share, extras, down, rate, years) {
  if (!Number.isSafeInteger(income) || income <= 0 || income > 99999999 ||
      !Number.isFinite(share) || share <= 0 || share > 100 ||
      !Number.isFinite(extras) || extras < 0 || extras > 9999999 ||
      !Number.isFinite(down) || down < 0 || down > 99.99) return null;
  const unit = mortgageEstimate(1, 0, rate, years);
  // Keep hundredths of a percent and cents integral until the final division.
  // Subtracting a 99.99% down payment from $1 loses precision at the boundary.
  const financed = 10000 - Math.round(down * 100);
  const annual = income * Math.round(share * 100);
  const available = annual - 12 * Math.round(extras * 100) * 100;
  if (!unit || available <= 0) return null;
  const monthly = annual / 120000;
  const payment = available / 120000;
  const price = Math.floor(rate === 0
    ? available * years / financed
    : available / (12 * financed * unit.monthly));
  if (price < 1 || price > 999999999) return null;
  return { monthly, payment, price, cash: price * down / 100 };
}

function matchingPlaces(places, limit, state, type) {
  return places.filter(p => p.type === type && (!state || p.state === state) &&
    Number.isFinite(p.value) && p.value > 0 && p.value <= limit)
    .sort((a, b) => b.value - a.value);
}

(function () {
  const byId = id => document.getElementById(id);
  const tool = byId("budgetTool");
  if (!tool || typeof mortgageEstimate !== "function") return;
  const inputs = [...byId("budgetFields").querySelectorAll("input")];
  const years = byId("budgetYears");
  const state = byId("budgetState");
  const type = byId("budgetType");
  const list = byId("budgetList");
  const more = byId("budgetMore");
  const count = byId("budgetCount");
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const dollars = value => "$" + value.toLocaleString("en-US");
  const month = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
  let catalog, matches, estimate;

  function appendMatches() {
    const start = list.children.length;
    for (const place of matches.slice(start, start + 10)) {
      const li = document.createElement("li");
      const link = document.createElement("a");
      link.href = place.url + "#mortgage-calculator";
      link.textContent = place.name + ", " + place.state;
      const price = document.createElement("strong");
      price.textContent = dollars(place.value);
      const date = document.createElement("small");
      const stamp = Date.parse(place.as_of);
      date.textContent = (Number.isFinite(stamp) ? month.format(stamp) : "Date unavailable") + " · Estimate a payment →";
      link.append(price, date);
      li.appendChild(link);
      list.appendChild(li);
    }
    more.hidden = list.children.length >= matches.length;
    if (start) list.children[start].firstElementChild.focus();
  }

  function showPlaces() {
    byId("budgetPlaces").hidden = !estimate;
    list.replaceChildren();
    more.hidden = true;
    if (!estimate || !catalog) return;
    matches = matchingPlaces(catalog, estimate.price, state.value, type.value);
    count.textContent = matches.length
      ? matches.length.toLocaleString("en-US") + (matches.length === 1 ? " match." : " matches.") +
        " Closest to your limit first. Select a place to try a different price."
      : "No published places match. Try another state or switch between cities and counties.";
    appendMatches();
  }

  function update() {
    const invalid = inputs.find(input => !input.validity.valid);
    const values = inputs.map(input => input.valueAsNumber);
    estimate = invalid ? null : budgetEstimate(...values, Number(years.value));
    byId("budgetResult").hidden = !estimate;
    const error = byId("budgetError");
    error.hidden = !!estimate;
    if (estimate) {
      byId("budgetPrice").textContent = dollars(estimate.price);
      byId("budgetMonthly").textContent = money.format(estimate.monthly);
      byId("budgetCosts").textContent = "−" + money.format(values[2]);
      byId("budgetPayment").textContent = money.format(estimate.payment);
      byId("budgetCash").textContent = money.format(estimate.cash);
    } else if (invalid) {
      error.textContent = invalid.labels[0].firstChild.textContent.trim() + ": " + invalid.validationMessage;
    } else {
      error.textContent = values[0] * values[1] / 1200 <= values[2]
        ? "Other costs use the entire monthly budget. Nothing is left for principal and interest."
        : "This estimate is outside the calculator’s $1–$999,999,999 price range.";
    }
    showPlaces();
  }

  byId("budgetFields").addEventListener("input", update);
  state.addEventListener("change", showPlaces);
  type.addEventListener("change", showPlaces);
  more.addEventListener("click", appendMatches);
  byId("budgetReset").addEventListener("click", () => {
    for (const input of inputs) input.value = input.defaultValue;
    years.selectedIndex = state.selectedIndex = type.selectedIndex = 0;
    update();
    inputs[0].focus();
  });
  update();
  byId("budgetFallback").hidden = true;
  tool.hidden = false;

  // A network failure must not take the standalone estimate away.
  async function loadPlaces() {
    try {
      const { loadCatalog, stateNames } = window.HomePriceSearch;
      const places = await loadCatalog();
      if (!places.length) throw new Error("No places");
      const states = new Set(places.map(place => place.state));
      for (const code of [...states].sort((a, b) => stateNames[a].localeCompare(stateNames[b]))) {
        state.add(new Option(stateNames[code], code));
      }
      catalog = places;
    } catch {
      state.disabled = type.disabled = true;
      count.textContent = "Place data couldn’t load. Your estimate still works. Reload to try again.";
      return;
    }
    showPlaces();
  }
  loadPlaces();
})();
