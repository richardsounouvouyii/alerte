"""
Sessions Forex + volume relatif (tick volume MT5).

Sessions (heure UTC) :
- Asie     00:00–07:00
- Londres  07:00–16:00
- New York 12:00–21:00
- Overlap Londres/NY 12:00–16:00  ← souvent la meilleure liquidité EUR/USD
"""

from __future__ import annotations

from datetime import datetime, timezone

import pandas as pd


def detect_session(now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    hour = now.hour

    asia = 0 <= hour < 7
    london = 7 <= hour < 16
    newyork = 12 <= hour < 21
    overlap = 12 <= hour < 16

    if overlap:
        name = "LONDON_NY_OVERLAP"
        quality = "EXCELLENTE"
        note = "Overlap Londres/NY : meilleure liquidité EUR/USD, spreads souvent bas"
        trade_ok = True
        votes = 1
    elif london:
        name = "LONDON"
        quality = "BONNE"
        note = "Session Londres active : bon environnement EUR/USD"
        trade_ok = True
        votes = 1
    elif newyork:
        name = "NEW_YORK"
        quality = "BONNE"
        note = "Session New York active : mouvements possibles, attention fin de journée"
        trade_ok = True
        votes = 0
    elif asia:
        name = "ASIA"
        quality = "FAIBLE"
        note = "Session Asie : EUR/USD souvent en range, faux signaux plus fréquents"
        trade_ok = False
        votes = -1
    else:
        name = "OFF_HOURS"
        quality = "FAIBLE"
        note = "Hors sessions majeures : liquidité réduite, mieux vaut attendre"
        trade_ok = False
        votes = -2

    return {
        "name": name,
        "quality": quality,
        "note": note,
        "trade_ok": trade_ok,
        "votes": votes,
        "hour_utc": hour,
        "london": london,
        "newyork": newyork,
        "asia": asia,
        "overlap": overlap,
    }


def analyze_volume(df: pd.DataFrame, lookback: int = 20) -> dict:
    """
    Compare le tick volume récent à sa moyenne.
    Pas du volume boursier réel, mais utile pour voir si le mouvement est 'participé'.
    """
    if "tick_volume" not in df.columns or len(df) < lookback + 2:
        return {
            "ratio": None,
            "state": "INCONNU",
            "note": "Tick volume indisponible",
            "votes": 0,
            "last": None,
            "avg": None,
        }

    vol = df["tick_volume"].astype(float)
    last = float(vol.iloc[-1])
    avg = float(vol.iloc[-lookback - 1 : -1].mean())
    ratio = last / avg if avg > 0 else 1.0

    if ratio >= 1.5:
        state = "ELEVE"
        note = f"Volume élevé ({ratio:.2f}× la moyenne) → mouvement plus crédible"
        votes = 1
    elif ratio <= 0.6:
        state = "FAIBLE"
        note = f"Volume faible ({ratio:.2f}×) → risque de faux signal / drift"
        votes = -1
    else:
        state = "NORMAL"
        note = f"Volume normal ({ratio:.2f}× la moyenne)"
        votes = 0

    return {
        "ratio": round(ratio, 2),
        "state": state,
        "note": note,
        "votes": votes,
        "last": int(last),
        "avg": round(avg, 1),
    }
