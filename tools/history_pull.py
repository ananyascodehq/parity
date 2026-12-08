"""Add new elvebredd value updates to site/data/history_raw.json (delete the file to re-pull everything).
Batch list from /api/value-updates/batches (paged); changes parsed from each
/value-updates/{id} page's RSC payload (initialChanges)."""
import json, os, re, sys, requests
sys.path.insert(0, "scripts/elvebredd_adopt_me_values")
from api_client import HEADERS
S = requests.Session(); S.headers.update(HEADERS)
B = "https://elvebredd.com"
OUT = "site/data/history_raw.json"
out = json.load(open(OUT)) if os.path.exists(OUT) else []
known = {b["id"] for b in out}
def get(u):
    r = S.get(u, timeout=120); r.raise_for_status(); return r
batches, cur = [], None
while True:
    u = f"{B}/api/value-updates/batches?game=Adopt+Me&limit=100" + (f"&cursor={cur}" if cur else "")
    r = get(u).json()
    batches += r["items"]; cur = r.get("nextCursor")
    if not cur or any(b["id"] in known for b in r["items"]): break  # newest first: the rest is saved
for b in batches:
    if b["id"] in known: continue
    t = get(f"{B}/value-updates/{b['id']}").text.replace('\\"', '"')
    # Saved updates are never fetched again, so a partial page must not be saved.
    if t.count('"previousValue":') < b["changeCount"]: sys.exit(f"update {b['id']} looks incomplete, nothing saved")
    ch = {}  # first-ever values (previousValue null) are skipped: no change to record
    for m in re.finditer(r'\{"id":"\d+","previousValue":"([\d.\-]+)","newValue":"([\d.\-]+)".*?"effectiveAt":"([^"]+)".*?"variantId":"(\d+)".*?"label":"([^"]*)","name":"([^"]*)"', t):
        ch[m.group(4)] = [m.group(6), m.group(5), float(m.group(1)), float(m.group(2))]
    out.append({"id": b["id"], "t": b["effectiveAt"], "n": b["changeCount"], "got": len(ch), "c": ch})
    print(b["id"], b["effectiveAt"][:10], b["changeCount"], len(ch), flush=True)
out.sort(key=lambda b: b["t"])
json.dump(out, open(OUT, "w"), separators=(",", ":"))
