import asyncio
import hashlib
import re
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

import httpx
import trafilatura
from lxml import html

from core.config import get_settings
from core.ssrf import ResponseError, public_request, resolve_public

# Patterns that cause false diffs on every page load
_NOISE_PATTERNS = [
    re.compile(r"build[ #:=-]+[a-f0-9]{8,64}\b", re.IGNORECASE),
    re.compile(
        r"\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b"
    ),  # ISO timestamps
    re.compile(r"\b\d+\s+(?:seconds?|minutes?|hours?|days?)\s+ago\b", re.IGNORECASE),
    re.compile(r"csrf[_-]?token[\"']?\s*[:=]\s*[\"']?[a-zA-Z0-9\-_]+", re.IGNORECASE),
]


@dataclass
class FetchResult:
    status_code: int
    clean_markdown: str
    content_hash: str


def normalize_markdown(text: str) -> str:
    cleaned = text
    for pattern in _NOISE_PATTERNS:
        cleaned = pattern.sub("[DYNAMIC_TS]", cleaned)
    lines = [line.strip() for line in cleaned.splitlines() if line.strip()]
    return "\n".join(lines)


async def _safe_get(
    client: httpx.AsyncClient, url: str, max_redirects: int = 5
) -> httpx.Response:
    current_url = url
    for _ in range(max_redirects):
        resp = await public_request(client, "GET", current_url)
        if resp.is_redirect and "location" in resp.headers:
            current_url = urljoin(current_url, resp.headers["location"])
            continue
        return resp
    raise httpx.TooManyRedirects("Exceeded safe redirect limit")


async def fetch_page(url: str, fetch_mode: str = "http") -> FetchResult:
    settings = get_settings()
    parsed = urlsplit(url)
    amazon_jobs = parsed.hostname == "atoz.amazon" and parsed.path.rstrip("/").endswith(
        "/jobs/search"
    )
    timeout = 30 if fetch_mode == "js_render" else 10
    headers = {
        "User-Agent": "ChangeRadarBot/1.0 (+https://changeradar.dev)",
        "Accept": "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8",
    }

    async with (
        asyncio.timeout(timeout),
        httpx.AsyncClient(
            trust_env=False,
            timeout=timeout,
            limits=httpx.Limits(max_keepalive_connections=0),
            headers=headers,
        ) as client,
    ):
        if fetch_mode == "js_render":
            await resolve_public(url)
            jina_headers = {"Accept": "text/markdown"}
            if amazon_jobs:
                # Reader Markdown drops the job title links. Read the rendered list instead.
                jina_headers = {"Accept": "application/json", "X-Return-Format": "html"}
            if settings.jina_api_key:
                jina_headers["Authorization"] = f"Bearer {settings.jina_api_key}"
            resp = await public_request(
                client,
                "GET",
                "https://r.jina.ai/" + url.split("#", 1)[0],
                headers=jina_headers,
            )
            resp.raise_for_status()
            raw_md = (
                await asyncio.to_thread(amazon_listings, resp.json())
                if amazon_jobs
                else resp.text
            )
            status_code = resp.status_code
        else:
            resp = await _safe_get(client, url)
            resp.raise_for_status()
            status_code = resp.status_code
            if (
                amazon_jobs
                and "atoz-app-root" in resp.text
                and "/jobs/job/" not in resp.text
            ):
                raise ResponseError(
                    "Amazon loads job listings with JavaScript. Edit this monitor, choose JavaScript via Jina under Page type, save and run again."
                )
            raw_md = (
                await asyncio.to_thread(extract_content, resp.text)
                if "html" in resp.headers.get("content-type", "text/html")
                else resp.text
            )

    return normalized_result(status_code, raw_md)


def normalized_result(status_code, raw_md):
    clean_md = normalize_markdown(raw_md)
    if not clean_md:
        raise ResponseError(
            "No readable content. Try JavaScript via Jina under Page type."
        )
    return FetchResult(
        status_code, clean_md, hashlib.sha256(clean_md.encode()).hexdigest()
    )


def extract_content(source):
    doc = html.document_fromstring(source)
    for element in doc.xpath(
        "//script|//style|//nav|//footer|//noscript|//*[local-name()='svg']|//*[contains(@id,'cookie') or contains(@class,'cookie-banner')]"
    ):
        element.drop_tree()
    return trafilatura.extract(
        html.tostring(doc, encoding="unicode"),
        output_format="markdown",
        include_links=True,
        include_tables=True,
        favor_recall=True,
    ) or "\n".join(doc.xpath("//body//text()"))


def amazon_listings(payload):
    source = (payload.get("data") or {}).get("html")
    if not source:
        raise ResponseError("The renderer returned no Amazon jobs page.")
    doc = html.fromstring(source)
    jobs = {}
    for link in doc.xpath('//a[contains(@href,"/jobs/job/")]'):
        path = urlsplit(link.get("href")).path
        title = " ".join(link.text_content().split())
        if not title or path in jobs:
            continue
        card = link.xpath("ancestor::li[1]")
        detail = ""
        if card:
            for node in card[0].xpath(".//button|.//script|.//style|.//svg"):
                node.drop_tree()
            detail = (
                " ".join(" ".join(card[0].itertext()).split())
                .removeprefix(title)
                .strip()
            )
        jobs[path] = f"[{title}](https://atoz.amazon{path}) {detail}"
    if jobs:
        return "\n".join(jobs[key] for key in sorted(jobs))
    if any(
        re.match(r"^(0|no) (jobs|results)\b", h.text_content().strip(), re.IGNORECASE)
        for h in doc.xpath("//h1")
    ):
        return "No matching jobs"
    raise ResponseError(
        "Amazon job listings did not render. Retry or check the search link."
    )
