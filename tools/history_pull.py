"""Pull full elvebredd value-update history -> site/data/history_raw.json.
Batch list from /api/value-updates/batches (paged); changes parsed from each
/value-updates/{id} page's RSC payload (initialChanges)."""
import json, re, sys, requests
sys.path.insert(0, "scripts/elvebredd_adopt_me_values")
from api_client import HEADERS
S = requests.Session(); S.headers.update(HEADERS)
B = "https://elvebredd.com"
batches, cur = [], None
while True:
    u = f"{B}/api/value-updates/batches?game=Adopt+Me&limit=100" + (f"&cursor={cur}" if cur else "")
    r = S.get(u, timeout=60).json()
    batches += r["items"]; cur = r.get("nextCursor")
    if not cur or not r["items"]: break
out = []
for b in sorted(batches, key=lambda b: b["effectiveAt"]):
    t = S.get(f"{B}/value-updates/{b['id']}", timeout=120).text.replace('\\"', '"')
    ch = {}
    for m in re.finditer(r'\{"id":"\d+","previousValue":"([\d.\-]+)","newValue":"([\d.\-]+)".*?"effectiveAt":"([^"]+)".*?"variantId":"(\d+)".*?"label":"([^"]*)","name":"([^"]*)"', t):
        ch[m.group(4)] = [m.group(6), m.group(5), float(m.group(1)), float(m.group(2))]
    out.append({"id": b["id"], "t": b["effectiveAt"], "n": b["changeCount"], "got": len(ch), "c": ch})
    print(b["id"], b["effectiveAt"][:10], b["changeCount"], len(ch), flush=True)
json.dump(out, open("site/data/history_raw.json", "w"), separators=(",", ":"))
