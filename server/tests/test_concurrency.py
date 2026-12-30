import asyncio
import os
import unittest
import uuid
from unittest.mock import patch

from agent.runner import claim, execute
from core.db import close_db_pool, get_pool, init_db_pool
from fetcher.tiered_fetcher import FetchResult


@unittest.skipUnless(os.getenv("RADAR_TEST_DB"), "Requires a disposable database")
class Concurrency(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.assertEqual(os.environ["DATABASE_URL"], os.environ["RADAR_TEST_DB"])
        self.user = uuid.uuid4()
        await init_db_pool()
        self.addAsyncCleanup(close_db_pool)
        await self.query("INSERT INTO auth.users(id) VALUES (%s)", (self.user,))
        self.addAsyncCleanup(
            self.query, "DELETE FROM auth.users WHERE id=%s", (self.user,)
        )

    async def query(self, sql, args=()):
        async with get_pool().connection() as conn:
            result = await conn.execute(sql, args)
            if result.description:
                return await result.fetchall()

    async def create(self, count=1):
        rows = await self.query(
            """INSERT INTO monitors(user_id,name,url,watch_condition)
            SELECT %s,'Job','https://example.org','role' FROM generate_series(1,%s) RETURNING id""",
            (self.user, count),
        )

        for row in rows:
            await self.query(
                "INSERT INTO radar_private.monitor_keys VALUES (%s,'gemini','gemini-test',vault.create_secret('test-key-only'),'groq','test-fallback',vault.create_secret('test-key-backup'))",
                (row["id"],),
            )
        return rows

    async def test_manual_cron_race_and_stale_owner(self):
        mid = (await self.create())[0]["id"]
        results = await asyncio.gather(
            *(claim(mid, self.user) if i % 2 else claim() for i in range(20))
        )
        winners = [r for r in results if r]
        self.assertEqual(len(winners), 1)
        await self.query(
            "UPDATE monitors SET locked_until=now()-interval '1 minute' WHERE id=%s",
            (mid,),
        )
        replacement = await claim(mid, self.user)
        self.assertIsNotNone(replacement)
        from agent.graph import build_graph

        with (
            patch("agent.runner.get_graph", return_value=build_graph()),
            patch(
                "agent.graph.fetch_page", return_value=FetchResult(200, "old", "hash")
            ),
        ):
            await execute(*winners[0])
        row = (
            await self.query(
                "SELECT active_run,last_hash FROM monitors WHERE id=%s", (mid,)
            )
        )[0]
        self.assertEqual(str(row["active_run"]), replacement[1])
        self.assertIsNone(row["last_hash"])
        self.assertEqual(
            (
                await self.query(
                    "SELECT status FROM check_runs WHERE id=%s", (winners[0][1],)
                )
            )[0]["status"],
            "failed",
        )

    async def test_concurrent_ticks(self):
        from agent.graph import init_graph
        from routes.internal import scheduler_tick

        await init_graph()

        await self.create(12)
        active = peak = 0

        async def fetch(*args):
            nonlocal active, peak
            active += 1
            peak = max(peak, active)
            await asyncio.sleep(0.05)
            active -= 1
            return FetchResult(200, "text", "hash")

        from agent.graph import build_graph

        with (
            patch("agent.runner.get_graph", return_value=build_graph()),
            patch("agent.graph.fetch_page", fetch),
            patch("agent.runner.index_snapshot"),
        ):
            ticks = await asyncio.gather(scheduler_tick(), scheduler_tick())
        self.assertEqual(sum(t["processed"] for t in ticks), 12)
        self.assertLessEqual(peak, 5)
        self.assertGreater(peak, 1)
        rows = await self.query(
            "SELECT DISTINCT monitor_id FROM check_runs WHERE user_id=%s AND status='completed'",
            (self.user,),
        )
        self.assertEqual(len(rows), 12)

    async def test_rate_limit(self):
        from routes.monitors import limit_requests

        results = await asyncio.gather(
            *(limit_requests(self.user, "ask") for _ in range(22)),
            return_exceptions=True,
        )
        self.assertEqual(
            sum(getattr(r, "status_code", None) == 429 for r in results), 7
        )

    async def test_index_claim_and_retrieval(self):
        from agent.rag import Answer, ask, index_snapshot

        mid = (await self.create())[0]["id"]
        snapshot = (
            await self.query(
                """INSERT INTO snapshots(monitor_id,content_hash,clean_markdown)
            VALUES (%s,'hash',%s) RETURNING id""",
                (mid, "Earlier details. " * 115 + "New price $32"),
            )
        )[0]["id"]
        vector = [1.0] + [0.0] * 767

        async def batch(parts, model):
            await asyncio.sleep(0.04)
            return [
                vector if "$32" in part else [0.0, 1.0] + [0.0] * 766 for part in parts
            ]

        with patch("agent.rag.embed_batch", side_effect=batch) as embed:
            await asyncio.gather(*(index_snapshot(snapshot) for _ in range(8)))
            self.assertEqual(embed.await_count, 1)
        with (
            patch("agent.rag.embed_text", return_value=vector),
            patch(
                "agent.rag.invoke_structured_with_fallback",
                return_value=(Answer(answer="$32", citations=[1]), 12),
            ) as generate,
        ):
            from core.monitor_ai import monitor_ai

            async with monitor_ai(mid, self.user):
                result = await ask(mid, self.user, "Price?")
            self.assertIn("$32", result["sources"][0]["excerpt"])
            prompt = generate.await_args.args[-1]
            self.assertLess(prompt.index('"1":'), prompt.index('"0":'))
        await self.query("DELETE FROM monitors WHERE id=%s", (mid,))
        self.assertEqual(
            await self.query(
                "SELECT 1 FROM radar_private.page_chunks WHERE snapshot_id=%s",
                (snapshot,),
            ),
            [],
        )
