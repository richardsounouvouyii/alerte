"""
Volume Profile approximatif (POC / VAH / VAL) à partir de OHLC + tick_volume.

Ce n'est pas un VP boursier tick-by-tick, mais une approximation utile en Forex MT5.
"""

from __future__ import annotations

import numpy as np
import pandas as pd


def volume_profile(df: pd.DataFrame, bins: int = 40, value_area: float = 0.7) -> dict:
    if len(df) < 30 or "tick_volume" not in df.columns:
        return {
            "poc": None,
            "vah": None,
            "val": None,
            "note": "Volume profile indisponible",
            "votes": 0,
            "at_poc": False,
        }

    price = float(df["close"].iloc[-1])
    lows = df["low"].astype(float).values
    highs = df["high"].astype(float).values
    vols = df["tick_volume"].astype(float).values
    typical = (highs + lows + df["close"].astype(float).values) / 3

    p_min, p_max = float(np.min(lows)), float(np.max(highs))
    if p_max <= p_min:
        return {"poc": None, "vah": None, "val": None, "note": "Range nul", "votes": 0, "at_poc": False}

    edges = np.linspace(p_min, p_max, bins + 1)
    hist = np.zeros(bins)
    for t, v in zip(typical, vols):
        idx = min(int((t - p_min) / (p_max - p_min) * bins), bins - 1)
        hist[idx] += v

    poc_idx = int(np.argmax(hist))
    poc = float((edges[poc_idx] + edges[poc_idx + 1]) / 2)

    # Value Area : élargir autour du POC jusqu'à ~70% du volume
    total = hist.sum() or 1.0
    lo_i = hi_i = poc_idx
    covered = hist[poc_idx]
    while covered / total < value_area and (lo_i > 0 or hi_i < bins - 1):
        left = hist[lo_i - 1] if lo_i > 0 else -1
        right = hist[hi_i + 1] if hi_i < bins - 1 else -1
        if right >= left and hi_i < bins - 1:
            hi_i += 1
            covered += hist[hi_i]
        elif lo_i > 0:
            lo_i -= 1
            covered += hist[lo_i]
        else:
            break

    val = float(edges[lo_i])
    vah = float(edges[hi_i + 1])
    atr = float(df["atr"].iloc[-1]) if "atr" in df.columns else (p_max - p_min) * 0.02
    zone = max(atr * 0.25, 0.00012)

    votes = 0
    at_poc = abs(price - poc) <= zone
    if at_poc:
        note = f"Prix sur POC {poc:.5f} (aimant de volume) — souvent réaction"
        votes = 0
    elif price > vah:
        note = f"Prix au-dessus VAH {vah:.5f} (au-dessus value area) — extension haussière / risque rejet"
        votes = 1
    elif price < val:
        note = f"Prix sous VAL {val:.5f} (sous value area) — extension baissière / risque rebond"
        votes = -1
    else:
        note = f"Prix dans value area [{val:.5f} – {vah:.5f}], POC={poc:.5f}"
        votes = 0

    return {
        "poc": round(poc, 5),
        "vah": round(vah, 5),
        "val": round(val, 5),
        "at_poc": at_poc,
        "note": note,
        "votes": votes,
    }
