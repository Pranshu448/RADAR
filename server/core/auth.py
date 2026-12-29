import hashlib
import hmac
import ssl
import time
from uuid import UUID

import certifi
import jwt
from fastapi import Header, HTTPException, Request, status
from jwt import PyJWKClient

from core.config import get_settings
from core.db import get_pool

_jwks_client: PyJWKClient | None = None


def _get_jwks_client() -> PyJWKClient:
    global _jwks_client
    if _jwks_client is None:
        context = ssl.create_default_context()
        context.load_verify_locations(cafile=certifi.where())
        _jwks_client = PyJWKClient(
            get_settings().supabase_jwks_url, timeout=5, ssl_context=context
        )
    return _jwks_client


def get_current_user_id(authorization: str = Header("")) -> str:
    if not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing Bearer token"
        )
    token = authorization.split(" ", 1)[1].strip()
    try:
        signing_key = _get_jwks_client().get_signing_key_from_jwt(token)
        payload = jwt.decode(
            token,
            signing_key.key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
            issuer=get_settings().supabase_url.rstrip("/") + "/auth/v1",
            options={"require": ["exp", "sub"]},
        )
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token subject"
            )
        return str(UUID(user_id))
    except jwt.PyJWKClientConnectionError as exc:
        raise HTTPException(503, "Supabase signing keys temporarily unavailable") from exc
    except (jwt.PyJWTError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid bearer token"
        ) from exc


async def verify_cron_hmac(
    request: Request, x_changeradar_signature: str = Header("")
) -> None:
    body = await request.body()
    secret = get_settings().internal_cron_secret.encode("utf-8")
    expected = hmac.new(secret, body, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode(), x_changeradar_signature.encode()):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Invalid HMAC signature"
        )
    # The signed body is a unique Unix timestamp in milliseconds.
    if (
        not body.isdigit()
        or len(body) != 13
        or abs(int(body) - time.time() * 1000) > 300000
    ):
        raise HTTPException(403, "Expired or invalid timestamp")
    async with get_pool().connection() as conn:
        await conn.execute(
            "DELETE FROM radar_private.cron_requests WHERE received_at<now()-interval '11 minutes'"
        )
        result = await conn.execute(
            "INSERT INTO radar_private.cron_requests(signature) VALUES (%s) ON CONFLICT DO NOTHING",
            (expected,),
        )
        if not result.rowcount:
            raise HTTPException(409, "Duplicate tick")
