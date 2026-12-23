"""Add new amvgg pet value changes to site/data/history_amvgg.json (delete the file to re-pull everything).
Same shape as history_raw.json, so tools/forecast.py reads both."""
import json, os, time, requests

OUT = "site/data/history_amvgg.json"
S = requests.Session(); S.headers["User-Agent"] = "Mozilla/5.0"

def get(offset, n):
    """One page of the newest-first feed, or None if the server keeps failing on it."""
    for wait in (5, 30, 60):
        try:
            d = S.get("https://amvgg.com/api/value-updates", params={"offset": offset, "limit": n}, timeout=120).json().get("data")
            if d is not None: return d
        except (requests.RequestException, ValueError): pass
        time.sleep(wait)

out = json.load(open(OUT)) if os.path.exists(OUT) else []
known = {b["id"] for b in out}
offset, skipped = 0, 0
while True:
    d = get(offset, 100)
    if d is None:  # amvgg cannot serve some pages: take this one in pieces and leave out the bad piece
        d = []
        for p in range(offset, offset + 100, 10):
            piece = get(p, 10)
            if piece is None: skipped += 1
            else: d += piece
            # Saved changes are never fetched again, so an outage must not be saved as a gap.
            if skipped > 3: raise SystemExit(f"amvgg keeps failing at {p}, nothing saved")
    elif not d: break
    for r in d:
        if r["id"] in known or r["itemCategory"] != "Pets": continue
        c = {}
        for suffix, tier in (("Regular", "default"), ("Neon", "neon"), ("Mega", "mega")):
            try: prev, new = float(r[f"previous{suffix}Value"]), float(r[f"new{suffix}Value"])
            except (KeyError, TypeError, ValueError): continue  # this tier did not change
            if prev != new: c[tier] = [r["itemName"], f"{tier} fly ride", prev, new]
        out.append({"id": r["id"], "t": r["updatedAt"], "c": c})
    if any(r["id"] in known for r in d): break  # the rest is saved
    offset += 100
    time.sleep(1)
if not out: raise SystemExit("amvgg returned nothing")
out = sorted({b["id"]: b for b in out}.values(), key=lambda b: b["t"])
json.dump(out, open(OUT, "w"), separators=(",", ":"))
print(f"amvgg changes={len(out)} from {out[0]['t'][:10]} to {out[-1]['t'][:10]}, skipped pieces={skipped}")
