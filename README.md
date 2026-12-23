# Parity

Adopt Me trade calculator: shows if a trade is a win, fair or a loss on [amvgg](https://amvgg.com) or [Elvebredd](https://elvebredd.com) values, with one tap to switch or compare both. It also advises whether to do the trade, from values, recent trends and the forecast. Values refresh daily.

- `site/` static website (no build step), published with GitHub Pages
- `scripts/` one fetch client per source (generated with reverse-api-engineer)
- `tools/merge.py` runs both clients, matches items, tracks daily changes, writes `site/data/`
- `tools/history_pull.py` (Elvebredd) and `tools/history_pull_amvgg.py` (amvgg pets) add new updates to the history, `tools/forecast.py` rebuilds each site's forecast from it
- `tools/stamp.py` versions the js/css links in the published copy, so browsers never mix old and new files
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
