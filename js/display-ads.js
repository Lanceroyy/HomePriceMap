// Manual placements only. Set any slot to null to stop loading it.
// Keep Auto ads off: this site's maps and tools are excluded by design.
(() => {
  "use strict";
  const slots = { home: "5798828293", article: "5603863502", state: "9328532273" };
  const marker = document.currentScript;
  const placement = marker.dataset.placement;
  const slot = slots[placement];
  if (typeof slot !== "string" || !/^\d+$/.test(slot)) return;

  // Never fall back to site-wide ads, including on pages containing maps.
  const path = location.pathname;
  const allowed = {
    home: path === "/" || path === "/index.html",
    state: /^\/states\/[a-z-]+\.html$/.test(path),
    article: path === "/cheapest-counties-arent-the-most-affordable.html" ||
             path === "/home-price-trends-by-state-2026.html",
  };
  const heading = marker.nextElementSibling;
  if (location.origin !== "https://homepricemap.us" || !allowed[placement] ||
      !heading || document.documentElement.classList.contains("map-page") ||
      !window.IntersectionObserver) return;

  const screen = matchMedia("screen and (min-width: 360px) and (min-height: 420px)");
  const belowFold = () => screen.matches &&
    heading.getBoundingClientRect().top >= document.documentElement.clientHeight + 40;

  // An empty response can arrive while the next paragraph is being read.
  // Reclaim space below the viewport only; otherwise keep the text still.
  function watchStatus(box, unit) {
    const status = new MutationObserver(() => {
      if (!unit.dataset.adStatus) return;
      status.disconnect();
      if (unit.dataset.adStatus !== "unfilled") return;
      if (box.getBoundingClientRect().top >= document.documentElement.clientHeight) {
        box.remove();
      } else {
        box.style.visibility = "hidden";
      }
    });
    status.observe(unit, { attributes: true, attributeFilter: ["data-ad-status"] });
  }

  const client = "ca-pub-4948007323848015";
  function render() {
    // No empty box if blocked, or a late insertion above the reader.
    if (!belowFold() || typeof window.adsbygoogle?.push !== "function") return;
    const box = document.createElement("aside");
    box.className = "display-ad";
    // A rendered iframe can retain its original width after rotation.
    // Choose one size for this view; don't refresh it on resize.
    box.dataset.size = matchMedia("(min-width: 800px)").matches ? "wide" :
      matchMedia("(min-width: 520px)").matches ? "medium" : "small";
    box.setAttribute("aria-label", "Advertisements");
    const label = document.createElement("span");
    label.textContent = "Advertisements";
    const unit = document.createElement("ins");
    unit.className = "adsbygoogle";
    unit.dataset.adClient = client;
    unit.dataset.adSlot = slot;
    box.append(label, unit);
    marker.after(box);
    // Missing styles or a hidden ancestor: don't request a zero-size ad.
    if (!unit.offsetWidth || !unit.offsetHeight) {
      box.remove();
      return;
    }
    try {
      watchStatus(box, unit);
      window.adsbygoogle.push({});
    } catch {
      box.remove();
    }
  }

  const observer = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    observer.disconnect();
    if (!belowFold() || document.querySelector('script[src*="adsbygoogle.js"], ins.adsbygoogle')) return;
    const provider = document.createElement("script");
    provider.async = true;
    provider.crossOrigin = "anonymous";
    provider.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" + client;
    provider.onload = render;
    document.head.append(provider);
  }, { rootMargin: "0px 0px 800px 0px" });
  observer.observe(heading);
})();
