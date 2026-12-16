import json
import re
import unittest
import tempfile
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
ARTICLE = 'los-angeles-county-home-price-gaps.html'
SNAPSHOT = 'data/analysis/los-angeles-county-2026-08.json'
sys.path.insert(0, str(ROOT / 'scripts'))
import state_pages_builder


class ChartParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows = []
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a':
            self.links.append(attrs.get('href', ''))
        if 'data-place-id' in attrs:
            self.rows.append({'id':attrs['data-place-id'], 'value':int(attrs['data-value'])})
        if attrs.get('class') == 'analysis-price-bar':
            self.rows[-1]['width'] = float(re.search(r'width:([\d.]+)%', attrs['style']).group(1))


class LocalAnalysisTests(unittest.TestCase):
    def setUp(self):
        self.snapshot = json.loads((ROOT / SNAPSHOT).read_text(encoding='utf-8'))
        self.article = (ROOT / ARTICLE).read_text(encoding='utf-8')

    def test_main_finding_and_counts_match_frozen_snapshot(self):
        cities = self.snapshot['cities']
        self.assertEqual(76, len(cities))
        self.assertEqual(76, len({c['id'] for c in cities}))
        self.assertTrue(all(c['state'] == 'CA' and c['county'] == 'Los Angeles County'
                            and c['as_of'] == '2026-08-31' for c in cities))
        cheapest, expensive = min(cities, key=lambda c:c['value']), max(cities, key=lambda c:c['value'])
        self.assertEqual(('Lancaster', 'Beverly Hills'), (cheapest['name'], expensive['name']))
        self.assertEqual(7.9, round(expensive['value'] / cheapest['value'], 1))
        self.assertIn('7.9', self.article)
        self.assertIn('76 published city profiles', self.article)
        self.assertIn('August 31, 2026', self.article)
        self.assertIn('October 6, 2026', self.article)
        self.assertIn('not an average of', self.article)
        self.assertIn('not neighboring-city', self.article)

    def test_chart_values_and_linear_widths_match_data(self):
        parser = ChartParser()
        parser.feed(self.article)
        by_id = {p['id']:p for p in self.snapshot['cities'] + [self.snapshot['county']]}
        self.assertEqual(7, len(parser.rows))
        largest = max(p['value'] for p in self.snapshot['cities'])
        for row in parser.rows:
            with self.subTest(place=row['id']):
                self.assertEqual(by_id[row['id']]['value'], row['value'])
                self.assertAlmostEqual(row['value'] / largest * 100, row['width'], places=2)
                self.assertIn('${:,}'.format(row['value']), self.article)
                self.assertIn(by_id[row['id']]['url'], parser.links)
        for href in parser.links:
            if href.startswith('/') and not href.startswith('//'):
                local = urlsplit(href).path.lstrip('/') or 'index.html'
                self.assertTrue((ROOT / local).is_file(), href)

    def test_article_discovery_and_metadata(self):
        self.assertIn('href="{}"'.format(ARTICLE), (ROOT / 'index.html').read_text(encoding='utf-8'))
        self.assertIn('SITE_URL + "/{}"'.format(ARTICLE),
                      (ROOT / 'scripts/state_pages_builder.py').read_text(encoding='utf-8'))
        self.assertEqual(1, self.article.count('<h1>'))
        self.assertIn('href="https://homepricemap.us/{}"'.format(ARTICLE), self.article)
        self.assertIn('src="/js/analytics-loader.js"', self.article)
        self.assertIn('href="/compare.html#places=city:ca-beverly-hills,city:ca-los-angeles,city:ca-lancaster"', self.article)
        self.assertIn('href="/{}"'.format(SNAPSHOT), self.article)
        self.assertIn('aria-hidden="true"', self.article)
        self.assertNotIn('name="robots" content="noindex', self.article)

    def test_final_sitemap_generation_includes_article_once(self):
        with tempfile.TemporaryDirectory() as directory:
            output_root = Path(directory)
            with patch.object(state_pages_builder, 'ROOT', output_root):
                state_pages_builder.build_sitemap([], {'counties':{}})
            sitemap = (output_root / 'sitemap.xml').read_text()
            self.assertEqual(1, sitemap.count('<loc>https://homepricemap.us/{}</loc>'.format(ARTICLE)))
            self.assertNotIn('404.html', sitemap)


class GonzalesAnalysisTests(unittest.TestCase):
    page = 'gonzales-vs-ascension-parish-home-values.html'
    data = 'data/analysis/gonzales-ascension-2026-10.json'

    def test_monthly_gap_uses_only_frozen_values_and_explicit_assumptions(self):
        from decimal import Decimal
        a, b = json.loads((ROOT / self.data).read_text(encoding='utf-8'))['places']
        html = (ROOT / self.page).read_text(encoding='utf-8')
        rate = Decimal('0.06') / 12
        factor = rate / (1 - (1 + rate) ** -360)
        full_gap = (b['value'] - a['value']) * factor
        for amount in (a['value'] * factor * Decimal('.8'), b['value'] * factor * Decimal('.8'),
                       full_gap * Decimal('.8'), full_gap):
            self.assertIn(f'${amount:,.2f}', html)
        for phrase in ('6%', '30-year', '20% down', 'same dollar', 'principal and interest'):
            self.assertIn(phrase, html)

    def test_article_matches_frozen_inputs_and_common_scale(self):
        source = json.loads((ROOT / self.data).read_text(encoding='utf-8'))
        html = (ROOT / self.page).read_text(encoding='utf-8')
        city, parish = source['places']
        self.assertEqual('2026-10-31', source['as_of'])
        self.assertEqual(['city:la-gonzales', 'county:22005'], [city['id'], parish['id']])
        self.assertIsNone(city['income_moe'])
        self.assertEqual(5417, parish['income_moe'])
        for row in (city, parish):
            self.assertIn('href="{}"'.format(row['url']), html)
            self.assertIn('${:,}'.format(row['value']), html)
            self.assertIn('${:,}'.format(row['income']), html)
            self.assertIn('{:.2f}×'.format(row['value'] / row['income']), html)
        self.assertIn('${:,}'.format(parish['value'] - city['value']), html)
        self.assertIn('{:.2f}×'.format(city['value'] / parish['income']), html)
        gaps = [100 * (1 - city[k] / parish[k]) for k in ('value', 'income')]
        for gap in gaps:
            self.assertIn('{:.1f}%'.format(gap), html)
        widths = re.findall(r'analysis-price-bar" style="width:([\d.]+)%"', html)
        self.assertEqual([f'{gap * 5:.2f}' for gap in gaps], widths)
        for phrase in ('0% to 20%', 'October 2026', '2020–2024', '±$5,417',
                       'includes Gonzales', 'not monthly payments', 'href="/' + self.data + '"'):
            self.assertIn(phrase, html)

    def test_article_discovery_and_compare_link(self):
        html = (ROOT / self.page).read_text(encoding='utf-8')
        self.assertEqual(1, html.count('<h1>'))
        url = 'https://homepricemap.us/' + self.page
        self.assertIn(f'<link rel="canonical" href="{url}">', html)
        self.assertIn('href="/compare.html#places=city%3Ala-gonzales,county%3A22005"', html)
        self.assertIn(f'href="{self.page}"', (ROOT / 'index.html').read_text(encoding='utf-8'))
        with tempfile.TemporaryDirectory() as directory:
            with patch.object(state_pages_builder, 'ROOT', Path(directory)):
                state_pages_builder.build_sitemap([], {'counties': {}})
            sitemap = (Path(directory) / 'sitemap.xml').read_text(encoding='utf-8')
            self.assertEqual(1, sitemap.count(f'<loc>{url}</loc>'))


if __name__ == '__main__':
    unittest.main()
