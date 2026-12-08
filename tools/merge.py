#!/usr/bin/env python3
"""Merge the amvgg and Elvebredd Adopt Me value lists into site/data/combined.json.

Runs both generated clients (scripts/*/api_client.py), normalises the data, matches items
across the two sites, diffs against the previous run and writes:

    site/data/combined.json          latest merged data (read by the website)
    site/data/history/YYYY-MM-DD.json  items whose values changed on that day
    site/data/history/index.json     list of dates that have a history file

The two sites use different value scales, so values are NEVER averaged or converted.

Item schema (compact; see "schema" in meta):
    id, name, cat, rar, img [urls], url {a, e},
    a / e : null or {v: [[base,fly,ride,fly_ride] x (normal, neon, mega_neon)],
                     d: demand|null, p: previous v (only if changed recently), pd: date of change}

Exit codes: 0 ok, 1 a source failed or looks incomplete (previous data is left untouched).

Usage:
    python -X utf8 tools/merge.py
    python -X utf8 tools/merge.py --amvgg-file out_a.json --elvebredd-file out_e.json   (offline test)
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
from collections import defaultdict
from datetime import date, datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CLIENTS = {
    "amvgg": ROOT / "scripts" / "amvgg_adopt_me_api" / "api_client.py",
    "elvebredd": ROOT / "scripts" / "elvebredd_adopt_me_values" / "api_client.py",
}
DATA_DIR = ROOT / "site" / "data"
COMBINED = DATA_DIR / "combined.json"
HISTORY_DIR = DATA_DIR / "history"

MIN_RATIO = 0.8        # a source returning < 80% of its previous item count is rejected
KEEP_CHANGE_DAYS = 7   # how long an item keeps its "previous value" marker
CLIENT_TIMEOUT = 900   # seconds
SHORT = {"amvgg": "a", "elvebredd": "e"}
SCHEMA = 2   # 2: amvgg no-potion values + per-variant demand (dm), units in meta
RP_FACTOR = 143  # amvgg "Ride Pot" mode: value x 143 (measured on amvgg.com, 1 RP = 1/143)

RARITY_MAP = {
    "common": "Common", "commom": "Common",
    "uncommon": "Uncommon",
    "rare": "Rare",
    "ultrarare": "Ultra-Rare",
    "legendary": "Legendary",
}
ELVE_CATEGORY = {
    "pets": "pet", "eggs": "egg", "pet wear": "petwear", "strollers": "stroller",
    "food": "food", "vehicles": "vehicle", "toys": "toy", "gifts": "gift",
    "stickers": "sticker", "other": "other",
}
AMV_URL_CATEGORY = {"sticker": "sticker", "gift": "gift", "house": "house"}


def log(msg: str) -> None:
    print(f"[merge] {msg}", file=sys.stderr, flush=True)


# --------------------------------------------------------------------------- fetching

def run_client(name: str) -> dict:
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    last_err = "unknown error"
    for attempt in (1, 2):
        try:
            log(f"running {name} client (attempt {attempt})")
            proc = subprocess.run(
                [sys.executable, "-X", "utf8", str(CLIENTS[name])],
                capture_output=True, timeout=CLIENT_TIMEOUT, env=env,
            )
            if proc.returncode != 0:
                last_err = f"exit {proc.returncode}: {proc.stderr.decode('utf-8', 'replace')[-400:]}"
            else:
                data = json.loads(proc.stdout.decode("utf-8-sig"))
                if data.get("items"):
                    return data
                last_err = "client returned no items"
        except (subprocess.TimeoutExpired, json.JSONDecodeError, OSError) as exc:
            last_err = f"{type(exc).__name__}: {exc}"
        log(f"{name} failed: {last_err}")
        if attempt == 1:
            time.sleep(20)
    raise RuntimeError(f"{name} client failed twice: {last_err}")


def load_file(path: str) -> dict:
    with open(path, encoding="utf-8-sig") as fh:
        return json.load(fh)


# --------------------------------------------------------------------------- normalising

# Same item, spelled differently on the two sites (loose keys).
ALIASES = {
    "theblackdog": "blackdog", "chihuaha": "chihuahua",
    # elvebredd typos / renames -> amvgg spelling
    "ecobrowneathwizardhat": "ecobrownearthwizardhat", "mapgiewings": "magpiewings",
    "highhealstroller": "highheelstroller", "ruddyduckywaddler": "ruddyduckwaddler",
    "skeletonwingglider": "skeletonwingedglider", "auroafoxsticker": "aurorafoxsticker",
    "statefairstackerpack": "statefairstickerpack", "cloud": "cloudcar", "copterhat": "coptercap",
    "flyapetpotionforever": "flyapetpotion", "rideapetpotionforever": "rideapetpotion",
    "bonusbuckspotion": "2xbuckspotion", "santassleigh": "stockedsantasleigh",
    "velvetfuschiameganeonpaint": "velvetfuchsiameganeonpaint",
    "velvetfuschiameganeonpetpaint": "velvetfuchsiameganeonpaint",
    **{f"{n}meganeonpetpaint": f"{n}meganeonpaint" for n in
       ("amethystskies", "candyflare", "electrictide", "rosequartzglow", "tropicalsurge")},
}


def loose_key(name: str) -> str:
    """Case, accent, punctuation and '&' insensitive key used for matching across sites."""
    n = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    k = re.sub(r"[^a-z0-9]+", "", n.replace("&", "and"))
    return ALIASES.get(k, k)


def slug(name: str) -> str:
    n = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", n.replace("&", "and")).strip("-")


def norm_rarity(r):
    if not r:
        return None
    return RARITY_MAP.get(re.sub(r"[^a-z]", "", str(r).lower()))


def num(v):
    if v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    f = round(f, 4)
    return int(f) if f == int(f) else f


def pack_values(values: dict) -> list:
    out = []
    for tier in ("normal", "neon", "mega_neon"):
        t = (values or {}).get(tier) or {}
        out.append([num(t.get(k)) for k in ("base", "fly", "ride", "fly_ride")])
    return out


def filled(v: list) -> int:
    return sum(1 for tier in v for x in tier if x is not None)


LEVEL = {"low": 1, "medium": 2, "high": 3}


def pack_demands(dem) -> list | None:
    if not dem:
        return None
    out = [[LEVEL.get(str(x).lower(), 0) if x else 0 for x in (dem.get(t) or [None] * 4)] for t in ("normal", "neon", "mega_neon")]
    return out if any(any(r) for r in out) else None


def norm_amvgg(item: dict) -> dict:
    cat = item.get("category") or "other"
    parts = (item.get("source_url") or "").split("/")
    if cat == "other" and len(parts) > 3:
        cat = AMV_URL_CATEGORY.get(parts[3], "other")
    demand = item.get("demand")
    return {
        "name": item["name"], "cat": cat, "rar": norm_rarity(item.get("rarity")),
        "img": item.get("image_url"), "url": item.get("source_url"),
        "v": pack_values(item.get("values")), "d": demand.title() if demand else None,
        "dm": pack_demands(item.get("demands")),
    }


def norm_elve(item: dict) -> dict:
    raw_type = (item.get("raw") or {}).get("type", "")
    cat = ELVE_CATEGORY.get(raw_type, "other")
    return {
        "name": item["name"], "cat": cat, "rar": norm_rarity(item.get("rarity")),
        "img": item.get("image_url"), "url": item.get("source_url"),
        "v": pack_values(item.get("values")), "d": None, "dm": None,
    }


def dedupe(items: list[dict], source: str) -> tuple[dict, int]:
    """One record per (loose name, category). Keeps the entry with the most values."""
    best: dict[tuple, dict] = {}
    dropped = 0
    for it in items:
        k = (loose_key(it["name"]), it["cat"])
        if k in best:
            dropped += 1
            if filled(it["v"]) > filled(best[k]["v"]):
                best[k] = it
        else:
            best[k] = it
    if dropped:
        log(f"{source}: dropped {dropped} duplicate entries (kept the one with most values)")
    return best, dropped


# --------------------------------------------------------------------------- merging

def match(a_map: dict, e_map: dict) -> list[tuple[dict | None, dict | None]]:
    pairs, used_e = [], set()
    leftover_a = []
    for k, a in a_map.items():
        if k in e_map:
            pairs.append((a, e_map[k]))
            used_e.add(k)
        else:
            leftover_a.append((k, a))
    # second pass: same name, different category label (e.g. potion listed as food vs other)
    by_name = defaultdict(list)
    for k, e in e_map.items():
        if k not in used_e:
            by_name[k[0]].append((k, e))
    for k, a in leftover_a:
        cands = by_name.get(k[0], [])
        if len(cands) == 1:
            ek, e = cands[0]
            pairs.append((a, e))
            used_e.add(ek)
            by_name[k[0]] = []
        else:
            pairs.append((a, None))
    for k, e in e_map.items():
        if k not in used_e:
            pairs.append((None, e))
    return pairs


def build_items(pairs, prev_items: dict, today: str, changes: dict) -> list[dict]:
    items, seen = [], set()
    for a, e in pairs:
        main = a or e
        base_id = slug(main["name"]) or "item"
        iid, n = base_id, 2
        while iid in seen:
            iid = f"{base_id}-{n}"
            n += 1
        seen.add(iid)
        cat = (a or e)["cat"]
        # Only amvgg images: Elvebredd blocks cross-site image requests (403), and we don't work
        # around that. Elvebredd-only items get a lettered placeholder in the UI.
        imgs = [u for u in ((a or {}).get("img"),) if u]
        item = {
            "id": iid, "name": main["name"], "cat": cat,
            "rar": (a or {}).get("rar") or (e or {}).get("rar"),
            "img": imgs,
            "url": {"a": (a or {}).get("url"), "e": (e or {}).get("url")},
            "a": None, "e": None,
        }
        prev = prev_items.get(iid, {})
        for short, src in (("a", a), ("e", e)):
            if not src:
                continue
            block = {"v": src["v"], "d": src["d"]}
            if src.get("dm"):
                block["dm"] = src["dm"]
            old = prev.get(short)
            if old:
                if old["v"] != src["v"]:
                    block["p"], block["pd"] = old["v"], today
                    changes.setdefault(iid, {})[short] = {"from": old["v"], "to": src["v"]}
                elif old.get("p") and old.get("pd") and \
                        (date.fromisoformat(today) - date.fromisoformat(old["pd"])).days < KEEP_CHANGE_DAYS:
                    block["p"], block["pd"] = old["p"], old["pd"]
            item[short] = block
        items.append(item)
    order = {c: i for i, c in enumerate(
        ["pet", "egg", "petwear", "stroller", "vehicle", "toy", "food", "gift", "sticker", "house", "other"])}
    items.sort(key=lambda x: (order.get(x["cat"], 99), x["name"].lower()))
    return items


# --------------------------------------------------------------------------- output

def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--amvgg-file")
    ap.add_argument("--elvebredd-file")
    args = ap.parse_args()

    prev = {}
    if COMBINED.exists():
        try:
            prev = json.loads(COMBINED.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            log("previous combined.json unreadable; treating as first run")
    prev_meta = prev.get("meta", {})
    if prev_meta.get("schema_version") != SCHEMA:
        log("data format changed since last run: not flagging price changes this time")
        prev = {}
    prev_items = {i["id"]: i for i in prev.get("items", [])}

    raw = {}
    for name, f in (("amvgg", args.amvgg_file), ("elvebredd", args.elvebredd_file)):
        try:
            raw[name] = load_file(f) if f else run_client(name)
        except Exception as exc:  # noqa: BLE001
            log(f"ERROR: {exc}. Keeping previous data.")
            return 1

    for name, data in raw.items():
        count, before = len(data["items"]), prev_meta.get("sources", {}).get(name, {}).get("count")
        if before and count < before * MIN_RATIO:
            log(f"ERROR: {name} returned {count} items, previous run had {before}. Keeping previous data.")
            return 1

    a_map, _ = dedupe([norm_amvgg(i) for i in raw["amvgg"]["items"]], "amvgg")
    e_map, e_dropped = dedupe([norm_elve(i) for i in raw["elvebredd"]["items"]], "elvebredd")
    pairs = match(a_map, e_map)

    today = datetime.now(timezone.utc).date().isoformat()
    changes: dict = {}
    items = build_items(pairs, prev_items, today, changes)

    both = sum(1 for i in items if i["a"] and i["e"])
    def unit_of(items_, key):
        for it in items_:
            if it["id"] == "frost-dragon" and it.get(key):
                v = it[key]["v"][0]
                return v[3] if v[3] is not None else v[0]
        return None
    units = {"frost": {"a": unit_of(items, "a"), "e": unit_of(items, "e")}, "rp": {"a": RP_FACTOR}}
    meta = {
        "schema_version": SCHEMA, "units": units,
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "date": today,
        "total": len(items), "both": both,
        "only_amvgg": sum(1 for i in items if i["a"] and not i["e"]),
        "only_elvebredd": sum(1 for i in items if i["e"] and not i["a"]),
        "changed": len(changes),
        "elvebredd_duplicates_dropped": e_dropped,
        "sources": {
            "amvgg": {"count": len(raw["amvgg"]["items"]), "fetched_at": raw["amvgg"].get("fetched_at"),
                      "url": "https://amvgg.com"},
            "elvebredd": {"count": len(raw["elvebredd"]["items"]), "fetched_at": raw["elvebredd"].get("fetched_at"),
                          "url": "https://elvebredd.com"},
        },
        "schema": "a/e.v = [normal, neon, mega_neon], each [base, fly, ride, fly_ride]; null = not listed. "
                  "Scales differ per source; never mix them.",
    }
    write_json(COMBINED, {"meta": meta, "items": items})

    if changes:
        hist_path = HISTORY_DIR / f"{today}.json"
        existing = json.loads(hist_path.read_text(encoding="utf-8")) if hist_path.exists() else {"changes": {}}
        existing["date"] = today
        existing["changes"].update(changes)
        write_json(hist_path, existing)
    dates = sorted(p.stem for p in HISTORY_DIR.glob("????-??-??.json")) if HISTORY_DIR.exists() else []
    write_json(HISTORY_DIR / "index.json", {"dates": dates})

    log(f"wrote {len(items)} items ({both} on both sites, {meta['only_amvgg']} amvgg only, "
        f"{meta['only_elvebredd']} Elvebredd only); {len(changes)} changed since last run")
    return 0


if __name__ == "__main__":
    sys.exit(main())
