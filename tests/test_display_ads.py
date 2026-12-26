import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
import state_pages_builder as state


class DisplayAdsTests(unittest.TestCase):
    def test_only_selected_reading_pages_opt_in(self):
        placements = {
            "index.html": ("home", "Frequently asked questions"),
            "cheapest-counties-arent-the-most-affordable.html": ("article", "What this measure"),
            "home-price-trends-by-state-2026.html": ("article", "How I calculated this"),
        }
        for page in ROOT.glob("*.html"):
            if page.name == "states.html":  # Generated; check its template below.
                continue
            with self.subTest(page=page.name):
                html = page.read_text(encoding="utf-8")
                self.assertFalse("adsbygoogle" in html)
                self.assertEqual(html.count("display-ads.js"), int(page.name in placements))
                if page.name in placements:
                    kind, heading = placements[page.name]
                    self.assertRegex(html, rf'<script defer src="/js/display-ads\.js" data-placement="{kind}"></script>\s*<h[23]>{heading}')

    def test_verification_matches_authorized_publisher(self):
        home = (ROOT / "index.html").read_text(encoding="utf-8")
        publisher = re.search(r'pub-\d+', (ROOT / "ads.txt").read_text()).group()
        self.assertEqual(home.count(f'name="google-adsense-account" content="ca-{publisher}"'), 1)

    def test_only_state_details_get_a_marker_after_the_directory(self):
        self.assertIn("analytics-loader.js", state.GA_SNIPPET)
        for template in (state.GA_SNIPPET, state.HUB_TEMPLATE, state.STATE_PAGE_TEMPLATE):
            self.assertFalse("adsbygoogle" in template or "display-ads.js" in template)
        self.assertLess(state.STATE_PAGE_TEMPLATE.index("{directory_section}"),
                        state.STATE_PAGE_TEMPLATE.index("{faq_section}"))
        self.assertEqual(state.FAQ_BLOCK.count("display-ads.js"), 1)
        self.assertRegex(state.FAQ_BLOCK, r'<script defer src="/js/display-ads\.js" data-placement="state"></script>\s*<h2>Frequently')

    def test_maps_and_profile_generators_have_no_ads(self):
        for name in ("cities.html", "counties.html", "js/common.js", "js/cities.js",
                     "js/counties.js", "scripts/city_pages_builder.py", "scripts/seo_pages_builder.py"):
            with self.subTest(name=name):
                source = (ROOT / name).read_text(encoding="utf-8")
                self.assertIsNone(re.search(r'adsbygoogle|display-ads\.js|ad-slot', source))
