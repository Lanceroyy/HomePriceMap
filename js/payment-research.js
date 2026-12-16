// Keep the article's prices pinned to its reporting month, even as profiles refresh.
(async function () {
  const byId = id => document.getElementById(id);
  const state = byId("studyState");
  const county = byId("studyCounty");
  const rate = byId("studyRate");
  const profile = byId("studyProfile");
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const count = n => n.toLocaleString("en-US");

  try {
    const response = await fetch("/data/analysis/mortgage-under-1500-2026-10.json");
    if (!response.ok) throw Error("Unavailable snapshot");
    const { counties, states, as_of } = await response.json();
    if (as_of !== "2026-10-31" || counties.length !== 3107) throw Error("Unexpected snapshot");

    for (const [key, name] of Object.entries(states)) state.add(new Option(name, key));
    state.value = "TX";
    let local;
    function setCounties() {
      local = counties.filter(row => row.state === state.value);
      county.replaceChildren(...local.map(row => new Option(row.name, row.fips)));
    }

    function render() {
      const selected = local.find(row => row.fips === county.value);
      const estimate = row => mortgageEstimate(row.value, 20, Number(rate.value), 30);
      const under = row => estimate(row).monthly < 1500;
      const { monthly, downPayment } = estimate(selected);
      const remaining = 1500 - monthly;
      byId("studyPayment").textContent = money.format(monthly) + " per month";
      byId("studyGap").textContent = money.format(Math.abs(remaining)) +
        (remaining > 0 ? " under" : " over") + " $1,500 · principal and interest only";
      byId("studyPrice").textContent = money.format(selected.value) + " home value · " +
        money.format(downPayment) + " down";
      byId("studyCount").textContent = `At ${rate.value}%, ${local.filter(under).length} of ${local.length} in ${states[state.value]} and ${count(counties.filter(under).length)} of ${count(counties.length)} nationwide fall below $1,500.`;
      profile.href = selected.url + "#mortgage-calculator";
      profile.textContent = `Try different loan terms with the latest ${selected.name} value →`;
    }

    setCounties();
    county.value = "48113";
    render();
    state.addEventListener("change", () => { setCounties(); render(); });
    for (const field of [county, rate]) field.addEventListener("change", render);
    byId("studyFallback").hidden = true;
    byId("studyControls").hidden = false;
  } catch {
    // Keep the full narrative, chart and source download usable without JS or data.
    byId("studyFallback").prepend("The county lookup couldn't load. ");
  }
})();
