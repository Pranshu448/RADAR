import unittest

from change_test import SCENARIOS, careers_html
from fetcher.tiered_fetcher import extract_content, normalized_result


class Careers(unittest.TestCase):
    def test_controlled_snapshots(self):
        pages = [
            normalized_result(200, extract_content(careers_html(step)))
            for step in range(1, 6)
        ]
        self.assertEqual(len(SCENARIOS), len(pages))
        self.assertNotEqual(careers_html(1), careers_html(2))
        self.assertEqual(pages[0].content_hash, pages[1].content_hash)
        self.assertEqual(len({p.content_hash for p in pages}), 4)
        self.assertIn("Marketing Intern", pages[2].clean_markdown)
        self.assertNotIn("ENG-204", pages[2].clean_markdown)
        self.assertEqual(pages[3].clean_markdown.count("ENG-204"), 1)
        self.assertEqual(pages[4].clean_markdown.count("ENG-204"), 2)
