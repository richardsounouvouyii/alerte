"""
Filtre news économiques (calendrier Forex Factory via JSON public).

Bloque / pénalise le trading autour des news High Impact USD/EUR.
Cache court pour éviter de spammer le feed.
"""

from __future__ import annotations

import time
from datetime import datetime, timezone

import requests

FF_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json"
CURRENCIES = {"USD", "EUR"}
BLOCK_MINUTES_BEFORE = 45
BLOCK_MINUTES_AFTER = 30
SOFT_MINUTES = 180
CACHE_TTL_SEC = 15 * 60

# News « rouges » : fenêtre stricte même si impact mal tagué
RED_KEYWORDS = (
    "non-farm",
    "nonfarm",
    "nfp",
    "cpi",
    "fomc",
    "interest rate",
    "rate decision",
    "ecb",
    "fed ",
    "federal funds",
    "gdp",
    "unemployment",
    "payroll",
    "core pce",
    "retail sales",
    "ism manufacturing",
    "flash cpi",
)

_cache: dict = {"ts": 0.0, "items": None, "error": None, "good": None}


def _is_red_title(title: str) -> bool:
    t = (title or "").lower()
    return any(k in t for k in RED_KEYWORDS)


def fetch_high_impact_news(timeout: int = 8, *, force: bool = False) -> list[dict]:
    now = time.time()
    ttl = CACHE_TTL_SEC
    # Si dernier fetch en erreur (429…), ne pas marteler le feed
    if _cache.get("error"):
        ttl = max(ttl, 45 * 60)
    if (
        not force
        and _cache["items"] is not None
        and now - float(_cache["ts"]) < ttl
    ):
        return list(_cache["items"])

    try:
        r = requests.get(FF_URL, timeout=timeout)
        r.raise_for_status()
        data = r.json()
    except Exception as exc:  # réseau / format / 429
        # Garder le dernier bon calendrier si dispo
        if _cache.get("good"):
            _cache["ts"] = now
            _cache["items"] = list(_cache["good"])
            _cache["error"] = str(exc)
            return list(_cache["items"])
        _cache["ts"] = now
        _cache["items"] = [{"_error": str(exc)}]
        _cache["error"] = str(exc)
        return list(_cache["items"])

    out = []
    for item in data:
        impact = str(item.get("impact", "")).strip().lower()
        country = str(item.get("country", "")).upper()
        title = item.get("title") or item.get("event") or "News"
        if country not in CURRENCIES:
            continue
        # High impact OU titre rouge (NFP/CPI/…)
        if impact != "high" and not _is_red_title(str(title)):
            continue
        date_str = item.get("date") or item.get("dateUtc") or ""
        try:
            dt = datetime.fromisoformat(str(date_str).replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
        except Exception:
            continue
        out.append(
            {
                "title": title,
                "currency": country,
                "impact": "High" if impact == "high" else "Red",
                "red": _is_red_title(str(title)) or impact == "high",
                "time_utc": dt.astimezone(timezone.utc),
            }
        )

    _cache["ts"] = now
    _cache["items"] = out
    _cache["good"] = list(out)
    _cache["error"] = None
    return list(out)


def analyze_news_window(now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    news = fetch_high_impact_news()
    if news and "_error" in news[0]:
        return {
            "ok": True,
            "blocking": False,
            "degraded": True,
            "votes": -1,
            "nearby": [],
            "note": (
                f"Calendrier news indisponible ({news[0]['_error'][:80]}) "
                "— prudence Live, filtre dégradé"
            ),
        }

    nearby = []
    blocking = False
    for n in news:
        delta_min = (n["time_utc"] - now).total_seconds() / 60
        before = BLOCK_MINUTES_BEFORE + (15 if n.get("red") else 0)
        after = BLOCK_MINUTES_AFTER
        in_block = -after <= delta_min <= before
        if in_block:
            blocking = True
            nearby.append(
                {
                    "title": n["title"],
                    "currency": n["currency"],
                    "minutes": round(delta_min, 1),
                    "time_utc": n["time_utc"].isoformat(),
                    "impact": n.get("impact"),
                }
            )
        elif -SOFT_MINUTES <= delta_min <= SOFT_MINUTES:
            nearby.append(
                {
                    "title": n["title"],
                    "currency": n["currency"],
                    "minutes": round(delta_min, 1),
                    "time_utc": n["time_utc"].isoformat(),
                    "impact": n.get("impact"),
                }
            )

    nearby = sorted(nearby, key=lambda x: abs(x["minutes"]))[:5]

    if blocking:
        titles = ", ".join(
            f"{x['title']} ({x['currency']}, {x['minutes']}min)" for x in nearby[:2]
        )
        return {
            "ok": False,
            "blocking": True,
            "degraded": False,
            "votes": -3,
            "nearby": nearby,
            "note": f"News High Impact proche — ne pas trader ({titles})",
        }
    if nearby:
        nxt = nearby[0]
        soft = abs(nxt["minutes"]) < 90
        return {
            "ok": True,
            "blocking": False,
            "degraded": False,
            "votes": -1 if soft else 0,
            "nearby": nearby,
            "note": (
                f"Prochaine news : {nxt['title']} ({nxt['currency']}) "
                f"dans {nxt['minutes']} min"
            ),
        }
    return {
        "ok": True,
        "blocking": False,
        "degraded": False,
        "votes": 0,
        "nearby": [],
        "note": "Pas de news High Impact EUR/USD proche",
    }
