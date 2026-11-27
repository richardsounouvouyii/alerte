"""Figures de chandeliers japonais (confirmation locale)."""

from __future__ import annotations

import pandas as pd


def _body(o: float, c: float) -> float:
    return abs(c - o)


def _range(h: float, l: float) -> float:
    return max(h - l, 1e-9)


def detect_candlestick_patterns(df: pd.DataFrame) -> dict:
    if len(df) < 3:
        return {"pattern": "NONE", "bias": "NEUTRE", "note": "Pas assez de bougies", "votes": 0}

    a, b, c = df.iloc[-3], df.iloc[-2], df.iloc[-1]
    o, h, l, cl = float(c["open"]), float(c["high"]), float(c["low"]), float(c["close"])
    body = _body(o, cl)
    rng = _range(h, l)
    upper = h - max(o, cl)
    lower = min(o, cl) - l

    pattern = "NONE"
    bias = "NEUTRE"
    votes = 0
    note = "Pas de figure chandelier dominante"

    # Pin bar / hammer / shooting star
    if lower >= body * 2 and upper <= body * 0.5 and body / rng < 0.35:
        pattern = "PIN_BAR_BULLISH"
        bias = "BULLISH"
        votes = 2
        note = "Pin bar haussier (mèche basse longue) → rejet des bas"
    elif upper >= body * 2 and lower <= body * 0.5 and body / rng < 0.35:
        pattern = "PIN_BAR_BEARISH"
        bias = "BEARISH"
        votes = -2
        note = "Pin bar baissier (mèche haute longue) → rejet des hauts"

    # Engulfing
    prev_o, prev_c = float(b["open"]), float(b["close"])
    prev_body = _body(prev_o, prev_c)
    if cl > o and prev_c < prev_o and cl >= prev_o and o <= prev_c and body > prev_body:
        pattern = "ENGULFING_BULLISH"
        bias = "BULLISH"
        votes = 2
        note = "Engulfing haussier → retournement court terme possible"
    elif cl < o and prev_c > prev_o and cl <= prev_o and o >= prev_c and body > prev_body:
        pattern = "ENGULFING_BEARISH"
        bias = "BEARISH"
        votes = -2
        note = "Engulfing baissier → retournement court terme possible"

    # Doji
    if body / rng < 0.1:
        pattern = "DOJI"
        bias = "NEUTRE"
        votes = 0
        note = "Doji → indécision, mieux vaut attendre confirmation"

    # Three candle simple momentum
    if (
        float(a["close"]) < float(a["open"])
        and float(b["close"]) < float(b["open"])
        and cl < o
        and pattern == "NONE"
    ):
        pattern = "THREE_BEARISH"
        bias = "BEARISH"
        votes = -1
        note = "3 bougies baissières consécutives → pression vendeuse"
    elif (
        float(a["close"]) > float(a["open"])
        and float(b["close"]) > float(b["open"])
        and cl > o
        and pattern == "NONE"
    ):
        pattern = "THREE_BULLISH"
        bias = "BULLISH"
        votes = 1
        note = "3 bougies haussières consécutives → pression acheteuse"

    return {"pattern": pattern, "bias": bias, "note": note, "votes": votes}
