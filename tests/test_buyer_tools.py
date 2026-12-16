"""Public navigation, editorial examples and privacy guarantees for the two buyer pages."""
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class BuyerToolTests(unittest.TestCase):
    def test_build_cost_example(self):
        guide = (ROOT / "build-vs-buy.html").read_text(encoding="utf-8")
        body = guide.split("<tbody>", 1)[1].split("</tbody>", 1)[0]
        rows = re.findall(r'<tr><th scope="row">[^<]+</th><td>\$([\d,]+)</td><td>\$([\d,]+)</td></tr>', body)
        self.assertGreaterEqual(len(rows), 5)
        buy, build = zip(*[(int(a.replace(',', '')), int(b.replace(',', ''))) for a, b in rows])
        self.assertEqual(sum(buy), 300000)
        self.assertEqual(sum(build), 315000)
        self.assertIn(f'<td>${sum(buy):,}</td><td>${sum(build):,}</td>', guide)
        extras = sum(build[1:])
        for value in [extras, sum(buy) - extras, build[1] - (sum(build) - sum(buy))]:
            self.assertIn(f'${value:,}', guide)
        self.assertIn(f'${sum(build)-sum(buy):,}', guide)
        self.assertIn("Architectural Designs", guide)
        self.assertIn("hypothetical", guide)

    def test_budget_example(self):
        html = (ROOT / "affordability.html").read_text(encoding="utf-8")
        payment = 75000 * 28 / 1200 - 450
        r = .06 / 12
        price = int(payment * (1 - (1 + r) ** -360) / r / .8)
        for value in (75000, 450, payment, price):
            self.assertIn(f'${value:,.0f}', html)
        self.assertNotRegex(html, r'<form\b|data-affiliate=|/click-')

    def test_discovery(self):
        builder = (ROOT / "scripts/state_pages_builder.py").read_text(encoding="utf-8")
        for page in ("affordability.html", "build-vs-buy.html"):
            html = (ROOT / page).read_text(encoding="utf-8")
            self.assertEqual(html.count('<h1>'), 1)
            self.assertIn(f'rel="canonical" href="https://homepricemap.us/{page}"', html)
            self.assertEqual(builder.count(f'SITE_URL + "/{page}"'), 1)
            self.assertIn(f'href="{page}"', (ROOT / "index.html").read_text(encoding="utf-8"))
            for dest in re.findall(r'(?:src|href)="/([^"#?]+)', html):
                self.assertTrue((ROOT / dest).is_file(), dest)
