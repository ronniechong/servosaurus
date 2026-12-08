#!/usr/bin/env python3
"""Generate broken validate fixtures from the day-1 fixtures.

Usage (from the repo root): make_broken.py <out dir>
Writes <out dir>/<source>/<case>.json. Each output is a full response with
exactly one deliberate defect, so the named check is the first (and only)
one to fail.
"""
import json
import sys
from pathlib import Path

OUT = Path(sys.argv[1]) if len(sys.argv) == 2 else sys.exit(__doc__)
NSW = json.loads(Path("fixtures/nsw-prices-2026-12-06.json").read_text())
VIC = json.loads(Path("fixtures/vic-prices-2026-12-06.json").read_text())


def fresh(doc):
    return json.loads(json.dumps(doc))


def write(source, name, doc):
    path = OUT / source / f"{name}.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n")


def fuelcheck():
    d = fresh(NSW)
    del d["prices"]
    write("fuelcheck", "top_level_keys", d)

    # Keep prices consistent with the surviving stations so only the count is wrong.
    d = fresh(NSW)
    d["stations"] = d["stations"][:2000]
    kept = {s["code"] for s in d["stations"]}
    d["prices"] = [p for p in d["prices"] if str(p["stationcode"]) in kept]
    write("fuelcheck", "station_count", d)

    d = fresh(NSW)
    d["prices"][0]["stationcode"] = 999999
    write("fuelcheck", "price_station_join", d)

    d = fresh(NSW)
    d["prices"][0]["price"] = None
    write("fuelcheck", "price_nulls", d)

    d = fresh(NSW)
    d["prices"][0]["fueltype"] = "ZZ99"
    write("fuelcheck", "fuel_codes", d)

    d = fresh(NSW)
    d["stations"][0]["location"]["latitude"] = None
    write("fuelcheck", "coordinates_null", d)

    d = fresh(NSW)
    loc = d["stations"][0]["location"]
    loc["latitude"], loc["longitude"] = loc["longitude"], loc["latitude"]
    write("fuelcheck", "coordinates_bbox", d)

    d = fresh(NSW)
    d["stations"][0]["brand"] = "Unmapped Brand For Test"
    write("fuelcheck", "unmapped_brand", d)


def first_price(doc, available):
    for detail in doc["fuelPriceDetails"]:
        for price in detail["fuelPrices"]:
            if price["isAvailable"] is available:
                return price
    raise SystemExit(f"no price with isAvailable={available}")


def servosaver():
    d = fresh(VIC)
    d = {"data": d["fuelPriceDetails"]}
    write("servosaver", "top_level_keys", d)

    d = fresh(VIC)
    d["fuelPriceDetails"] = d["fuelPriceDetails"][:1000]
    write("servosaver", "station_count", d)

    d = fresh(VIC)
    first_price(d, True)["price"] = None
    write("servosaver", "price_nulls_available", d)

    d = fresh(VIC)
    first_price(d, False)["price"] = 199.9
    write("servosaver", "price_nulls_unavailable", d)

    d = fresh(VIC)
    d["fuelPriceDetails"][0]["fuelPrices"][0]["fuelType"] = "ZZ99"
    write("servosaver", "fuel_codes", d)

    d = fresh(VIC)
    d["fuelPriceDetails"][0]["fuelStation"]["location"]["latitude"] = None
    write("servosaver", "coordinates_null", d)

    d = fresh(VIC)
    loc = d["fuelPriceDetails"][0]["fuelStation"]["location"]
    loc["latitude"], loc["longitude"] = loc["longitude"], loc["latitude"]
    write("servosaver", "coordinates_bbox", d)

    d = fresh(VIC)
    d["fuelPriceDetails"][0]["fuelStation"]["brandId"] = "unmapped-brand-for-test"
    write("servosaver", "unmapped_brand", d)


if __name__ == "__main__":
    fuelcheck()
    servosaver()
