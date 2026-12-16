// Keep the article's prices pinned to its reporting month, even as profiles refresh.
(async function () {
  const byId = id => document.getElementById(id);
  const state = byId("studyState");
  const county = byId("studyCounty");
  const rate = byId("studyRate");
  const profile = byId("studyProfile");
  const copy = byId("copyStudy");
  const status = byId("studyStatus");
  const link = byId("studyLink");
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const count = n => n.toLocaleString("en-US");

  try {
    const response = await fetch("/data/analysis/mortgage-under-1500-2026-10.json");
    if (!response.ok) throw Error("Unavailable snapshot");
    const { counties, states, as_of } = await response.json();
    if (as_of !== "2026-10-31" || counties.length !== 3107) throw Error("Unexpected snapshot");

    for (const [key, name] of Object.entries(states)) state.add(new Option(name, key));
    let local, current;
    function setCounties() {
      local = counties.filter(row => row.state === state.value);
      county.replaceChildren(...local.map(row => new Option(row.name, row.fips)));
    }

    // The study is frozen, but the daily builder may retire a county. Its
    // profile slug depends on both name and state, not just the FIPS code.
    function showProfile(selected) {
      const live = current?.[selected.fips];
      const exists = live?.name === selected.name && live.state === selected.state &&
        Number.isFinite(live.value) && live.value > 0;
      profile.hidden = !exists;
      byId("studyCoverage").hidden = !current || exists;
      if (exists) {
        profile.href = selected.url + "#mortgage-calculator";
        profile.textContent = `Try different loan terms with the latest ${selected.name} value →`;
      } else {
        profile.removeAttribute("href");
      }
    }

    function render(sync = true) {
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
      showProfile(selected);
      // Only share the public study inputs, never query strings or a buyer's budget.
      const hash = `#county=${selected.fips}&rate=${rate.value}`;
      link.value = location.origin + location.pathname + hash;
      link.hidden = true;
      status.textContent = "";
      if (sync) history.replaceState(null, "", hash);
    }

    function restore() {
      const params = new URLSearchParams(location.hash.slice(1));
      const saved = counties.find(row => row.fips === params.get("county"));
      const valid = saved && params.getAll("county").length === 1 &&
        params.getAll("rate").length === 1 && [...rate.options].some(o => o.value === params.get("rate"));
      state.value = valid ? saved.state : "TX";
      setCounties();
      county.value = valid ? saved.fips : "48113";
      rate.value = valid ? params.get("rate") : "6";
      render(false);
      if (!valid && (params.has("county") || params.has("rate"))) {
        status.textContent = "That result is unavailable. Showing Dallas County at 6%.";
      }
    }
    restore();
    window.addEventListener("hashchange", restore);
    state.addEventListener("change", () => { setCounties(); render(); });
    for (const field of [county, rate]) field.addEventListener("change", () => render());
    copy.addEventListener("click", async () => {
      const url = link.value;
      try {
        await navigator.clipboard.writeText(url);
        if (link.value === url) {
          link.hidden = true;
          status.textContent = "Result link copied.";
        }
      } catch {
        if (link.value !== url) return;
        status.textContent = "Copy this link manually:";
        link.hidden = false;
        link.focus();
        link.select();
      }
    });
    byId("studyFallback").hidden = true;
    byId("studyControls").hidden = false;
    // Neither the article nor sharing should wait for the optional live data.
    if (location.hash.startsWith("#county=")) byId("studyHeading").scrollIntoView();
    try {
      const prices = await fetch("/data/county_prices.json");
      if (prices.ok) current = (await prices.json()).counties;
    } catch { /* Keep historical results available offline. */ }
    current ||= {};
    showProfile(local.find(row => row.fips === county.value));
  } catch {
    // Keep the full narrative, chart and source download usable without JS or data.
    byId("studyFallback").prepend("The county lookup couldn't load. ");
  }
})();
