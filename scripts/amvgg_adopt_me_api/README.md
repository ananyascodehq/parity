# AMVGG.com Adopt Me Value List — API Client

Fetches every item from [amvgg.com](https://amvgg.com) and prints a JSON value
list to stdout.

## Quick start

```bash
python api_client.py          # prints JSON to stdout
python api_client.py > out.json
```

## What it fetches

| Category  | Items | Output `category` |
|-----------|------:|-------------------|
| Pets      | ~786  | `pet`             |
| Pet Wear  | ~240  | `petwear`         |
| Vehicles  | ~192  | `vehicle`         |
| Toys      | ~146  | `toy`             |
| Strollers | ~74   | `stroller`        |
| Stickers  | ~105  | `other`           |
| Food      | ~49   | `food`            |
| Eggs      | ~44   | `egg`             |
| Gifts     | ~43   | `other`           |
| Houses    | ~36   | `other`           |

**Total ≈ 1,715 items** (varies with live site).

## Output schema

```json
{
  "source": "amvgg",
  "fetched_at": "2026-12-01T19:54:02Z",
  "items": [
    {
      "id": "bat-dragon",
      "name": "Bat Dragon",
      "category": "pet",
      "rarity": "Legendary",
      "values": {
        "normal": {
          "base":     5.55,
          "fly":      5.55,
          "ride":     5.55,
          "fly_ride": 5.55
        },
        "neon": {
          "base":     12.8,
          "fly":      13.05,
          "ride":     13.0,
          "fly_ride": 12.8
        },
        "mega_neon": {
          "base":     36.4,
          "fly":      36.7,
          "ride":     36.6,
          "fly_ride": 36.4
        }
      },
      "demand": "High",
      "trend": null,
      "image_url": "https://amvgg.com/items/Bat%20Dragon.webp",
      "source_url": "https://amvgg.com/pet/Bat_Dragon",
      "raw": { ... }
    }
  ]
}
```

**Non-pet items** (strollers, toys, vehicles, etc.) only have `values.normal.base`
set; all other value fields are `null`.

### Value semantics

AMVGG values are expressed in the site's own "baseless" scale.  For pets:

| Field                  | Meaning                              |
|------------------------|--------------------------------------|
| `normal.base`          | Standard fly+ride value (site default) |
| `normal.fly`           | Fly-only value (null if not tracked) |
| `normal.ride`          | Ride-only value (null if not tracked)|
| `normal.fly_ride`      | Fly+ride value (= `normal.base`)     |
| `neon.*`               | Neon variants of the above           |
| `mega_neon.*`          | Mega-neon variants of the above      |

The site also stores several additional raw fields per pet (available in the
`raw` object):

| Raw field          | Meaning                                    |
|--------------------|--------------------------------------------|
| `regularValue`     | Standard (fly+ride) value                  |
| `fValue`           | Fly-only value                             |
| `rValue`           | Ride-only value                            |
| `neonValue`        | Neon fly+ride value                        |
| `nfValue`          | Neon fly value                             |
| `nrValue`          | Neon ride value                            |
| `megaValue`        | Mega fly+ride value                        |
| `mfValue`          | Mega fly value                             |
| `mrValue`          | Mega ride value                            |
| `npRegularValue`   | Site-internal variant (included in `raw`)  |
| `npNeonValue`      | Site-internal variant (included in `raw`)  |
| `npMegaValue`      | Site-internal variant (included in `raw`)  |
| `regularDemand`    | Demand rating string ("High"/"Medium"/…)   |
| `origin`           | Where the pet came from                    |
| `lastUpdatedAt`    | ISO 8601 timestamp of last update          |

## How it works

The site is built with **Next.js App Router** (React Server Components).
No dedicated REST/JSON API is exposed; instead, item data is embedded in RSC
payloads streamed by the server.

Sending `rsc: 1` as an HTTP header to any item URL (e.g.
`GET /pet/Bat_Dragon` with `rsc: 1`) makes the server return a compact RSC
stream instead of full HTML.  The stream contains the item's props as a
JSON fragment that the script extracts via brace-counting.

### Request pattern

```
GET https://amvgg.com/values/{category}         → HTML (parse item slugs)
GET https://amvgg.com/{item_type}/{slug}         → RSC stream (item data)
  Header: rsc: 1
```

No authentication or cookies are required.

### Concurrency

Up to **25 concurrent** connections are used (`MAX_WORKERS = 25`).  A full
run takes roughly **60–120 seconds** depending on network latency.

## Dependencies

```
requests
```

Install with:
```bash
pip install requests
```

## Caveats

* The site does not expose a bulk API; each item is a separate HTTP request.
* ~1 % of pet pages may fail on first try due to transient server errors; they
  are silently skipped.  Re-running the script will likely pick them up.
* The `trend` field is always `null` — the site does not expose trend data via
  the RSC endpoint.
* `values.normal.base` mirrors `values.normal.fly_ride` for pets (both equal
  `regularValue`) since the site's default view is the fly+ride variant.
