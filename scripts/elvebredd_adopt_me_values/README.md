# Elvebredd.com – Adopt Me Value List API Client

**Source:** elvebredd  
**Site:** https://elvebredd.com  
**Last verified:** 2026-12-01

---

## Overview

Fetches the full Adopt Me item value list from [elvebredd.com](https://elvebredd.com) and prints JSON to stdout. The list covers **3 530 items** across all categories: pets, eggs, vehicles, toys, food, strollers, pet wear, stickers, gifts, and other.

No authentication or account is required.

---

## Usage

```bash
python api_client.py
```

Output is a JSON object on stdout:

```json
{
  "source": "elvebredd",
  "fetched_at": "2026-12-01T19:37:30.603105+00:00",
  "items": [ ... ]
}
```

Each item:

```json
{
  "id": "hedgehog",
  "name": "Hedgehog",
  "category": "pet",
  "rarity": "ultra rare",
  "values": {
    "normal":    { "base": 110.5, "fly": 110.9, "ride": 110.75, "fly_ride": 112.0 },
    "neon":      { "base": 287.0, "fly": 276.0, "ride": 276.0,  "fly_ride": 275.0 },
    "mega_neon": { "base": 1130.5,"fly": 1030.0,"ride": 1030.0, "fly_ride": 1020.0 }
  },
  "demand": null,
  "trend":  null,
  "image_url":  "https://elvebredd.com/images/pets/Hedgehog.png",
  "source_url": "https://elvebredd.com/value-updates",
  "raw": { ... }
}
```

---

## Category mapping

| Site `type`  | Output `category` |
|---|---|
| pets         | pet        |
| eggs         | egg        |
| vehicles     | vehicle    |
| toys         | toy        |
| food         | food       |
| strollers    | stroller   |
| pet wear     | petwear    |
| stickers     | other      |
| gifts        | other      |
| other        | other      |

---

## Values schema

**Pets** (`category: "pet"`) carry up to 12 value slots:

| Field | Meaning |
|---|---|
| `normal.base`      | Regular, no potion  |
| `normal.fly`       | Regular, fly        |
| `normal.ride`      | Regular, ride       |
| `normal.fly_ride`  | Regular, fly + ride |
| `neon.*`           | Neon variants (same sub-keys) |
| `mega_neon.*`      | Mega-Neon variants (same sub-keys) |

**All other categories** store a single value in `normal.base`; every other slot is `null`.

`0` values are normalised to `null` per the spec.

---

## How it works

The site is built with **Next.js App Router + Turbopack**. On each page load the
server embeds the full value catalog (~1.5 MB of JSON) inside the HTML as a
Next.js **React Server Component (RSC) flight data** payload:

```
self.__next_f.push([1, "<JSON-encoded-string>"])
```

`api_client.py` fetches `https://elvebredd.com/value-updates`, locates the
flight-data script tag that contains the `catalogs` key, JSON-decodes the
string, then walks the resulting RSC object to extract the catalog.

The main data endpoint `GET /api/pets/values?v={version}` requires a user
session (`sign_in_required`), so the HTML extraction path is used instead.

---

## Endpoints discovered

| Endpoint | Auth | Used by client |
|---|---|---|
| `GET /api/pets/get-version`                           | Public | No (version embedded in HTML) |
| `GET /api/pets/values?v={n}`                          | ✅ Required | No (data in HTML) |
| `GET /api/value-updates/state?game=Adopt%20Me`        | Public | No |
| `GET /api/value-updates/latest?game=am&includeChanges=true` | Public | No |
| `GET /api/value-updates/batches?game=Adopt+Me&limit=50` | Public | No |

---

## Demand / trend

Elvebredd does not expose demand or trend data in its catalog — both fields are
always `null`.

---

## Notes

- Item images sometimes contain spaces in the path; `image_url` is properly
  percent-encoded (e.g. `Safari%20Egg.png`).
- The catalog version is embedded with the HTML response; the client always
  fetches the current live catalog.
- The page is served by Cloudflare; a standard browser `User-Agent` and
  `Accept` header are required. No cookies or tokens are needed.
