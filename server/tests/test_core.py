import asyncio
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import httpx
from pydantic import SecretStr

from agent.llm import ModelFailure, invoke_structured_with_fallback
from agent.state import ClassifierOutput
from core.monitor_ai import Credentials, MonitorAI, current_ai
from core.ssrf import SSRFError, resolve_public
from fetcher.tiered_fetcher import _safe_get, extract_content, normalize_markdown


class Core(unittest.IsolatedAsyncioTestCase):
    def credentials(self):
        current_ai.set(
            Credentials(
                MonitorAI("gemini", "first", SecretStr("primary")),
                MonitorAI("groq", "second", SecretStr("backup")),
            )
        )

    async def test_private_ranges(self):
        for url in [
            "ftp://example.com",
            "http://127.0.0.1",
            "http://100.64.0.2",
            "http://169.254.169.254",
            "https://[::ffff:192.168.1.42]",
            "http://[::1]",
            "http://[fc00::1]",
            "http://10.2.3.4",
            "http://172.16.0.5",
        ]:
            with self.subTest(url=url), self.assertRaises(SSRFError):
                await resolve_public(url)

    async def test_redirect(self):
        def handler(request):
            self.assertEqual(request.url.host, "8.8.8.8")
            self.assertEqual(request.headers["host"], "example.org")
            return httpx.Response(302, headers={"location": "http://127.0.0.1"})

        with patch.object(
            asyncio.get_running_loop(),
            "getaddrinfo",
            side_effect=[[(("8.8.8.8", 443),)], [(("127.0.0.1", 80),)]],
        ):
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(handler)
            ) as client:
                with self.assertRaises(SSRFError):
                    await _safe_get(client, "https://example.org")

    def test_normalization(self):
        page = "<nav>Home</nav><main>Price $20</main><footer>Contact</footer>"
        self.assertEqual(extract_content(page).strip(), "Price $20")
        self.assertEqual(
            normalize_markdown("2 hours ago"), normalize_markdown("3 days ago")
        )

    async def test_quota(self):
        req = httpx.Request("POST", "https://example.org")
        message = {
            "tool_calls": [
                {
                    "function": {
                        "arguments": '{"classification":"content_change","reason":"new"}'
                    }
                }
            ]
        }
        responses = [
            httpx.Response(429, request=req),
            httpx.Response(
                200,
                request=req,
                json={"choices": [{"message": message}], "usage": {"total_tokens": 31}},
            ),
        ]
        self.credentials()
        with patch.object(httpx.AsyncClient, "post", side_effect=responses) as post:
            result, tokens = await invoke_structured_with_fallback(
                "classifier", ClassifierOutput, "classify", "new"
            )
            self.assertEqual(tokens, 31)
            self.assertEqual(
                post.await_args_list[0].kwargs["headers"]["x-goog-api-key"], "primary"
            )
            self.assertIn("/first:", post.await_args_list[0].args[0])
            self.assertEqual(post.await_args.kwargs["json"]["model"], "second")
            self.assertEqual(
                post.await_args.kwargs["headers"]["Authorization"], "Bearer backup"
            )
            self.assertEqual(result.classification, "content_change")

    async def test_webhook_signature_and_channel_failure(self):
        import hmac

        from notifier.dispatcher import dispatch_alert

        secret = "test-secret-only"
        channels = {
            "discord_webhook": "https://example.org/discord",
            "webhook": {"url": "https://example.org/hook", "secret": secret},
        }
        with (
            patch("notifier.dispatcher.get_settings"),
            patch(
                "notifier.dispatcher.public_request",
                side_effect=[TimeoutError(), httpx.Response(204)],
            ) as send,
        ):
            result = await dispatch_alert(
                channels, "https://example.org", "price changed", "$12", 0.98
            )
            self.assertEqual(
                result, {"discord_webhook": "TimeoutError", "webhook": "http_204"}
            )
            kwargs = send.await_args.kwargs
            self.assertEqual(
                kwargs["headers"]["X-ChangeRadar-Signature"],
                hmac.digest(secret.encode(), kwargs["content"], "sha256").hex(),
            )

    async def test_jwt_verification(self):
        import time
        import uuid

        import jwt
        from cryptography.hazmat.primitives.asymmetric import ec
        from fastapi import HTTPException

        from core.auth import get_current_user_id

        private = ec.generate_private_key(ec.SECP256R1())
        claims = {
            "sub": str(uuid.uuid4()),
            "aud": "authenticated",
            "iss": "https://test.invalid/auth/v1",
            "exp": int(time.time()) + 60,
        }
        with (
            patch("core.auth._get_jwks_client") as keys,
            patch(
                "core.auth.get_settings",
                return_value=SimpleNamespace(supabase_url="https://test.invalid"),
            ),
        ):
            keys.return_value.get_signing_key_from_jwt.return_value.key = (
                private.public_key()
            )
            self.assertEqual(
                get_current_user_id(
                    "Bearer " + jwt.encode(claims, private, algorithm="ES256")
                ),
                claims["sub"],
            )
            for change in [
                {"aud": "anon"},
                {"exp": 0},
                {"iss": "https://other.invalid"},
                {"sub": "invalid"},
            ]:
                with self.assertRaises(HTTPException):
                    get_current_user_id(
                        "Bearer "
                        + jwt.encode(claims | change, private, algorithm="ES256")
                    )

    async def test_unreachable_signing_keys(self):
        import jwt
        from fastapi import HTTPException

        from core.auth import get_current_user_id

        with patch("core.auth._get_jwks_client") as keys:
            keys.return_value.get_signing_key_from_jwt.side_effect = (
                jwt.PyJWKClientConnectionError("TLS failure")
            )
            with self.assertRaises(HTTPException) as failure:
                get_current_user_id("Bearer sample")
            self.assertEqual(failure.exception.status_code, 503)

    async def test_generation_outage_fallback(self):
        from agent.rag import Answer

        req = httpx.Request("POST", "https://example.org")
        msg = {
            "tool_calls": [
                {
                    "function": {
                        "arguments": '{"answer":"For documentation","citations":[0]}'
                    }
                }
            ]
        }
        backup = httpx.Response(
            200,
            request=req,
            json={"choices": [{"message": msg}], "usage": {"total_tokens": 37}},
        )
        for outage in [
            httpx.Response(503, request=req),
            httpx.ReadTimeout("timeout"),
            httpx.Response(401, request=req),
        ]:
            self.credentials()
            with patch.object(
                httpx.AsyncClient, "post", side_effect=[outage, backup]
            ) as post:
                answer, tokens = await invoke_structured_with_fallback(
                    "qa", Answer, "answer", "test"
                )
                self.assertEqual((answer.citations, tokens), ([0], 37))
                self.assertIn("api.groq.com", post.await_args.args[0])
        self.credentials()
        with patch.object(
            httpx.AsyncClient, "post", return_value=httpx.Response(401, request=req)
        ) as post:
            with self.assertRaisesRegex(ModelFailure, "API keys"):
                await invoke_structured_with_fallback("qa", Answer, "answer", "test")
            self.assertEqual(post.await_count, 2)

    async def test_gzip_limits(self):
        import gzip

        from core.ssrf import ResponseError, public_request

        for raw in (b"careers", b"x" * 2000001):

            def handler(request, raw=raw):
                return httpx.Response(
                    200,
                    headers={"Content-Encoding": "gzip"},
                    stream=httpx.ByteStream(gzip.compress(raw)),
                )

            url = "https://example.org"
            with patch(
                "core.ssrf.resolve_public", return_value=(httpx.URL(url), "8.8.8.8")
            ):
                async with httpx.AsyncClient(
                    transport=httpx.MockTransport(handler)
                ) as client:
                    if raw == b"careers":
                        self.assertEqual(
                            (await public_request(client, "GET", url)).content, raw
                        )
                    else:
                        with self.assertRaises(ResponseError):
                            await public_request(client, "GET", url)

    def test_rendered_job_titles(self):
        from core.ssrf import ResponseError
        from fetcher.tiered_fetcher import amazon_listings

        result = amazon_listings(
            {
                "data": {
                    "html": '<li><a href="/en-us/jobs/job/123">SDE Intern</a><button>Save job</button> Noida</li>'
                }
            }
        )
        self.assertIn("SDE Intern", result)
        self.assertIn("Noida", result)
        self.assertIn("/job/123", result)
        self.assertNotIn("Save job", result)
        with self.assertRaises(ResponseError):
            amazon_listings({"data": {"html": "<div>Loading</div>"}})
