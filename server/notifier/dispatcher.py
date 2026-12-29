import asyncio
import hashlib
import hmac
import json
import logging
from uuid import uuid4

import httpx

from core.config import get_settings
from core.ssrf import public_request


async def send_email(client, destination, text, alert_id, subject="RADAR alert"):
    settings = get_settings()
    if not settings.resend_api_key or not settings.resend_from_email:
        return "unconfigured"

    headers = {
        "Authorization": f"Bearer {settings.resend_api_key}",
        "Idempotency-Key": f"radar-alert/{alert_id}",
    }
    message = {
        "from": settings.resend_from_email,
        "to": [destination],
        "subject": subject,
        "text": text,
    }
    for attempt in range(3):
        delay = 2**attempt
        try:
            async with asyncio.timeout(8):
                response = await client.post(
                    "https://api.resend.com/emails", headers=headers, json=message
                )
        except (httpx.TransportError, TimeoutError) as exc:
            result = type(exc).__name__
        else:
            code = response.status_code
            result = f"http_{code}"
            if code not in (408, 429) and code < 500:
                return result
            retry_after = response.headers.get("Retry-After")
            if retry_after:
                # Respect longer provider cooldowns without blocking the graph.
                if (
                    not retry_after.isdecimal()
                    or len(retry_after) > 2
                    or int(retry_after) > 5
                ):
                    return result
                delay = max(delay, int(retry_after))
        if attempt < 2:
            await asyncio.sleep(delay)
    return result


async def dispatch_alert(
    channels, url, summary, matched_excerpt, confidence, *, alert_id=None, stories=None
):
    payload = {
        "url": url,
        "summary": summary,
        "matched_excerpt": matched_excerpt,
        "confidence": confidence,
    }
    text = f"RADAR ({confidence:.0%})\n{url}\n{summary}\n{matched_excerpt or ''}"
    results = {}
    async with httpx.AsyncClient(
        trust_env=False, limits=httpx.Limits(max_keepalive_connections=0)
    ) as client:
        for channel, destination in channels.items():
            if not destination:
                continue
            try:
                if channel == "email":
                    body = f"{summary}\n\n{matched_excerpt or ''}".strip()
                    if stories:
                        heading = (
                            "1 new article"
                            if len(stories) == 1
                            else f"{len(stories)} new articles"
                        )
                        items = [
                            f"{index}. {title}"
                            for index, title in enumerate(stories[:5], 1)
                        ]
                        if len(stories) > 5:
                            items.append(
                                f"See {len(stories) - 5} more in RADAR under Alerts."
                            )
                        body = heading + "\n\n" + "\n\n".join(items)
                    elif len(body) > 750:
                        body = (
                            body[:750].rsplit(" ", 1)[0]
                            + "…\n\nSee the full alert in RADAR."
                        )
                    results[channel] = await send_email(
                        client,
                        destination,
                        f"{body}\n\nMonitored page\n{url}\n\nRADAR · {confidence:.0%} confidence",
                        alert_id or uuid4(),
                    )
                    continue
                async with asyncio.timeout(10):
                    if channel == "discord_webhook":
                        response = await public_request(
                            client,
                            "POST",
                            destination,
                            json={
                                "content": text[:2000],
                                "allowed_mentions": {"parse": []},
                            },
                        )
                    elif channel == "webhook":
                        body = json.dumps(payload).encode()
                        signature = hmac.new(
                            destination["secret"].encode(), body, hashlib.sha256
                        ).hexdigest()
                        response = await public_request(
                            client,
                            "POST",
                            destination["url"],
                            content=body,
                            headers={
                                "Content-Type": "application/json",
                                "X-ChangeRadar-Signature": signature,
                            },
                        )
                    else:
                        continue
                    results[channel] = f"http_{response.status_code}"
            except Exception as exc:  # noqa: BLE001 - isolate external failures at this boundary
                results[channel] = type(exc).__name__
    if "email" in results and not results["email"].startswith("http_2"):
        logging.getLogger(__name__).warning(
            "RADAR email failed for alert %s (%s)", alert_id, results["email"]
        )
    return results
