import json
import re
import unittest
from pathlib import Path
from urllib.parse import unquote


ROOT = Path(__file__).resolve().parents[1]
MAINTAINED_PAGES = (
    "about.html",
    "affordability.html",
    "build-vs-buy.html",
    "cheapest-counties-arent-the-most-affordable.html",
    "cities.html",
    "contact.html",
    "counties.html",
    "gonzales-vs-ascension-parish-home-values.html",
    "home-price-trends-by-state-2026.html",
    "los-angeles-county-home-price-gaps.html",
    "mortgage-under-1500.html",
    "index.html",
    "methodology.html",
    "privacy-policy.html",
)
BUILDERS = (
    "scripts/city_pages_builder.py",
    "scripts/seo_pages_builder.py",
    "scripts/state_pages_builder.py",
)


class DiscoveryFeatureTests(unittest.TestCase):
    def test_topbars_keep_a_home_link_when_mobile_hides_the_first_nav_item(self):
        for relative in MAINTAINED_PAGES + ("compare.html", "404.html") + BUILDERS:
            with self.subTest(page=relative):
                html = (ROOT / relative).read_text(encoding="utf-8")
                headers = re.findall(r'<header class="topbar">(.*?)</header>', html, re.S)
                self.assertEqual(2 if relative == "scripts/state_pages_builder.py" else 1, len(headers))
                for header in headers:
                    before_nav = header.split("<nav", 1)[0]
                    self.assertRegex(
                        before_nav,
                        r'<a\b(?=[^>]*class="brand")(?=[^>]*href="/")[^>]*>Home<span>Price</span>Map</a>',
                    )

    def test_maps_connect_their_coverage_notes_to_original_examples(self):
        method = (ROOT / "methodology.html").read_text(encoding="utf-8")
        for page, example, section in (
            ("cities.html", "gonzales-vs-ascension-parish-home-values.html", "coverage"),
            ("counties.html", "cheapest-counties-arent-the-most-affordable.html", "crime"),
        ):
            with self.subTest(page=page):
                html = (ROOT / page).read_text(encoding="utf-8")
                reading = html.split('<section class="content-section">', 1)[1].split("</section>", 1)[0]
                self.assertIn(f'href="{example}"', reading)
                self.assertTrue((ROOT / example).is_file())
                self.assertIn(f'href="methodology.html#{section}"', reading)
                self.assertIn(f'id="{section}"', method)

    def test_coverage_and_update_notes_distinguish_published_data_from_daily_checks(self):
        about = (ROOT / "about.html").read_text(encoding="utf-8").lower()
        method = (ROOT / "methodology.html").read_text(encoding="utf-8").lower()
        self.assertNotIn("every u.s. county", about)
        self.assertNotIn("home values update daily", method)
        self.assertIn("monthly", method)
        self.assertIn("5,000", method)
        self.assertIn("principal and interest", method)
        self.assertIn('href="compare.html', method)

    def test_home_answers_local_cost_search_without_promising_a_sale_average(self):
        home = (ROOT / "index.html").read_text(encoding="utf-8")
        description = re.search(r'<meta name="description" content="([^"]+)"', home)[1]
        self.assertIn("cost of a house", description)
        self.assertIn("typical home values", description)
        self.assertIn("<h2>What’s the average cost of a house in my area?</h2>", home)
        self.assertIn("not an average of sale prices", home)
        self.assertIn('href="#homePlaceSearch"', home)

    def test_comparison_entry_describes_the_tool_and_offers_maps_and_examples(self):
        html = (ROOT / "compare.html").read_text(encoding="utf-8")
        title = "Compare Home Prices &amp; Payments by City or County | HomePriceMap"
        self.assertIn(f"<title>{title}</title>", html)
        self.assertIn(f'property="og:title" content="{title}"', html)
        description = re.search(r'<meta name="description" content="([^"]+)"', html)[1]
        self.assertIn(f'property="og:description" content="{description}"', html)
        self.assertIn("side by side", description)
        self.assertIn("<h1>Compare home prices by city and county</h1>", html)
        self.assertEqual(1, html.count("<h1>"))
        self.assertIn("typical home values", html)
        self.assertIn("up to three", html)
        main = html.split("<main", 1)[1].split("</main>", 1)[0]
        for page in ("cities.html", "counties.html", "gonzales-vs-ascension-parish-home-values.html"):
            self.assertIn(f'href="{page}"', main)
        self.assertIn('href="#places=city%3Ala-gonzales,county%3A22005"', main)
        self.assertIn("monthly", html)

    def test_ga4_uses_production_only_shared_loader(self):
        for relative in MAINTAINED_PAGES + ("compare.html",) + BUILDERS:
            text = (ROOT / relative).read_text(encoding="utf-8")
            with self.subTest(page=relative):
                self.assertIn('<script src="/js/analytics-loader.js"></script>', text)
                self.assertNotIn("googletagmanager.com/gtag/js", text)

    def test_compare_page_has_canonical_accessible_search_and_states(self):
        html = (ROOT / "compare.html").read_text(encoding="utf-8")

        self.assertIn('<link rel="canonical" href="https://homepricemap.us/compare.html">', html)
        self.assertNotIn('name="robots" content="noindex', html)
        self.assertIn('id="compareSearch"', html)
        self.assertIn('role="combobox"', html)
        self.assertIn('aria-controls="compareSearchResults"', html)
        self.assertIn('id="compareSearchResults"', html)
        self.assertIn('id="comparisonEmpty"', html)
        self.assertIn('id="comparisonError"', html)
        self.assertIn('id="copyComparison"', html)
        self.assertIn('src="js/place-search.js"', html)
        self.assertIn('src="js/compare.js"', html)

    def test_homepage_has_direct_place_finder_and_comparison_entry(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")

        self.assertIn('id="homePlaceSearch"', html)
        self.assertIn('role="combobox"', html)
        self.assertIn('aria-controls="homePlaceSearchResults"', html)
        self.assertIn('id="homePlaceSearchResults"', html)
        self.assertIn('href="compare.html"', html)
        self.assertIn('src="js/place-search.js"', html)

    def test_homepage_county_action_sits_with_finder_and_keeps_the_existing_card(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        finder = html.split('<section class="home-finder"', 1)[1].split("</section>", 1)[0]

        self.assertIn('<a class="button-link" href="counties.html">Explore county home values</a>', finder)
        self.assertIn('href="compare.html"', finder)
        self.assertIn('<title>U.S. Home Price Map by County &amp; City | HomePriceMap</title>', html)
        self.assertRegex(html, r'<a class="choice-card" href="counties\.html">\s*<span[^>]*>[^<]*</span>\s*<h2>Home Values by County</h2>')

    def test_county_map_copy_describes_search_change_and_profiles(self):
        html = (ROOT / "counties.html").read_text(encoding="utf-8")
        descriptions = re.findall(
            r'<meta (?:name|property)="(?:description|og:description|twitter:description)" content="([^"]+)">',
            html,
        )
        self.assertEqual(3, len(descriptions))
        self.assertEqual(1, len(set(descriptions)))
        for text in ("tracked U.S. counties", "year-over-year", "county profiles"):
            self.assertIn(text, descriptions[0])
        self.assertIn('<h3 id="countySearchHeading">Search counties</h3>', html)
        self.assertRegex(html, r'<input[^>]+id="searchBox"[^>]+aria-labelledby="countySearchHeading"')
        self.assertIn('<h1>Median Home Price by County Map (2026)</h1>', html)
        self.assertIn("Search for a county and state", html)
        self.assertIn("county profile link", html)
        self.assertNotIn("every U.S. county", html)

    def test_city_map_search_uses_the_visible_heading_as_its_name(self):
        html = (ROOT / "cities.html").read_text(encoding="utf-8")
        self.assertEqual(1, html.count('<h3 id="citySearchHeading">Search cities</h3>'))
        self.assertRegex(html, r'<input[^>]+id="searchBox"[^>]+aria-labelledby="citySearchHeading"')
        self.assertIn('list="cityList"', html)
        intro = html.split('<h1>', 1)[1].split('<h2', 1)[0]
        self.assertIn('Austin, TX', intro)
        self.assertIn('Where available, you’ll also see the year-over-year change', intro)
        self.assertIn('<a href="compare.html">compare up to three cities or counties</a>', intro)
        self.assertTrue((ROOT / 'compare.html').is_file())

    def test_comparison_example_links_to_two_real_catalog_places(self):
        html = (ROOT / "compare.html").read_text(encoding="utf-8")
        empty = html.split('id="comparisonEmpty"', 1)[1].split("</div>", 1)[0]
        link = re.search(r'href="#places=([^"]+)">Compare Los Angeles and Lancaster, CA</a>', empty)
        self.assertIsNotNone(link)

        ids = [unquote(value) for value in link.group(1).split(",")]
        self.assertEqual(["city:ca-los-angeles", "city:ca-lancaster"], ids)
        catalog = json.loads((ROOT / "data" / "place_index.json").read_text(encoding="utf-8"))
        by_id = {row["id"]: row for row in catalog["places"]}
        for place_id in ids:
            with self.subTest(place_id=place_id):
                self.assertEqual("CA", by_id[place_id]["state"])
                self.assertTrue((ROOT / by_id[place_id]["url"].lstrip("/")).is_file())

    def test_missing_pages_offer_root_relative_navigation_without_being_indexed(self):
        html = (ROOT / "404.html").read_text(encoding="utf-8")
        self.assertIn('<meta name="robots" content="noindex, follow">', html)
        self.assertEqual(1, html.count("<h1>"))
        self.assertIn('role="combobox"', html)
        self.assertIn('aria-controls="notFoundSearchResults"', html)
        self.assertIn('id="notFoundSearchResults"', html)
        self.assertIn('href="/css/style.css"', html)
        self.assertIn('src="/js/place-search.js"', html)
        self.assertIn('src="/js/analytics-loader.js"', html)
        for route in ("/", "/cities.html", "/counties.html", "/states.html", "/compare.html"):
            self.assertIn('href="{}"'.format(route), html)
        self.assertNotIn('rel="canonical"', html)
        self.assertNotIn('http-equiv="refresh"', html)
        self.assertNotIn("adsbygoogle", html)
        for builder in ("scripts/state_pages_builder.py", "scripts/seo_pages_builder.py"):
            self.assertNotIn('SITE_URL + "/404.html"', (ROOT / builder).read_text(encoding="utf-8"))

    def test_search_controller_covers_keyboard_and_failure_states(self):
        script = (ROOT / "js" / "place-search.js").read_text(encoding="utf-8")

        for token in (
            '"ArrowDown"',
            '"ArrowUp"',
            '"Enter"',
            '"Escape"',
            "aria-activedescendant",
            "place_index.json",
            "normalize(\"NFD\")",
            "HomePriceSearch",
            "requestNumber += 1;",
        ):
            with self.subTest(token=token):
                self.assertIn(token, script)

    def test_comparison_controller_uses_fragment_not_query_state(self):
        script = (ROOT / "js" / "compare.js").read_text(encoding="utf-8")

        self.assertIn('const MAX_PLACES = 3;', script)
        self.assertIn('window.location.hash', script)
        self.assertIn('#places=', script)
        self.assertNotIn('window.location.search', script)
        self.assertIn('navigator.clipboard', script)
        self.assertIn('history.replaceState', script)
        self.assertIn('trackEvent', script)
        self.assertIn('copyStatus.textContent = "";', script)

    def test_navigation_and_builder_templates_link_to_compare(self):
        missing = []
        for relative in MAINTAINED_PAGES + BUILDERS:
            text = (ROOT / relative).read_text(encoding="utf-8")
            if not re.search(r'<a[^>]+href="(?:\.\./|/)?compare\.html"', text):
                missing.append(relative)
        self.assertEqual([], missing)

        for relative in ("scripts/city_pages_builder.py", "scripts/seo_pages_builder.py"):
            text = (ROOT / relative).read_text(encoding="utf-8")
            self.assertIn("compare.html#places={compare_id}", text)
            self.assertIn("history_section=render_history_section(", text)
            self.assertIn("prune_stale_html(", text)
            self.assertIn("minimum_expected=MIN_EXPECTED_PROFILES", text)

    def test_state_builder_sitemap_has_one_compare_url(self):
        builder = (ROOT / "scripts" / "state_pages_builder.py").read_text(encoding="utf-8")
        self.assertEqual(1, builder.count('SITE_URL + "/compare.html"'))

    def test_refresh_workflow_builds_catalog_before_final_state_builder(self):
        workflow = (ROOT / ".github" / "workflows" / "update-data.yml").read_text(encoding="utf-8")
        city_position = workflow.index("python scripts/city_pages_builder.py")
        county_position = workflow.index("python scripts/seo_pages_builder.py")
        catalog_position = workflow.index("python scripts/place_index_builder.py")
        state_position = workflow.index("python scripts/state_pages_builder.py")
        # County pages discover city links from files already on disk. The
        # city builder must prune/create those files first on every run.
        self.assertLess(city_position, county_position)
        self.assertLess(county_position, catalog_position)
        self.assertLess(catalog_position, state_position)
        self.assertIn("data/place_index.json", workflow)

    def test_feature_layout_has_mobile_and_accessibility_rules(self):
        stylesheet = (ROOT / "css" / "style.css").read_text(encoding="utf-8")
        for selector in (
            ".place-search",
            ".place-search-results",
            ".comparison-grid",
            ".comparison-card",
            ".history-chart",
            ".history-chart-labels",
            ".sr-only",
        ):
            with self.subTest(selector=selector):
                self.assertIn(selector, stylesheet)
        mobile = stylesheet[stylesheet.index("@media (max-width: 700px)") :]
        self.assertIn(".comparison-grid", mobile)
        self.assertIn("header.topbar nav a:first-child", mobile)
        self.assertIn(".theme-toggle { margin-left: 10px; }", mobile)
        self.assertIn(
            "grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));",
            stylesheet,
        )


if __name__ == "__main__":
    unittest.main()
