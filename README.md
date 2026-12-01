# Parity

Adopt Me trade calculator that prices the same trade on two value lists, [amvgg](https://amvgg.com) and [Elvebredd](https://elvebredd.com), side by side. Values refresh daily.

- `site/` static website (no build step), published with GitHub Pages
- `scripts/` one fetch client per source (generated with reverse-api-engineer)
- `tools/merge.py` runs both clients, matches items, tracks daily changes, writes `site/data/`
- `.github/workflows/refresh.yml` daily refresh and deploy

The two sources use different value scales, so values are never averaged or converted.

## Run locally

```
pip install -r requirements.txt
python -X utf8 tools/merge.py        # refresh data
python -m http.server -d site 8765   # open http://127.0.0.1:8765
```

## Credits

Values belong to amvgg and Elvebredd; item images are loaded from amvgg. Not affiliated with Adopt Me, Uplift Games, amvgg or Elvebredd.
