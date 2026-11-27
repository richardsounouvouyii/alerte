"""
Concepts SMC complémentaires :
- Fair Value Gap (FVG / imbalance)
- Order Block simplifié (dernière bougie opposée avant impulsion)
"""

from __future__ import annotations

import pandas as pd


def detect_fvg(df: pd.DataFrame, lookback: int = 40) -> dict:
    """
    FVG haussier : low[i] > high[i-2]
    FVG baissier : high[i] < low[i-2]
    On garde le gap le plus récent encore "ouvert" (prix n'a pas totalement comblé).
    """
    if len(df) < 5:
        return {"type": "NONE", "zone": None, "note": "Pas de FVG", "votes": 0, "filled": None}

    start = max(2, len(df) - lookback)
    bullish = None
    bearish = None

    for i in range(start, len(df)):
        hi_2 = float(df["high"].iloc[i - 2])
        lo_2 = float(df["low"].iloc[i - 2])
        hi = float(df["high"].iloc[i])
        lo = float(df["low"].iloc[i])
        if lo > hi_2:
            bullish = {"top": lo, "bottom": hi_2, "index": i}
        if hi < lo_2:
            bearish = {"top": lo_2, "bottom": hi, "index": i}

    price = float(df["close"].iloc[-1])
    typ = "NONE"
    zone = None
    votes = 0
    note = "Aucun FVG récent pertinent"
    filled = None

    # Priorité au plus récent
    candidates = []
    if bullish:
        candidates.append(("BULLISH", bullish))
    if bearish:
        candidates.append(("BEARISH", bearish))
    if candidates:
        candidates.sort(key=lambda x: x[1]["index"])
        typ, zone_raw = candidates[-1]
        zone = {
            "top": round(zone_raw["top"], 5),
            "bottom": round(zone_raw["bottom"], 5),
        }
        top, bottom = zone["top"], zone["bottom"]
        if typ == "BULLISH":
            filled = price < bottom
            in_zone = bottom <= price <= top
            if in_zone and not filled:
                votes = 2
                note = f"Prix dans FVG haussier [{bottom} – {top}] → zone de demande potentielle"
            elif not filled and price > top:
                votes = 1
                note = f"FVG haussier laissé ouvert au-dessus [{bottom} – {top}]"
            else:
                note = f"FVG haussier comblé / moins pertinent [{bottom} – {top}]"
                votes = 0
        else:
            filled = price > top
            in_zone = bottom <= price <= top
            if in_zone and not filled:
                votes = -2
                note = f"Prix dans FVG baissier [{bottom} – {top}] → zone d'offre potentielle"
            elif not filled and price < bottom:
                votes = -1
                note = f"FVG baissier laissé ouvert en dessous [{bottom} – {top}]"
            else:
                note = f"FVG baissier comblé / moins pertinent [{bottom} – {top}]"
                votes = 0

    return {"type": typ, "zone": zone, "note": note, "votes": votes, "filled": filled}


def detect_order_block(df: pd.DataFrame, lookback: int = 30) -> dict:
    """
    Order block simplifié :
    - Bullish OB : dernière bougie baissière avant une forte bougie haussière
    - Bearish OB : dernière bougie haussière avant une forte bougie baissière
    """
    if len(df) < 10:
        return {"type": "NONE", "zone": None, "note": "Pas d'order block", "votes": 0}

    atr = float(df["atr"].iloc[-1]) if "atr" in df.columns else float((df["high"] - df["low"]).tail(14).mean())
    impulse = max(atr * 1.2, 0.0002)
    price = float(df["close"].iloc[-1])

    bull = None
    bear = None
    start = max(1, len(df) - lookback)

    for i in range(start, len(df)):
        o = float(df["open"].iloc[i])
        c = float(df["close"].iloc[i])
        move = c - o
        prev_o = float(df["open"].iloc[i - 1])
        prev_c = float(df["close"].iloc[i - 1])
        prev_h = float(df["high"].iloc[i - 1])
        prev_l = float(df["low"].iloc[i - 1])

        if move >= impulse and prev_c < prev_o:
            bull = {"top": prev_h, "bottom": prev_l, "index": i - 1}
        if move <= -impulse and prev_c > prev_o:
            bear = {"top": prev_h, "bottom": prev_l, "index": i - 1}

    typ = "NONE"
    zone = None
    votes = 0
    note = "Pas d'order block récent clair"

    chosen = None
    if bull and bear:
        chosen = ("BULLISH", bull) if bull["index"] > bear["index"] else ("BEARISH", bear)
    elif bull:
        chosen = ("BULLISH", bull)
    elif bear:
        chosen = ("BEARISH", bear)

    if chosen:
        typ, z = chosen
        zone = {"top": round(z["top"], 5), "bottom": round(z["bottom"], 5)}
        top, bottom = zone["top"], zone["bottom"]
        in_zone = bottom <= price <= top
        if typ == "BULLISH":
            if in_zone:
                votes = 2
                note = f"Prix dans bullish order block [{bottom} – {top}]"
            elif price > top:
                votes = 1
                note = f"Bullish OB respecté sous le prix [{bottom} – {top}]"
            else:
                note = f"Bullish OB cassé [{bottom} – {top}]"
        else:
            if in_zone:
                votes = -2
                note = f"Prix dans bearish order block [{bottom} – {top}]"
            elif price < bottom:
                votes = -1
                note = f"Bearish OB respecté au-dessus du prix [{bottom} – {top}]"
            else:
                note = f"Bearish OB cassé [{bottom} – {top}]"

    return {"type": typ, "zone": zone, "note": note, "votes": votes}
