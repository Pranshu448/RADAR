"""Extract story additions from both historical and live Hacker News diffs."""

import re
from urllib.parse import urlsplit


def new_stories(url: str, diff: str) -> list[str]:
    page = urlsplit(url)
    if page.hostname != "news.ycombinator.com" or page.path.rstrip("/") != "/newest":
        return []

    # A story can be both removed and added when its rank changes. Preserve
    # whole titles (including commas) and ignore scores, authors and timestamps.
    lines = diff.splitlines()
    old = {line[1:] for line in lines if line.startswith(("-", " "))}
    current = [line for line in lines if not line.startswith("-")]
    titles = []
    for rank, title, following in zip(current, current[1:], current[2:], strict=False):
        if (
            re.fullmatch(r"[ +]\d+\.", rank)
            and title.startswith("+")
            and title[1:] not in old
            and re.fullmatch(r"[ +](?:\(|\d+ points?)", following)
        ):
            titles.append(title[1:].replace(r"\[", "[").replace(r"\]", "]"))
    return list(dict.fromkeys(titles))


def matched_stories(url: str, diff: str, excerpt: str | None) -> list[str]:
    if not excerpt:
        return []
    normalized = excerpt.replace(r"\[", "[").replace(r"\]", "]").casefold()
    return [title for title in new_stories(url, diff) if title.casefold() in normalized]
