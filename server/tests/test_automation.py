import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, call, patch

import httpx

from notifier.dispatcher import send_email
from routes.internal import run_scheduler


class Automation(unittest.IsolatedAsyncioTestCase):
    async def test_failure_recovery_and_stop(self):
        stop = asyncio.Event()
        attempts = 0

        async def tick(*, stop):
            nonlocal attempts
            attempts += 1
            if attempts == 1:
                raise TimeoutError()
            stop.set()
            return {"processed": 0}

        with (
            patch("routes.internal.scheduler_tick", tick),
            self.assertLogs("uvicorn.error", level="ERROR"),
        ):
            await asyncio.wait_for(run_scheduler(stop, 0.01), timeout=1)
        self.assertEqual(attempts, 2)

    async def test_retry_preserves_email_and_key(self):
        client = AsyncMock()
        client.post.side_effect = [
            httpx.ReadTimeout("timeout"),
            httpx.Response(429, headers={"Retry-After": "3"}),
            httpx.Response(200),
        ]
        with (
            patch(
                "notifier.dispatcher.get_settings",
                return_value=SimpleNamespace(
                    resend_api_key="test", resend_from_email="test@example.org"
                ),
            ),
            patch("notifier.dispatcher.asyncio.sleep") as sleep,
        ):
            result = await send_email(client, "me@example.org", "test", "123")
        self.assertEqual(result, "http_200")
        self.assertEqual(sleep.await_args_list, [call(1), call(3)])
        self.assertEqual(client.post.await_args_list, [client.post.await_args] * 3)
        self.assertEqual(
            client.post.await_args.kwargs["headers"]["Idempotency-Key"],
            "radar-alert/123",
        )

    async def test_retry_limits(self):
        for code, count in [(403, 1), (503, 3)]:
            client = AsyncMock()
            client.post.return_value = httpx.Response(code)
            with (
                patch("notifier.dispatcher.get_settings"),
                patch("notifier.dispatcher.asyncio.sleep"),
            ):
                result = await send_email(client, "me@example.org", "test", "123")
            self.assertEqual(result, f"http_{code}")
            self.assertEqual(client.post.await_count, count)

    async def test_resend_smoke_diagnostics(self):
        from notifier.smoke import explain_forbidden

        for error, hint in [
            (
                {
                    "message": "You can only send testing emails to your own email address (private@example.org)."
                },
                "signed up",
            ),
            ({"message": "The domain is not verified."}, "sender domain"),
            ({"name": "invalid_api_key"}, "RESEND_API_KEY"),
        ]:
            with self.assertRaisesRegex(SystemExit, hint) as caught:
                await explain_forbidden(httpx.Response(403, json=error))
            self.assertNotIn("private@example.org", str(caught.exception))
        await explain_forbidden(httpx.Response(403, text="unrecognized"))
        await explain_forbidden(httpx.Response(200))
