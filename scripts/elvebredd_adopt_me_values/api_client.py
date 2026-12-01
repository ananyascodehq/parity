"""
Elvebredd.com Adopt Me Value List API Client
Source: elvebredd (https://elvebredd.com)

Fetches the full value list (all categories: pets, eggs, vehicles, toys, food,
strollers, pet wear, stickers, gifts, other) from the embedded RSC catalog in
the value-updates page and prints JSON to stdout.

No authentication required — the full catalog is embedded in the public HTML
via Next.js React Server Components.

Usage:
    python api_client.py

Output:
    JSON to stdout in the standard shape defined by the mission spec.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import datetime, timezone
from typing import Any
from urllib.parse import quote as urlquote

import requests

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
BASE_URL = "https://elvebredd.com"
VALUE_UPDATES_URL = f"{BASE_URL}/value-updates"
SOURCE = "elvebredd"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Referer": BASE_URL + "/",
}

# Map site's "type" field → canonical category slug
CATEGORY_MAP: dict[str, str] = {
    "pets": "pet",
    "eggs": "egg",
    "vehicles": "vehicle",
    "toys": "toy",
    "food": "food",
    "strollers": "stroller",
    "pet wear": "petwear",
    # Everything else (stickers, gifts, other, …) → other
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def make_id(name: str) -> str:
    """Lowercase name, replace runs of non-alphanumeric chars with single hyphens."""
    slug = name.lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug)
    slug = slug.strip("-")
    return slug


def _null_if_zero(v: Any) -> Any:
    """Return None instead of 0 / 0.0 (spec: use null, never 0)."""
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return None if f == 0.0 else f


def _get(item: dict, key: str) -> Any:
    """Get a value from an item dict, returning None if missing or zero."""
    return _null_if_zero(item.get(key))


def build_values_pet(item: dict) -> dict:
    """Build the full values block for a pet item (all variants)."""
    def block(prefix: str) -> dict:
        return {
            "base": _get(item, f"{prefix} - nopotion"),
            "fly": _get(item, f"{prefix} - fly"),
            "ride": _get(item, f"{prefix} - ride"),
            "fly_ride": _get(item, f"{prefix} - fly&ride"),
        }

    return {
        "normal": block("rvalue"),
        "neon": block("nvalue"),
        "mega_neon": block("mvalue"),
    }


def build_values_single(item: dict) -> dict:
    """Build the values block for items that have only one value (no variants)."""
    # Eggs use "rvalue"; everything else uses "value"
    raw_val = item.get("rvalue") if "rvalue" in item else item.get("value")
    base = _null_if_zero(raw_val)

    null_tier = {"base": None, "fly": None, "ride": None, "fly_ride": None}
    return {
        "normal": {"base": base, "fly": None, "ride": None, "fly_ride": None},
        "neon": dict(null_tier),
        "mega_neon": dict(null_tier),
    }


def transform_item(raw: dict) -> dict:
    """Transform a raw catalog item into the canonical output shape."""
    item_type = raw.get("type", "")
    category = CATEGORY_MAP.get(item_type, "other")
    name = raw.get("name") or raw.get(" ") or ""
    rarity_raw = raw.get("rarity")
    rarity = rarity_raw if rarity_raw else None
    image_path = raw.get("image")
    if image_path:
        # URL-encode the path component to handle spaces / special chars
        image_url = BASE_URL + urlquote(image_path, safe="/:@!$&'()*+,;=")
    else:
        image_url = None

    if item_type == "pets":
        values = build_values_pet(raw)
    else:
        values = build_values_single(raw)

    return {
        "id": make_id(name),
        "name": name,
        "category": category,
        "rarity": rarity,
        "values": values,
        "demand": None,   # not provided by this site
        "trend": None,    # not provided by this site
        "image_url": image_url,
        "source_url": VALUE_UPDATES_URL,
        "raw": raw,
    }


# ---------------------------------------------------------------------------
# Data extraction
# ---------------------------------------------------------------------------

def fetch_html(session: requests.Session) -> str:
    """Fetch the value-updates page HTML."""
    resp = session.get(VALUE_UPDATES_URL, timeout=30)
    resp.raise_for_status()
    return resp.text


def extract_catalog(html: str) -> dict:
    """
    Extract the catalog JSON from the Next.js RSC flight data embedded in the HTML.

    The page includes inline:
        self.__next_f.push([1, "<JSON-encoded-string>"])

    One of these strings contains the full catalog in this structure:
        { "catalogs": { "pets": { "version": ..., "count": 3530, "pets": [...] }, ... } }
    """
    # Find all __next_f.push([1, "..."]) calls
    pattern = re.compile(r'self\.__next_f\.push\(\[1,(.*?)\]\)', re.DOTALL)
    chunks = pattern.findall(html)

    for raw_chunk in chunks:
        # Each chunk is a JSON-encoded string (outer double quotes included).
        # The raw HTML has escaped quotes (\"), so check without quotes.
        if "catalogs" not in raw_chunk:
            continue
        # Decode the JSON string
        try:
            decoded: str = json.loads(raw_chunk)
        except json.JSONDecodeError:
            continue

        # Locate the catalogs JSON object within the decoded RSC text
        idx = decoded.find('{"catalogs":{')
        if idx < 0:
            continue

        sub = decoded[idx:]
        # Walk to find the matching closing brace
        depth = 0
        end_idx = 0
        for i, ch in enumerate(sub):
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    end_idx = i + 1
                    break

        if end_idx == 0:
            continue

        try:
            obj = json.loads(sub[:end_idx])
        except json.JSONDecodeError:
            continue

        return obj

    raise RuntimeError(
        "Could not find catalog data in the page. "
        "The site may have changed its RSC output format."
    )


# ---------------------------------------------------------------------------
# Main entry point
# ---------------------------------------------------------------------------

def fetch_all_items() -> dict:
    """
    Fetch every item in the Elvebredd value list and return the canonical output dict.

    Returns a dict with keys: source, fetched_at, items.
    """
    session = requests.Session()
    session.headers.update(HEADERS)

    html = fetch_html(session)
    catalog_obj = extract_catalog(html)

    pets_catalog = catalog_obj["catalogs"]["pets"]
    raw_pets = pets_catalog.get("pets", [])

    items = [transform_item(p) for p in raw_pets]

    return {
        "source": SOURCE,
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "items": items,
    }


def main() -> None:
    result = fetch_all_items()
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
