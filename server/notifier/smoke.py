"""Send one explicitly requested test email with the configured RADAR sender."""

import asyncio
from email.utils import parseaddr
from uuid import uuid4

import httpx

from core.config import get_settings
from notifier.dispatcher import send_email
from routes.monitors import Channels


async def explain_forbidden(response):
    if response.status_code != 403:
        return
    await response.aread()
    try:
        error = response.json()
    except ValueError:
        return
    if not isinstance(error, dict):
        return
    # Never echo raw provider messages, which can include account details.
    message = str(error.get("message", "")).lower()
    if "own email address" in message:
        raise SystemExit(
            "Resend 403. Use the email address you signed up with at Resend, or verify your own sending domain."
        )
    if "not verified" in message:
        raise SystemExit(
            "Resend 403. Verify your sender domain at https://resend.com/domains and update RESEND_FROM_EMAIL."
        )
    if error.get("name") in (
        "invalid_api_key",
        "restricted_api_key",
        "suspended_api_key",
    ):
        raise SystemExit(
            f"Resend 403 ({error['name']}). Check RESEND_API_KEY and its sending permissions."
        )


async def main():
    sender = parseaddr(get_settings().resend_from_email)[1]
    if sender.lower().endswith("@resend.dev"):
        print(
            "Resend test sender detected. Use your Resend account email as the test inbox."
        )
    address = input("Your test inbox address: ").strip()
    if not address:
        return
    try:
        Channels(email=address)
    except ValueError:
        raise SystemExit("Enter a valid email address.") from None
    if input(f"Send one RADAR test to {address}? [y/N] ").lower().strip() != "y":
        return
    async with httpx.AsyncClient(
        trust_env=False, event_hooks={"response": [explain_forbidden]}
    ) as client:
        result = await send_email(
            client,
            address,
            "This is a RADAR delivery test. No monitor ran and no AI tokens were used.",
            uuid4(),
            subject="RADAR email test",
        )
    if result.startswith("http_2"):
        print(
            "Resend accepted the email. Check your inbox, spam folder and Resend logs."
        )
        return
    hint = {
        "unconfigured": "Set RESEND_API_KEY and RESEND_FROM_EMAIL in server/.env.",
        "http_401": "Check the Resend API key.",
        "http_403": "Check sender verification, recipient restrictions and API key permissions.",
        "http_429": "Check Resend rate limits and quota.",
    }.get(result, "Check the Resend logs and sender configuration.")
    raise SystemExit(f"Email test failed ({result}). {hint}")


if __name__ == "__main__":
    asyncio.run(main())
