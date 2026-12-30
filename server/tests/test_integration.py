import hmac
import os
import time
import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import patch

import httpx
import psycopg
from fastapi.testclient import TestClient

from agent.state import ClassifierOutput, VerifierOutput
from fetcher.tiered_fetcher import FetchResult


@unittest.skipUnless(
    os.getenv("RADAR_TEST_DB"),
    "Requires isolated migrated test DB with auth.users stub",
)
class Pipeline(unittest.TestCase):
    def test_runs(self):
        self.assertEqual(os.environ["DATABASE_URL"], os.environ["RADAR_TEST_DB"])
        from core.auth import get_current_user_id
        from main import app

        user = str(uuid.uuid4())
        db = psycopg.connect(os.environ["RADAR_TEST_DB"], autocommit=True)
        db.execute("insert into auth.users(id) values (%s)", (user,))
        self.addCleanup(db.close)
        self.addCleanup(db.execute, "delete from auth.users where id=%s", (user,))
        self.addCleanup(app.dependency_overrides.clear)
        with (
            patch(
                "main.get_settings",
                return_value=SimpleNamespace(scheduler_enabled=False),
            ),
            patch("notifier.dispatcher.get_settings") as mail,
            patch("httpx.AsyncClient.post", return_value=httpx.Response(200)) as post,
            TestClient(app) as client,
            patch("routes.monitors.resolve_public"),
            patch("agent.rag.embed_batch", return_value=[[0.1] * 768]),
            patch("agent.graph.fetch_page") as fetch,
            patch("agent.graph.embed_text", return_value=[0.1] * 768),
            patch("agent.graph.invoke_structured_with_fallback") as model,
        ):
            mail.return_value.resend_api_key = "re_test"
            mail.return_value.resend_from_email = "radar@example.org"
            path = "/v1/monitors"
            self.assertEqual(client.get(path).status_code, 401)
            app.dependency_overrides[get_current_user_id] = lambda: user
            res = client.post(
                path,
                json={
                    "name": "Price",
                    "provider": "gemini",
                    "model_name": "gemini-test",
                    "api_key": "test-api-key-1",
                    "fallback_provider": "groq",
                    "fallback_model_name": "backup",
                    "fallback_api_key": "test-backup-2",
                    "notify_channels": {"email": "test@example.org"},
                    "url": "https://example.org",
                    "watch_condition": "Price change",
                },
            )
            self.assertEqual(res.status_code, 201, res.text)
            item = path + "/" + res.json()["id"]
            for response in (res, client.get(path), client.get(item)):
                self.assertNotIn("test-api-key-1", response.text)
                self.assertNotIn("secret_id", response.text)
            self.assertEqual(
                client.post(path, json={"api_key": "test-api-key-1"}).status_code, 422
            )
            self.assertNotIn(
                "test-api-key-1",
                client.post(path, json={"api_key": "test-api-key-1"}).text,
            )
            self.assertEqual(
                client.patch(item, json={"provider": "groq"}).status_code, 422
            )
            self.assertEqual(
                client.patch(item, json={"model_name": "../secret"}).status_code, 422
            )
            self.assertEqual(
                client.patch(item, json={"api_key": "replacement-key"}).status_code, 200
            )

            def saved_key():
                return db.execute(
                    "SELECT secret_id, decrypted_secret FROM radar_private.monitor_keys k JOIN vault.decrypted_secrets v ON v.id=k.secret_id WHERE monitor_id=%s",
                    (res.json()["id"],),
                ).fetchone()

            secret_id, secret = saved_key()
            self.assertEqual(secret, "replacement-key")
            question = {"question": "What is the monthly price?"}
            self.assertEqual(client.post(item + "/ask", json=question).status_code, 409)
            fetch.return_value = FetchResult(200, "$10", "old")
            self.assertEqual(
                client.post(
                    "/internal/tick", headers={"X-ChangeRadar-Signature": "bad"}
                ).status_code,
                403,
            )
            body = str(time.time_ns() // 1000000).encode()
            signature = hmac.digest(
                os.environ["INTERNAL_CRON_SECRET"].encode(), body, "sha256"
            ).hex()
            tick = client.post(
                "/internal/tick",
                content=body,
                headers={"X-ChangeRadar-Signature": signature},
            ).json()
            self.assertEqual(
                client.post(
                    "/internal/tick",
                    content=body,
                    headers={"X-ChangeRadar-Signature": signature},
                ).status_code,
                409,
            )
            self.assertEqual(tick["results"][0]["decision"], "NO_CHANGE", tick)
            self.assertIn("NO_CHANGE", client.get(item + "/runs/stream").text)
            model.assert_not_called()
            post.assert_not_called()
            rescheduled = client.patch(item, json={"interval_mins": 15}).json()
            self.assertTrue(
                db.execute(
                    "SELECT next_run_at BETWEEN now() + interval '14 minutes' AND now() + interval '16 minutes' FROM monitors WHERE id=%s",
                    (rescheduled["id"],),
                ).fetchone()[0]
            )
            from agent.rag import Answer

            with (
                patch(
                    "agent.rag.embed_text",
                    side_effect=AssertionError(
                        "Single passage needs no query embedding"
                    ),
                ),
                patch("agent.rag.invoke_structured_with_fallback") as answer,
            ):
                answer.return_value = Answer(answer="$10", citations=[0]), 10
                response = client.post(item + "/ask", json=question)
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["sources"][0]["excerpt"], "$10")
                answer.return_value = Answer(answer="fabricated", citations=[]), 10
                self.assertNotIn(
                    "fabricated", client.post(item + "/ask", json=question).text
                )
                answer.return_value = Answer(answer="invalid", citations=[99]), 10
                self.assertEqual(
                    client.post(item + "/ask", json=question).status_code, 502
                )

            fetch.return_value = FetchResult(200, "$12", "new")
            model.side_effect = [
                (ClassifierOutput(classification="content_change", reason="price"), 5),
                (
                    VerifierOutput(
                        decision="TRIGGER",
                        summary="Price rose",
                        confidence=0.95,
                        reason="price",
                        matched_excerpt="$12",
                    ),
                    10,
                ),
            ]
            run = client.post(item + "/run").json()["run_id"]
            data = client.get(item + "/runs/" + run + "/stream").text
            self.assertIn("TRIGGER", data, data)
            self.assertEqual(data.count("step_end"), 5)
            self.assertEqual(
                client.get(item + "/runs?limit=1").json()["items"][0]["tokens_used"], 15
            )
            self.assertEqual(len(client.get(item + "/alerts").json()["items"]), 1)
            alert = client.get(item + "/alerts").json()["items"][0]
            self.assertEqual(alert["delivery_results"], {"email": "http_200"})
            self.assertEqual(
                post.await_args.kwargs["headers"]["Idempotency-Key"],
                "radar-alert/" + alert["id"],
            )
            self.assertEqual(post.await_args.kwargs["json"]["to"], ["test@example.org"])
            self.assertEqual(client.get(path).json()[0]["checks"], 3)
            for decision in [
                "SUPPRESS_DUPLICATE",
                "SUPPRESS_IRRELEVANT",
                "SUPPRESS_NOISE",
            ]:
                fetch.return_value = FetchResult(200, decision, decision)
                noise = decision == "SUPPRESS_NOISE"
                answers = [
                    (
                        ClassifierOutput(
                            classification="cosmetic_noise"
                            if noise
                            else "content_change",
                            reason="check",
                        ),
                        3,
                    )
                ]
                if not noise:
                    answers.append(
                        (
                            VerifierOutput(
                                decision=decision,
                                summary="ignore",
                                confidence=0.9,
                                reason="skip",
                            ),
                            6,
                        )
                    )
                model.side_effect = answers
                result = client.get(item + "/runs/stream").text
                self.assertIn('"decision": "' + decision + '"', result)
                if not noise:
                    self.assertIn('"past_alerts_checked": 1', result)
            post.assert_awaited_once()
            fetch.side_effect = TimeoutError()
            failure = client.get(item + "/runs/stream").text
            self.assertIn("FETCH_FAILED", failure)
            self.assertNotIn("diff_gate_node", failure)
            self.assertEqual(len(client.get(item + "/alerts").json()["items"]), 1)
            app.dependency_overrides[get_current_user_id] = lambda: str(uuid.uuid4())
            self.assertEqual(client.get(item).status_code, 404)
            self.assertEqual(
                client.patch(item, json={"api_key": "fake-foreign-key"}).status_code,
                404,
            )
            self.assertEqual(client.delete(item).status_code, 404)
            self.assertEqual(client.post(item + "/ask", json=question).status_code, 404)
            app.dependency_overrides[get_current_user_id] = lambda: user
            self.assertEqual(
                client.patch(item, json={"status": "paused"}).json()["status"], "paused"
            )
            self.assertEqual(saved_key()[1], "replacement-key")
            self.assertEqual(
                client.patch(
                    item,
                    json={
                        "provider": "groq",
                        "api_key": "gsk_example-key",
                        "model_name": "openai/gpt-oss-20b",
                    },
                ).status_code,
                200,
            )
            self.assertEqual(client.get(item).json()["provider"], "groq")
            self.assertEqual(client.delete(item).status_code, 204)
            self.assertIsNone(
                db.execute(
                    "select 1 from vault.secrets where id=%s", (secret_id,)
                ).fetchone()
            )

    def test_monitor_credentials_and_failed_run(self):
        from core.auth import get_current_user_id
        from main import app

        self.assertEqual(os.environ["DATABASE_URL"], os.environ["RADAR_TEST_DB"])
        user = str(uuid.uuid4())
        db = psycopg.connect(os.environ["RADAR_TEST_DB"], autocommit=True)
        self.addCleanup(db.close)
        db.execute("INSERT INTO auth.users(id) VALUES (%s)", (user,))
        self.addCleanup(db.execute, "DELETE FROM auth.users WHERE id=%s", (user,))
        self.addCleanup(app.dependency_overrides.clear)
        app.dependency_overrides[get_current_user_id] = lambda: user
        with (
            patch(
                "main.get_settings",
                return_value=SimpleNamespace(scheduler_enabled=False),
            ),
            patch("routes.monitors.resolve_public"),
            patch("agent.graph.fetch_page") as fetch,
            patch(
                "httpx.AsyncClient.post",
                return_value=httpx.Response(
                    401, request=httpx.Request("POST", "https://example.org")
                ),
            ) as send,
            TestClient(app) as client,
        ):
            path = "/v1/monitors"
            body = {
                "name": "Jobs",
                "url": "https://example.org",
                "watch_condition": "New job",
                "provider": "groq",
                "model_name": "first",
                "api_key": "secret-primary",
            }
            self.assertEqual(client.post(path, json=body).status_code, 422)
            body.update(
                fallback_provider="groq",
                fallback_model_name="second",
                fallback_api_key="secret-secondary",
            )
            response = client.post(path, json=body)
            self.assertEqual(response.status_code, 201, response.text)
            self.assertNotIn("secret-secondary", response.text)
            item = path + "/" + response.json()["id"]
            self.assertEqual(
                client.patch(
                    item, json={"fallback_api_key": "rotated-backup"}
                ).status_code,
                200,
            )
            fetch.return_value = FetchResult(200, "A", "1")
            self.assertIn("NO_CHANGE", client.get(item + "/runs/stream").text)
            send.assert_not_called()
            fetch.return_value = FetchResult(200, "B", "2")
            events = client.get(item + "/runs/stream").text
            self.assertIn("Both AI requests failed", events)
            self.assertNotIn("rotated-backup", events)
            self.assertEqual(
                [
                    (c.kwargs["json"]["model"], c.kwargs["headers"]["Authorization"])
                    for c in send.await_args_list
                ],
                [
                    ("first", "Bearer secret-primary"),
                    ("second", "Bearer rotated-backup"),
                ],
            )
            failed = client.get(item + "/runs").json()["items"][0]
            self.assertEqual(failed["status"], "failed")
            self.assertIn("API keys", failed["decision_reason"])
            self.assertEqual(client.get(item + "/alerts").json()["items"], [])
            self.assertEqual(client.get(item).json()["last_hash"], "1")
            self.assertEqual(
                client.post(item + "/ask", json={"question": "Which job?"}).status_code,
                502,
            )
            self.assertEqual(client.delete(item).status_code, 204)
            self.assertEqual(
                db.execute(
                    "SELECT count(*) FROM vault.decrypted_secrets WHERE decrypted_secret IN ('secret-primary','rotated-backup','secret-secondary')"
                ).fetchone()[0],
                0,
            )

    def test_startup_scheduler_only_runs_due_active_monitors(self):
        self.assertEqual(os.environ["DATABASE_URL"], os.environ["RADAR_TEST_DB"])
        from main import app

        user = str(uuid.uuid4())
        db = psycopg.connect(os.environ["RADAR_TEST_DB"], autocommit=True)
        self.addCleanup(db.close)
        db.execute("INSERT INTO auth.users(id) VALUES (%s)", (user,))
        self.addCleanup(db.execute, "DELETE FROM auth.users WHERE id=%s", (user,))
        db.execute(
            """INSERT INTO monitors(user_id,name,url,watch_condition,status,next_run_at)
            SELECT %s,name,'https://example.org','price',status,due FROM (VALUES
            ('due','active',now()),('paused','paused',now()),
            ('future','active',now()+interval '1 hour')) AS cases(name,status,due)""",
            (user,),
        )
        db.execute(
            """INSERT INTO radar_private.monitor_keys
        SELECT id,'gemini','gemini-test',vault.create_secret('test-key-only'),'groq','test-fallback',vault.create_secret('test-key-backup') FROM monitors WHERE user_id=%s""",
            (user,),
        )
        with (
            patch(
                "main.get_settings",
                return_value=SimpleNamespace(
                    scheduler_enabled=True, scheduler_interval_seconds=60
                ),
            ),
            patch(
                "agent.graph.fetch_page",
                return_value=FetchResult(200, "price $10", "baseline"),
            ) as fetch,
            patch("agent.graph.invoke_structured_with_fallback") as model,
            patch("agent.graph.dispatch_alert") as send,
            TestClient(app),
        ):
            deadline = time.monotonic() + 5
            while time.monotonic() < deadline:
                rows = db.execute(
                    """SELECT m.name,r.trigger_type,r.status,r.tokens_used
                    FROM check_runs r JOIN monitors m ON m.id=r.monitor_id
                    WHERE m.user_id=%s""",
                    (user,),
                ).fetchall()
                if rows and rows[0][2] == "completed":
                    break
                time.sleep(0.05)
        self.assertEqual(rows, [("due", "cron", "completed", 0)])
        fetch.assert_awaited_once()
        model.assert_not_called()
        send.assert_not_called()
