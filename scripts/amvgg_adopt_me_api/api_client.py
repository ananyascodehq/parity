#!/usr/bin/env python3
"""
AMVGG.com Adopt Me value list fetcher.

Fetches every item from amvgg.com (pets, eggs, vehicles, toys, food,
strollers, pet wear, gifts, stickers, houses) and prints JSON to stdout.

No auth or API keys required — data is publicly available via Next.js RSC pages.
"""

import html
import io
import json
import re
import sys
import time
from datetime import datetime, timezone
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Optional
from urllib.parse import unquote

import requests

# Force clean UTF-8 stdout (no BOM) so JSON is always machine-readable.
sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8", errors="replace")

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

BASE_URL = "https://amvgg.com"
SOURCE = "amvgg"
MAX_WORKERS = 8  # concurrent HTTP requests (kept low: daily scheduled run, be polite)

# (category_page_key, item_url_prefix, output_category)
CATEGORIES = [
    ("pets",      "pet",      "pet"),
    ("strollers", "stroller", "stroller"),
    ("toys",      "toy",      "toy"),
    ("vehicles",  "vehicle",  "vehicle"),
    ("food",      "food",     "food"),
    ("petwear",   "petwear",  "petwear"),
    ("gifts",     "gift",     "other"),
    ("eggs",      "egg",      "egg"),
    ("stickers",  "sticker",  "other"),
    ("houses",    "house",    "other"),
]

BROWSER_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/120.0.0.0 Safari/537.36"
)

HTML_HEADERS = {
    "User-Agent": BROWSER_UA,
    "Accept": "text/html,application/xhtml+xml,*/*;q=0.9",
    "Accept-Language": "en-US,en;q=0.9",
}

RSC_HEADERS = {
    "User-Agent": BROWSER_UA,
    "Accept": "*/*",
    "Accept-Language": "en-US,en;q=0.9",
    "rsc": "1",
}


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def make_id(name: str) -> str:
    """Convert item name to slug ID (lowercase, hyphens)."""
    slug = name.lower()
    slug = re.sub(r"[^a-z0-9]+", "-", slug)
    return slug.strip("-")


def to_float(value) -> Optional[float]:
    """Convert value to float; return None if unavailable."""
    if value is None or value == "" or value == "N/A":
        return None
    try:
        return float(value)
    except (ValueError, TypeError):
        return None


def clean_demand(value) -> Optional[str]:
    """Return demand string or None for unknown/missing."""
    if value is None or value == "" or value == "N/A":
        return None
    return str(value)


def clean_rarity(value) -> Optional[str]:
    """Return rarity string or None for N/A / missing."""
    if value is None or value == "" or value == "N/A":
        return None
    return str(value)


def parse_rsc_data(rsc_text: str, data_key: str = "pet") -> Optional[dict]:
    """
    Extract the structured data object from an RSC response.

    The RSC format embeds JSON props inside the React flight stream, e.g.:
        ["$Le", null, {"pet": {...}, "similarValuePets": [...]}]

    We locate the ``"<data_key>":{`` token, then walk braces to extract the
    full JSON object and deserialise it.  The ``$D<iso>`` RSC date encoding is
    normalised to a plain ISO string before parsing.
    """
    pattern = f'"{data_key}":{{'
    idx = rsc_text.find(pattern)
    if idx == -1:
        return None

    start = idx + len(f'"{data_key}":')  # points at opening '{'
    depth = 0
    end = start
    for i in range(start, len(rsc_text)):
        c = rsc_text[i]
        if c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                end = i + 1
                break

    json_str = rsc_text[start:end]
    # Normalise RSC date values: "$D2026-01-01T..." → "2026-01-01T..."
    json_str = re.sub(r'"\$D([^"]+)"', r'"\1"', json_str)

    try:
        return json.loads(json_str)
    except json.JSONDecodeError:
        return None


# ---------------------------------------------------------------------------
# Network fetch helpers
# ---------------------------------------------------------------------------

def fetch_category_slugs(session: requests.Session, category_key: str, item_type: str) -> list[str]:
    """
    Fetch the category page and return a deduplicated list of item slugs
    (the path segment after ``/item_type/``).
    """
    url = f"{BASE_URL}/values/{category_key}"
    resp = session.get(url, headers=HTML_HEADERS, timeout=30)
    resp.raise_for_status()

    # Match href="/item_type/SLUG" — slugs may contain URL-encoded chars
    # Slugs can hold hyphens, dots and HTML-escaped apostrophes (T-Rex, Ms._Muffet, S&#x27;mores_Raccoon).
    pattern = rf'href="/{re.escape(item_type)}/([^"/?]+)"'
    seen: set[str] = set()
    slugs: list[str] = []
    for m in re.finditer(pattern, resp.text):
        slug = html.unescape(m.group(1))
        if slug not in seen:
            seen.add(slug)
            slugs.append(slug)
    return slugs


def fetch_rsc(session: requests.Session, url: str, data_key: str, attempts: int = 4) -> Optional[dict]:
    """Fetch and parse one item page RSC payload, retrying transient failures (rate limits, 5xx, timeouts)."""
    for n in range(1, attempts + 1):
        try:
            resp = session.get(url, headers=RSC_HEADERS, timeout=30)
            if resp.status_code == 200:
                data = parse_rsc_data(resp.text, data_key)
                if data:
                    return data
            elif resp.status_code == 404:
                break
        except requests.RequestException:
            pass
        if n < attempts:
            time.sleep(1.5 * n)
    print(f"[amvgg] WARNING: could not load {url}", file=sys.stderr)
    return None


def fetch_pet_rsc(session: requests.Session, slug: str) -> Optional[dict]:
    """Fetch and parse an individual pet page RSC payload."""
    return fetch_rsc(session, f"{BASE_URL}/pet/{slug}", "pet")


def fetch_item_rsc(session: requests.Session, item_type: str, slug: str) -> Optional[dict]:
    """Fetch and parse an individual non-pet item page RSC payload."""
    return fetch_rsc(session, f"{BASE_URL}/{item_type}/{slug}", "item")


# ---------------------------------------------------------------------------
# Output builders
# ---------------------------------------------------------------------------

def build_pet_output(slug: str, pet: dict, output_category: str) -> dict:
    """
    Map RSC pet data to the standard output schema.

    amvgg value fields:
      regularValue  – standard (fly+ride) value
      fValue        – fly-only value
      rValue        – ride-only value
      neonValue     – neon fly+ride value
      nfValue       – neon fly
      nrValue       – neon ride
      megaValue     – mega fly+ride value
      mfValue       – mega fly
      mrValue       – mega ride
      npRegularValue / npNeonValue / npMegaValue  – site-internal variant
    """
    name = pet.get("name") or unquote(slug).replace("_", " ")

    # amvgg's popup opens with Fly and Ride both ON. That fly+ride value is the "regular"
    # field. The no-potion value is its own field (np*). Verified against the live site:
    #   F+R on = regularValue, F only = fValue, R only = rValue, none = npRegularValue.
    g = lambda k: to_float(pet.get(k))
    v = {
        "normal":    {"base": g("npRegularValue"), "fly": g("fValue"),  "ride": g("rValue"),  "fly_ride": g("regularValue")},
        "neon":      {"base": g("npNeonValue"),    "fly": g("nfValue"), "ride": g("nrValue"), "fly_ride": g("neonValue")},
        "mega_neon": {"base": g("npMegaValue"),    "fly": g("mfValue"), "ride": g("mrValue"), "fly_ride": g("megaValue")},
    }
    d = lambda k: clean_demand(pet.get(k))
    # demand for every variant, same order as the values: [no potion, fly, ride, fly+ride]
    demands = {
        "normal":    [d("npRegularDemand"), d("fDemand"),  d("rDemand"),  d("regularDemand")],
        "neon":      [d("npNeonDemand"),    d("nfDemand"), d("nrDemand"), d("neonDemand")],
        "mega_neon": [d("npMegaDemand"),    d("mfDemand"), d("mrDemand"), d("megaDemand")],
    }

    return {
        "id": make_id(name),
        "name": name,
        "category": output_category,
        "rarity": clean_rarity(pet.get("rarity")),
        "values": v,
        "demands": demands,
        "demand": clean_demand(pet.get("regularDemand")),
        "trend": None,
        "image_url": f"{BASE_URL}/items/{name.replace(' ', '%20')}.webp",
        "source_url": f"{BASE_URL}/pet/{slug}",
        "raw": pet,
    }


def build_nonpet_output(slug: str, item: dict, item_type: str, output_category: str) -> dict:
    """Map RSC non-pet item data to the standard output schema."""
    name = item.get("name") or unquote(slug).replace("_", " ")
    val  = to_float(item.get("value"))

    return {
        "id": make_id(name),
        "name": name,
        "category": output_category,
        "rarity": clean_rarity(item.get("rarity")),
        "values": {
            "normal": {
                "base":     val,
                "fly":      None,
                "ride":     None,
                "fly_ride": None,
            },
            "neon": {
                "base":     None,
                "fly":      None,
                "ride":     None,
                "fly_ride": None,
            },
            "mega_neon": {
                "base":     None,
                "fly":      None,
                "ride":     None,
                "fly_ride": None,
            },
        },
        "demand": clean_demand(item.get("demand")),
        "trend": None,
        "image_url": f"{BASE_URL}/items/{name.replace(' ', '%20')}.webp",
        "source_url": f"{BASE_URL}/{item_type}/{slug}",
        "raw": item,
    }


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    session = requests.Session()
    all_items: list[dict] = []

    for category_key, item_type, output_category in CATEGORIES:
        print(f"[amvgg] fetching category: {category_key}", file=sys.stderr)
        slugs = fetch_category_slugs(session, category_key, item_type)
        print(f"[amvgg]   → {len(slugs)} {item_type}s to fetch", file=sys.stderr)

        def _fetch(slug: str, _type: str = item_type, _cat: str = output_category) -> Optional[dict]:
            if _type == "pet":
                data = fetch_pet_rsc(session, slug)
                if data:
                    return build_pet_output(slug, data, _cat)
            else:
                data = fetch_item_rsc(session, _type, slug)
                if data:
                    return build_nonpet_output(slug, data, _type, _cat)
            return None

        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
            futures = {pool.submit(_fetch, slug): slug for slug in slugs}
            done = 0
            for future in as_completed(futures):
                done += 1
                result = future.result()
                if result:
                    all_items.append(result)
                if done % 100 == 0:
                    print(f"[amvgg]   {done}/{len(slugs)} done", file=sys.stderr)

        print(f"[amvgg]   collected {len(all_items)} items total so far", file=sys.stderr)

    output = {
        "source": SOURCE,
        "fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "items": all_items,
    }

    # Write JSON as raw UTF-8 bytes (no BOM) to ensure machine-readability.
    json_bytes = json.dumps(output, ensure_ascii=False, indent=2).encode("utf-8")
    sys.stdout.buffer.write(json_bytes)
    sys.stdout.buffer.write(b"\n")
    sys.stdout.buffer.flush()
    print(f"\n[amvgg] done — {len(all_items)} items written", file=sys.stderr)


if __name__ == "__main__":
    main()
