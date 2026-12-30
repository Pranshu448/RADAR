"""Bind a monitor's Vault credential to one async task, outside LangGraph state."""

from contextlib import asynccontextmanager
from contextvars import ContextVar
from dataclasses import dataclass

from fastapi import HTTPException
from pydantic import SecretStr

from core.db import get_pool


@dataclass(frozen=True)
class MonitorAI:
    provider: str
    model_name: str
    key: SecretStr


@dataclass
class Credentials:
    primary: MonitorAI
    fallback: MonitorAI
    using_fallback: bool = False

    @property
    def active(self):
        return self.fallback if self.using_fallback else self.primary


current_ai: ContextVar[Credentials] = ContextVar("current_ai")


@asynccontextmanager
async def monitor_ai(monitor_id, user_id):
    async with get_pool().connection() as conn:
        row = await (
            await conn.execute(
                """
            SELECT k.*,v.decrypted_secret,f.decrypted_secret AS fallback_key
            FROM radar_private.monitor_keys k
            JOIN public.monitors m ON m.id=k.monitor_id
            JOIN vault.decrypted_secrets v ON v.id=k.secret_id
            JOIN vault.decrypted_secrets f ON f.id=k.fallback_secret_id
            WHERE m.id=%s AND m.user_id=%s
        """,
                (monitor_id, user_id),
            )
        ).fetchone()
    if not row or not row["decrypted_secret"]:
        raise HTTPException(409, "Edit this monitor to add your model and API key.")
    token = current_ai.set(
        Credentials(
            MonitorAI(
                row["provider"], row["model_name"], SecretStr(row["decrypted_secret"])
            ),
            MonitorAI(
                row["fallback_provider"],
                row["fallback_model_name"],
                SecretStr(row["fallback_key"]),
            ),
        )
    )
    try:
        yield
    finally:
        current_ai.reset(token)


async def save_ai(conn, monitor_id, payload):
    """Create or rotate both Vault entries atomically with the monitor."""
    old = (
        await (
            await conn.execute(
                "SELECT * FROM radar_private.monitor_keys WHERE monitor_id=%s",
                (monitor_id,),
            )
        ).fetchone()
        or {}
    )
    metadata = {}
    ids = []
    for prefix in ("", "fallback_"):
        provider = getattr(payload, prefix + "provider") or old.get(prefix + "provider")
        model = getattr(payload, prefix + "model_name") or old.get(
            prefix + "model_name"
        )
        key = getattr(payload, prefix + "api_key")
        if not provider or not model or (not old and not key):
            raise HTTPException(422, "Enter both API keys and model IDs.")
        if (
            old
            and provider != old[prefix + "provider"]
            and not (key and getattr(payload, prefix + "model_name"))
        ):
            raise HTTPException(
                422, "Changing providers requires a new API key and model."
            )
        if provider == "gemini" and "/" in model:
            raise HTTPException(422, "Enter the Gemini ID without the models/ prefix.")
        secret_id = old.get(prefix + "secret_id")
        if key:
            raw = key.get_secret_value()
            if (provider == "gemini" and raw.startswith("gsk_")) or (
                provider == "groq" and raw.startswith("AIza")
            ):
                raise HTTPException(422, "Check that each key matches its provider.")
            if raw in (payload.model_name, payload.fallback_model_name):
                raise HTTPException(422, "Enter the model ID separately from the key.")
            if secret_id:
                await conn.execute(
                    "SELECT vault.update_secret(%s::uuid,%s::text)", (secret_id, raw)
                )
            else:
                secret_id = (
                    await (
                        await conn.execute(
                            "SELECT vault.create_secret(%s::text) AS id", (raw,)
                        )
                    ).fetchone()
                )["id"]
        ids.append(secret_id)
        metadata[prefix + "provider"] = provider
        metadata[prefix + "model_name"] = model

    await conn.execute(
        """INSERT INTO radar_private.monitor_keys
        (monitor_id,provider,model_name,fallback_provider,fallback_model_name,secret_id,fallback_secret_id)
        VALUES (%s,%s,%s,%s,%s,%s,%s)
        ON CONFLICT(monitor_id) DO UPDATE SET provider=excluded.provider,model_name=excluded.model_name,
        fallback_provider=excluded.fallback_provider,fallback_model_name=excluded.fallback_model_name""",
        (monitor_id, *metadata.values(), *ids),
    )
    return metadata
