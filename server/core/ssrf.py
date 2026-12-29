import asyncio
import ipaddress
import socket
import zlib

import httpx


class ResponseError(ValueError):
    """Safe to display to a monitor owner."""


class SSRFError(ValueError):
    pass


async def resolve_public(url: str):
    try:
        target = httpx.URL(url)
        if (
            target.scheme not in ("http", "https")
            or not target.host
            or target.userinfo
            or "%" in target.host
        ):
            raise SSRFError("Invalid HTTP(S) target")
        answers = await asyncio.wait_for(
            asyncio.get_running_loop().getaddrinfo(
                target.raw_host.decode(),
                target.port or (443 if target.scheme == "https" else 80),
                type=socket.SOCK_STREAM,
            ),
            5,
        )
    except (OSError, httpx.InvalidURL, UnicodeError, OverflowError) as exc:
        raise SSRFError("Cannot resolve target") from exc
    for *_, addr in answers:
        ip = ipaddress.ip_address(addr[0])
        ip = getattr(ip, "ipv4_mapped", None) or ip
        if (
            not ip.is_global
            or ip.is_multicast
            or ip.is_reserved
            or getattr(ip, "is_site_local", False)
        ):
            raise SSRFError("Non-public address")
    if not answers:
        raise SSRFError("No addresses")
    return target, answers[0][-1][0]


async def public_request(client, method, url, **kwargs):
    target, address = await resolve_public(url)
    request = client.build_request(method, target, **kwargs)
    # Preserve the original Host header and TLS name while pinning the validated IP.
    request.url = target.copy_with(host=address)
    request.extensions["sni_hostname"] = target.raw_host.decode()
    request.headers["accept-encoding"] = "identity"
    response = await client.send(request, stream=True, follow_redirects=False)
    try:
        headers = httpx.Headers(response.headers)
        encoding = headers.pop("content-encoding", "identity").lower()
        if encoding not in ("identity", "gzip"):
            raise ResponseError("Unsupported response compression.")
        # Bound both wire and expanded sizes. Never decompress an unbounded chunk.
        limit = 2_000_000
        body = bytearray()
        decoder = (
            zlib.decompressobj(16 + zlib.MAX_WBITS) if encoding == "gzip" else None
        )
        received = 0
        if response.is_stream_consumed:
            # In-memory transports already decoded the response.
            body.extend(response.content)
            decoder = None
        else:
            async for part in response.aiter_raw():
                received += len(part)
                if received > limit:
                    raise ResponseError("Response exceeds the 2 MB limit.")
                body.extend(
                    decoder.decompress(part, limit - len(body) + 1) if decoder else part
                )
                if len(body) > limit:
                    raise ResponseError("Response exceeds the 2 MB limit.")
        if len(body) > limit:
            raise ResponseError("Response exceeds the 2 MB limit.")
        if decoder and (not decoder.eof or decoder.unused_data):
            raise ResponseError("Incomplete or invalid gzip response.")
        headers.pop("content-length", None)
        return httpx.Response(
            response.status_code, headers=headers, content=bytes(body), request=request
        )
    except zlib.error as exc:
        raise ResponseError("Invalid gzip response.") from exc
    finally:
        await response.aclose()
