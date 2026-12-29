import unittest
from unittest.mock import patch

from notifier.dispatcher import dispatch_alert
from notifier.highlights import matched_stories, new_stories

URL = "https://news.ycombinator.com/newest"
DIFF = """--- previous
+++ current
@@ -1,3 +1,7 @@
 1.
+News, today
+(
+example.org
+)
+1 point
+2.
+Ask HN: Why?
+2 points
+3.
+Moved article
+(
-2.
-Moved article
-(
"""


class Highlights(unittest.IsolatedAsyncioTestCase):
    def test_titles(self):
        self.assertEqual(new_stories(URL, DIFF), ["News, today", "Ask HN: Why?"])
        self.assertEqual(
            matched_stories(URL, DIFF, "News, today, Moved article"), ["News, today"]
        )
        self.assertEqual(new_stories("https://example.org", DIFF), [])

    async def test_compact_email(self):
        with patch("notifier.dispatcher.send_email", return_value="http_200") as send:
            await dispatch_alert(
                {"email": "test@example.org"},
                URL,
                "30 new articles",
                "long original text",
                0.95,
                stories=[f"Title {i}" for i in range(15)],
            )
        body = send.await_args.args[2]
        self.assertIn("15 new articles", body)
        self.assertIn("5. Title 4", body)
        self.assertIn("10 more", body)
        self.assertNotIn("Title 5", body)
        self.assertNotIn("30 new", body)
