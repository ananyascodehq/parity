"""Forecast values 1/7/30 days ahead, one model per site.
Elvebredd: site/data/history_raw.json -> forecast.json. amvgg: history_amvgg.json -> forecast_amvgg.json.
Pooled gradient boosting (L1 loss) on log-returns; reports holdout MAE vs 'no change' baseline."""
import json, re, sys, numpy as np
from datetime import datetime, timedelta
from sklearn.ensemble import HistGradientBoostingRegressor as GB

H = (1, 7, 30)
SOURCES = {"e": ("history_raw", "forecast"), "a": ("history_amvgg", "forecast_amvgg")}
if len(sys.argv) < 2:  # no site given: do both, each in a fresh run
    import subprocess
    sys.exit(max(subprocess.call([sys.executable, __file__, s]) for s in SOURCES))
IN, OUT = SOURCES[sys.argv[1]]
raw = json.load(open(f"site/data/{IN}.json"))
day = lambda t: datetime.fromisoformat(t[:10]).date()
d0, d1 = day(raw[0]["t"]), day(raw[-1]["t"])
N = (d1 - d0).days + 1

def key(label):  # "neon fly ride" -> "1|3"; unknown labels skipped
    m = re.fullmatch(r"(default|neon|mega) (no potion|fly ride|fly|ride)", label)
    return m and f"{['default','neon','mega'].index(m[1])}|{['no potion','fly','ride','fly ride'].index(m[2])}"

series, names = {}, {}  # (name,key) -> list of (dayidx, prev, new)
for b in raw:
    i = (day(b["t"]) - d0).days
    for vid, (name, label, prev, new) in b["c"].items():
        k = key(label)
        if k and prev > 0 and new > 0:
            series.setdefault((name, k), []).append((i, prev, new))
            names[name] = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")

def grid(ch):
    v = np.empty(N); ch.sort(); last = 0; cur = ch[0][1]
    for i, p, n in ch:
        v[last:i] = cur; cur = n; last = i
    v[last:] = cur
    return v

def feats(v, ch):
    """Feature matrix for every day of one variant (vectorised)."""
    L = np.log(v); d = np.arange(N)
    lag = lambda k: L - L[np.maximum(d - k, 0)]
    cnt = np.zeros(N); lastc = np.full(N, -999.0)
    for i, _, _ in ch: cnt[i] += 1; lastc[i:] = i
    cs = np.cumsum(cnt); n14 = cs - cs[np.maximum(d - 14, 0)]
    since = np.minimum(d - lastc, 30)
    return np.column_stack([lag(1), lag(7), lag(14), since, n14, (lastc >= 0).astype(float)])

X = {h: [] for h in H}; Y = {h: [] for h in H}; D = {h: [] for h in H}
G = {k: grid(list(c)) for k, c in series.items()}
F = {k: feats(G[k], series[k]) for k in series}
for k in series:
    v = G[k]
    for h in H:
        d = np.arange(14, N - h, 2)  # every 2nd day keeps training fast
        X[h].append(F[k][d]); Y[h].append(np.log(v[d + h] / v[d])); D[h].append(d)
for h in H: X[h], Y[h], D[h] = map(np.concatenate, (X[h], Y[h], D[h]))

metrics, models = {}, {}
for h in H:
    x, y, d = np.array(X[h]), np.array(Y[h]), np.array(D[h])
    tr, te = d + h < N - 14, d >= N - h - 14
    m = GB(loss='absolute_error', max_iter=150, learning_rate=0.05, max_depth=4, random_state=0).fit(x[tr], y[tr])
    metrics[h] = {"model_mae": float(np.abs(m.predict(x[te]) - y[te]).mean()),
                  "naive_mae": float(np.abs(y[te]).mean()), "n_test": int(te.sum()),
                  "mover_dir_acc": float((np.sign(m.predict(x[te]))[y[te]!=0] == np.sign(y[te])[y[te]!=0]).mean())}
    models[h] = GB(loss='absolute_error', max_iter=150, learning_rate=0.05, max_depth=4, random_state=0).fit(x, y)  # refit on everything for the live forecast

out = {}
for (name, k), c in series.items():
    v = G[(name, k)]; f = F[(name, k)][-1:]
    p = [round(float(v[-1] * np.exp(models[h].predict(f)[0])), 2) for h in H]
    if any(x != round(float(v[-1]), 2) for x in p):  # absent = predicted flat
        out.setdefault(names[name], {})[k] = p
json.dump({"asof": str(d1), "horizons": H, "metrics": metrics, "f": out},
          open(f"site/data/{OUT}.json", "w"), separators=(",", ":"))
print(f"{IN}: days={N} variants={len(series)}")
for h, m in metrics.items(): print(f"+{h}d model MAE {m['model_mae']:.4f} vs naive {m['naive_mae']:.4f} (n={m['n_test']}, direction hit on movers {m['mover_dir_acc']:.0%})")
