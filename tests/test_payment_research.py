"""Recalculate the fixed October example independently of the reader's JS."""
import json
import re
import unittest
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = 'mortgage-under-1500.html'
DATA = 'data/analysis/mortgage-under-1500-2026-10.json'


def monthly(value, rate):
    r = Decimal(rate) / 1200
    return Decimal(value) * Decimal('0.80') * r / (1 - (1 + r) ** -360)


class PaymentStudyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = json.loads((ROOT / DATA).read_text(encoding='utf-8'))
        cls.rows = cls.data['counties']
        cls.html = (ROOT / PAGE).read_text(encoding='utf-8')

    def test_source_coverage(self):
        self.assertEqual(self.data['as_of'], '2026-10-31')
        self.assertEqual(len(self.rows), 3107)
        for key in ('fips', 'url'):
            self.assertEqual(len({r[key] for r in self.rows}), len(self.rows))
        self.assertEqual(set(self.data['states']), {r['state'] for r in self.rows})
        for row in self.rows:
            self.assertRegex(row['fips'], r'^\d{5}$')
            self.assertRegex(row['url'], r'^/counties/[a-z0-9-]+\.html$')
            self.assertTrue(isinstance(row['value'], int) and row['value'] > 0)

    def test_chart_and_headline(self):
        counts = {}
        for rate in (5, 6, 7):
            count = sum(monthly(r['value'], rate) < 1500 for r in self.rows)
            pct = 100 * count / len(self.rows)
            counts[rate] = count
            self.assertIn(f'{count:,} ({pct:.1f}%)', self.html)
            self.assertIn(f'width:{pct:.2f}%', self.html)
        self.assertIn(f'{counts[6] - counts[7]} counties', self.html)
        tighter = sum(monthly(r['value'], 6) < 1200 for r in self.rows)
        self.assertIn(f'{tighter:,}', self.html)
        self.assertIn(f'{counts[6] - tighter} fewer', self.html)
        cutoff = Decimal(1500) / monthly(1, 6)
        self.assertIn(f'${int(cutoff):,}', self.html)
        for state in ('OH', 'CA', 'TX'):
            rows = [r for r in self.rows if r['state'] == state]
            n = sum(monthly(r['value'], 6) < 1500 for r in rows)
            self.assertIn(f'{n} of {len(rows)} in {self.data["states"][state]}', self.html)

    def test_examples_and_links(self):
        by_id = {r['fips']: r for r in self.rows}
        for fips in ('48113', '48439', '48201'):
            row = by_id[fips]
            body = self.html.split(f'href="{row["url"]}">', 1)[1].split('</tr>', 1)[0]
            self.assertTrue(body.startswith(row['name'].removesuffix(' County') + '</a>'))
            values = ''.join(f'<td>${monthly(row["value"], rate):,.2f}</td>' for rate in (6, 7))
            self.assertIn(values, body)
        dallas = by_id['48113']['value']
        for amount in (1500 - monthly(dallas, 6), Decimal(dallas) / 5):
            self.assertIn(f'${amount:,.2f}', self.html)
        self.assertIn(f'${dallas:,} home', self.html)
        ranked = sorted((monthly(row['value'], 6), row['fips']) for row in self.rows)
        high = next(i for i, (payment, _) in enumerate(ranked) if payment >= 1500)
        self.assertEqual([key for _, key in ranked[high-1:high+1]], ['31159', '55101'])
        for amount, key in ranked[high-1:high+1]:
            self.assertIn(by_id[key]['url'], self.html)
            self.assertIn(f'${amount:,.2f}', self.html)
        self.assertIn(f'{(ranked[high][0]-ranked[high-1][0])*100:.0f} cents', self.html)

    def test_social_preview_shares_the_study_not_the_generic_map(self):
        image = 'assets/mortgage-under-1500-2026-10.png'
        entries = re.findall(r'<meta (?:property|name)="([^"]+)" content="([^"]+)"', self.html)
        tags = dict(entries)
        for prefix in ('og', 'twitter'):
            images = [value for key, value in entries if key == f'{prefix}:image']
            self.assertEqual(images, [f'https://homepricemap.us/{image}'])
            alt = tags[f'{prefix}:image:alt']
            for rate in (6, 7):
                count = sum(monthly(row['value'], rate) < 1500 for row in self.rows)
                self.assertIn(f'{count:,} at {rate}%', alt)
            for term in ('October 2026', '$1,500', 'principal and interest', '20% down', '30-year'):
                self.assertIn(term, alt)
        png = (ROOT / image).read_bytes()
        self.assertEqual(png[:8], b'\x89PNG\r\n\x1a\n')
        for offset, dimension, size in ((16, 'width', 1200), (20, 'height', 630)):
            self.assertEqual(int.from_bytes(png[offset:offset + 4], 'big'), size)
            self.assertEqual(tags[f'og:image:{dimension}'], str(size))

    def test_share_controls_are_part_of_the_enhanced_lookup(self):
        controls = self.html.split('id="studyControls" hidden>', 1)[1].split('</section>', 1)[0]
        self.assertIn('id="copyStudy"', controls)
        self.assertIn('id="studyLink"', controls)
        self.assertIn('id="studyStatus"', controls)
        self.assertIn('readonly', controls)

    def test_discovery_and_fallback(self):
        self.assertEqual(self.html.count('<h1>'), 1)
        self.assertIn(f'rel="canonical" href="https://homepricemap.us/{PAGE}"', self.html)
        self.assertIn(f'href="/{DATA}"', self.html)
        for text in ['20% down', '30-year', 'principal and interest', 'not a rate quote',
                     'property taxes', 'insurance', 'HOA', 'October 2026', 'Zillow Home Value Index']:
            self.assertIn(text, self.html)
        for path in ['index.html', 'compare.html']:
            self.assertIn(f'href="{PAGE}"', (ROOT / path).read_text(encoding='utf-8'))
        builder = (ROOT / 'scripts/state_pages_builder.py').read_text(encoding='utf-8')
        self.assertEqual(builder.count(f'SITE_URL + "/{PAGE}"'), 1)
        self.assertLess(self.html.index('/js/mortgage.js'), self.html.index('/js/payment-research.js'))
        self.assertNotRegex(self.html, r'adsbygoogle|/click-|data-affiliate=')
