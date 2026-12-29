import json
import unittest
from collections import Counter
from pathlib import Path

from agent.rag import chunks
from evals.run_eval import evaluate, metrics


class Evaluation(unittest.IsolatedAsyncioTestCase):
    async def test_cases(self):
        cases = json.loads(Path("evals/dataset/cases.json").read_text())
        self.assertEqual(
            Counter(c["bucket"] for c in cases), {"match": 15, "noise": 15, "other": 10}
        )
        rows = [await evaluate(case) for case in cases]
        self.assertEqual(len({r["id"] for r in rows}), 40)
        self.assertTrue(all(r["radar_tokens"] == 0 for r in rows if r["skip"]))
        self.assertGreater(sum(r["skip"] for r in rows), 0)
        self.assertEqual(metrics(rows, "baseline")[-1], 0)
        self.assertIn("SUPPRESS_DUPLICATE", {r["radar"] for r in rows})

    def test_chunks(self):
        text = "abc " * 1600
        parts = list(chunks(text))
        self.assertEqual(parts[0] + "".join(p[160:] for p in parts[1:]), text)
        self.assertLessEqual(max(map(len, parts)), 1800)
