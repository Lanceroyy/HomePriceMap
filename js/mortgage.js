// Fixed-rate, fully amortizing principal and interest. Round only for display.
function mortgageEstimate(price, downPercent, ratePercent, years) {
  if (!Number.isSafeInteger(price) || price <= 0 || price > 999999999 ||
      !Number.isFinite(downPercent) || downPercent < 0 || downPercent > 100 ||
      !Number.isFinite(ratePercent) || ratePercent < 0 || ratePercent > 100 ||
      ![10, 15, 20, 30].includes(years)) return null;

  const downPayment = price * downPercent / 100;
  const principal = price - downPayment;
  const months = 12 * years;
  const r = ratePercent / 1200;
  // log1p/expm1 avoid subtracting two nearly equal numbers at very low rates.
  const monthly = r === 0 ? principal / months
    : principal * r / -Math.expm1(-months * Math.log1p(r));
  return { downPayment, principal, monthly };
}

// One calculator per document. The comparison uses the same assumptions
// across places; a profile also allows an editable price. No form submission,
// storage, or URL state: shared links should contain places, not budgets.
function setupMortgage(section, profile) {
  const tool = section.querySelector(".payment-tool");
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const seed = Number(section.dataset.price);
  tool.innerHTML = `
    <div class="payment-fields">
      ${profile ? `<label>Home price ($)
        <input id="paymentPrice" type="number" inputmode="numeric" min="1" max="999999999" step="1" value="${seed}" required autocomplete="off">
      </label>` : ""}
      <label>Down payment (%)
        <input id="paymentDown" type="number" inputmode="decimal" min="0" max="100" step="0.01" value="20" required autocomplete="off">
      </label>
      <label>Annual interest rate (%)
        <input id="paymentRate" type="number" inputmode="decimal" min="0" max="100" step="0.001" placeholder="Enter a rate" required autocomplete="off" aria-describedby="paymentNote">
      </label>
      <label>Loan term
        <select id="paymentYears" autocomplete="off">
          <option value="30">30 years</option><option value="20">20 years</option>
          <option value="15">15 years</option><option value="10">10 years</option>
        </select>
      </label>
    </div>
    <div class="payment-summary">
      <h3>Monthly principal &amp; interest</h3>
      <button type="button" class="payment-reset">Reset</button>
    </div>
    <div class="payment-results" role="status" aria-atomic="true"></div>
    <p id="paymentNote">Fixed-rate estimate only, not a quote. Taxes, homeowners and mortgage insurance, HOA dues and fees are extra. ${profile ? "Your inputs stay in this tab." : "Shared links include places only, not these inputs."}</p>
    <div class="payment-offer" hidden></div>`;

  const price = tool.querySelector("#paymentPrice");
  const down = tool.querySelector("#paymentDown");
  const rate = tool.querySelector("#paymentRate");
  const term = tool.querySelector("#paymentYears");
  const results = tool.querySelector(".payment-results");
  const offer = tool.querySelector(".payment-offer");
  let places = [];
  let countedUse = false;

  function update(fromInput = false) {
    offer.hidden = true;
    const errors = [
      [price, "Enter a whole-dollar home price from $1 to $999,999,999."],
      [down, "Enter a down payment from 0% to 100% with up to two decimal places."],
      [rate, "Enter an annual interest rate from 0% to 100% with up to three decimal places."],
    ];
    for (const [field, message] of errors) {
      if (field && !field.validity.valid) {
        results.textContent = field === rate && rate.validity.valueMissing && !rate.validity.badInput
          ? "Enter an annual interest rate to see your estimate." : message;
        return;
      }
    }
    const rows = profile ? [{ value: price.valueAsNumber }] : places;
    const estimates = rows.map(place => mortgageEstimate(Math.round(place.value),
      down.valueAsNumber, rate.valueAsNumber, Number(term.value)));
    if (!rows.length || estimates.some(estimate => !estimate)) {
      results.textContent = "A payment estimate isn’t available for these values.";
      return;
    }
    results.replaceChildren();
    estimates.forEach(({ monthly, principal, downPayment }, i) => {
      const row = document.createElement("div");
      row.className = "payment-row";
      const text = document.createElement("span");
      text.textContent = profile ? "Estimated monthly payment" : `${rows[i].name}, ${rows[i].state}`;
      const figure = document.createElement("strong");
      figure.textContent = usd.format(monthly);
      const detail = document.createElement("small");
      detail.textContent = `${usd.format(downPayment)} down · ${usd.format(principal)} borrowed`;
      row.append(text, figure, detail);
      if (!profile && rows[i].url) {
        const edit = document.createElement("a");
        edit.href = rows[i].url + "#mortgage-calculator";
        edit.textContent = `Try a different price in ${rows[i].name}, ${rows[i].state} →`;
        row.appendChild(edit);
      }
      results.appendChild(row);
    });
    // The page path already identifies the surface. Never send the inputs or
    // results, and don't count presets, resets or every extra keystroke.
    if (fromInput && !countedUse && typeof trackEvent === "function") {
      countedUse = true;
      trackEvent("calculator_use", {});
    }
    if (profile && section.dataset.eligible === "true" && estimates[0].principal > 0) {
      showProfileOffer();
    }
  }

  function showProfileOffer() {
    // Record one render per profile, not a new event on each keystroke.
    // Only include public profile metadata, never the visitor's assumptions.
    if (!offer.firstElementChild && typeof affiliateCta === "function") {
      const { region, regionType } = section.dataset;
      offer.innerHTML = affiliateCta(region, null, regionType, "calculator", true);
      if (offer.firstElementChild) {
        trackEvent("affiliate_cta_view", {
          affiliate: "mortgage", affiliate_placement: affiliatePlacement(regionType, "calculator"),
          region, region_type: regionType, selection_method: "calculator",
        });
      }
    }
    offer.hidden = !offer.firstElementChild;
  }

  tool.addEventListener("input", () => update(true));
  tool.querySelector(".payment-reset").addEventListener("click", () => {
    if (price) price.value = price.defaultValue;
    down.value = down.defaultValue;
    rate.value = "";
    term.selectedIndex = 0;
    update();
    rate.focus();
  });
  if (profile) update();
  return function updatePlaces(next) {
    places = next;
    section.hidden = places.length < 2;
    if (!section.hidden) update();
  };
}

const paymentProfile = document.getElementById("mortgage-calculator");
if (paymentProfile) {
  setupMortgage(paymentProfile, true);
  // Only offer the shortcut once the calculator works on this profile.
  const compare = document.querySelector('.hero a[href^="../compare.html#places="]');
  if (compare) {
    const jump = document.createElement("a");
    jump.className = "payment-link";
    jump.href = "#mortgage-calculator";
    jump.textContent = "Estimate monthly payment →";
    compare.insertAdjacentElement("afterend", jump);
  }
}
const paymentComparison = document.getElementById("comparisonMortgage");
if (paymentComparison) window.updateMortgageComparison = setupMortgage(paymentComparison, false);
