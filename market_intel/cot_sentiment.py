"""
COT CFTC (Euro FX) — biais institutionnel + proxy retail (non-reportables).

Source ouverte Socrata (sans clé API). Cache ~6 h.
Vote faible / contrarian : si le « retail » est très long, on freine les BUY (et inverse).
"""

from __future__ import annotations

import time
from typing import Any

import requests

CFTC_URL = "https://publicreporting.cftc.gov/resource/6dca-aqww.json"
CACHE_TTL_SEC = 6 * 60 * 60

# Seuils contrarian (proxy small traders = non-reportables)
RETAIL_SOFT = 0.62
RETAIL_HARD = 0.70

_cache: dict[str, Any] = {"ts": 0.0, "payload": None}


def _pct(a: float, b: float) -> float | None:
    tot = a + b
    if tot <= 0:
        return None
    return a / tot


def fetch_euro_fx_cot(*, force: bool = False) -> dict[str, Any]:
    now = time.time()
    if (
        not force
        and _cache["payload"] is not None
        and now - float(_cache["ts"]) < CACHE_TTL_SEC
    ):
        return dict(_cache["payload"])

    try:
        r = requests.get(
            CFTC_URL,
            params={
                "$where": "upper(market_and_exchange_names) like 'EURO FX -%'",
                "$order": "report_date_as_yyyy_mm_dd DESC",
                "$limit": "1",
            },
            timeout=18,
        )
        r.raise_for_status()
        rows = r.json()
        if not rows:
            raise RuntimeError("COT Euro FX vide")
        row = rows[0]
    except Exception as exc:
        payload = {
            "ok": True,
            "degraded": True,
            "blocking": False,
            "votes": 0,
            "note": f"COT indisponible ({str(exc)[:80]}) — filtre neutre",
            "source": "cftc",
        }
        _cache["ts"] = now
        _cache["payload"] = payload
        return dict(payload)

    nc_long = float(row.get("noncomm_positions_long_all") or 0)
    nc_short = float(row.get("noncomm_positions_short_all") or 0)
    retail_long = float(row.get("nonrept_positions_long_all") or 0)
    retail_short = float(row.get("nonrept_positions_short_all") or 0)
    report_date = str(row.get("report_date_as_yyyy_mm_dd") or "")[:10]

    retail_long_pct = _pct(retail_long, retail_short)
    spec_long_pct = _pct(nc_long, nc_short)
    spec_net = nc_long - nc_short

    votes = 0
    note_bits: list[str] = []
    blocking = False

    # Specs (fonds) : biais faible dans le sens du net
    if spec_net > 40_000:
        votes += 1
        note_bits.append("Specs COT nets long EUR")
    elif spec_net < -40_000:
        votes -= 1
        note_bits.append("Specs COT nets short EUR")

    # Retail proxy (non-reportables) : contrarian
    if retail_long_pct is not None:
        if retail_long_pct >= RETAIL_HARD:
            votes -= 2
            note_bits.append(
                f"Retail très long ({retail_long_pct:.0%}) — frein BUY (contrarian)"
            )
        elif retail_long_pct >= RETAIL_SOFT:
            votes -= 1
            note_bits.append(
                f"Retail long ({retail_long_pct:.0%}) — prudence BUY"
            )
        elif retail_long_pct <= (1.0 - RETAIL_HARD):
            votes += 2
            note_bits.append(
                f"Retail très short ({1 - retail_long_pct:.0%} short) — frein SELL"
            )
        elif retail_long_pct <= (1.0 - RETAIL_SOFT):
            votes += 1
            note_bits.append(
                f"Retail short ({1 - retail_long_pct:.0%} short) — prudence SELL"
            )

    if not note_bits:
        note_bits.append("COT Euro FX neutre / équilibré")

    payload = {
        "ok": True,
        "degraded": False,
        "blocking": blocking,
        "votes": int(votes),
        "note": f"COT {report_date} — " + " · ".join(note_bits),
        "source": "cftc",
        "report_date": report_date,
        "retail_long_pct": round(retail_long_pct * 100, 1) if retail_long_pct is not None else None,
        "spec_long_pct": round(spec_long_pct * 100, 1) if spec_long_pct is not None else None,
        "spec_net": int(spec_net),
        "market": row.get("market_and_exchange_names"),
    }
    _cache["ts"] = now
    _cache["payload"] = payload
    return dict(payload)
