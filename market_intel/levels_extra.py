"""
Niveaux avancés :
- Fibonacci (retracements du dernier swing majeur)
- Pivots journaliers classiques (P, S1/S2, R1/R2)
- Niveaux psychologiques (00 / 50)
"""

from __future__ import annotations

from .structure import SwingPoint


def fibonacci_retracement(swings: list[SwingPoint], price: float, atr: float) -> dict:
    highs = [s for s in swings if s.kind == "high"]
    lows = [s for s in swings if s.kind == "low"]
    if len(highs) < 1 or len(lows) < 1:
        return {
            "trend_leg": None,
            "levels": {},
            "nearest": None,
            "nearest_ratio": None,
            "at_level": False,
            "note": "Swing insuffisant pour Fibonacci",
            "votes": 0,
        }

    last_high = highs[-1]
    last_low = lows[-1]

    # Jambe dominante = le swing le plus récent définit le sens
    if last_high.index > last_low.index:
        # dernière impulsion haussière : high après low
        start, end = last_low.price, last_high.price
        trend_leg = "UP"
    else:
        start, end = last_high.price, last_low.price
        trend_leg = "DOWN"

    diff = end - start
    if abs(diff) < 1e-9:
        return {
            "trend_leg": trend_leg,
            "levels": {},
            "nearest": None,
            "nearest_ratio": None,
            "at_level": False,
            "note": "Jambe Fibonacci trop petite",
            "votes": 0,
        }

    ratios = (0.236, 0.382, 0.5, 0.618, 0.786)
    levels = {}
    for r in ratios:
        # Retracement depuis la fin de la jambe
        if trend_leg == "UP":
            levels[str(r)] = round(end - diff * r, 5)
        else:
            levels[str(r)] = round(end - diff * r, 5)  # end < start en DOWN, diff négatif

    # Distance au niveau le plus proche
    nearest_ratio = min(levels, key=lambda k: abs(levels[k] - price))
    nearest = levels[nearest_ratio]
    dist = abs(nearest - price)
    zone = max(atr * 0.25, 0.00012)
    at_level = dist <= zone

    votes = 0
    note = f"Fib jambe {trend_leg} | plus proche {nearest_ratio} @ {nearest}"
    if at_level:
        # En tendance UP, rebond sur 0.5/0.618 = bullish ; en DOWN = bearish
        if trend_leg == "UP" and nearest_ratio in ("0.5", "0.618", "0.382"):
            votes = 2
            note += " → zone de rebond haussière potentielle"
        elif trend_leg == "DOWN" and nearest_ratio in ("0.5", "0.618", "0.382"):
            votes = -2
            note += " → zone de rejet baissier potentielle"
        else:
            note += " → niveau Fib proche (confluence légère)"
            votes = 1 if trend_leg == "UP" else -1
    else:
        note += f" (distance {dist / 0.0001:.1f} pips)"

    return {
        "trend_leg": trend_leg,
        "levels": levels,
        "nearest": nearest,
        "nearest_ratio": float(nearest_ratio),
        "at_level": at_level,
        "note": note,
        "votes": votes,
    }


def daily_pivots(df_h1_or_d1: dict | None = None, day_high: float = 0, day_low: float = 0, day_close: float = 0) -> dict:
    """Pivots classiques à partir du high/low/close de la veille (ou journée précédente)."""
    if day_high <= 0 or day_low <= 0:
        return {
            "P": None,
            "R1": None,
            "R2": None,
            "S1": None,
            "S2": None,
            "nearest": None,
            "at_level": False,
            "note": "Données journalières insuffisantes pour pivots",
            "votes": 0,
        }

    p = (day_high + day_low + day_close) / 3
    r1 = 2 * p - day_low
    s1 = 2 * p - day_high
    r2 = p + (day_high - day_low)
    s2 = p - (day_high - day_low)

    levels = {
        "P": round(p, 5),
        "R1": round(r1, 5),
        "R2": round(r2, 5),
        "S1": round(s1, 5),
        "S2": round(s2, 5),
    }
    return levels


def score_pivots(levels: dict, price: float, atr: float) -> dict:
    if not levels or levels.get("P") is None:
        return {
            "levels": levels or {},
            "nearest_name": None,
            "nearest": None,
            "at_level": False,
            "note": "Pivots indisponibles",
            "votes": 0,
        }

    named = {k: v for k, v in levels.items() if isinstance(v, (int, float))}
    nearest_name = min(named, key=lambda k: abs(named[k] - price))
    nearest = named[nearest_name]
    zone = max(atr * 0.3, 0.00015)
    at_level = abs(price - nearest) <= zone

    votes = 0
    note = f"Pivot le plus proche : {nearest_name}={nearest}"
    if at_level:
        if nearest_name in ("S1", "S2"):
            votes = 1
            note += " → réaction haussière possible sur support pivot"
        elif nearest_name in ("R1", "R2"):
            votes = -1
            note += " → réaction baissière possible sous résistance pivot"
        else:
            note += " → pivot central (souvent zone d'équilibre / WAIT)"
    else:
        note += f" (distance {(abs(price - nearest) / 0.0001):.1f} pips)"

    return {
        "levels": named,
        "nearest_name": nearest_name,
        "nearest": nearest,
        "at_level": at_level,
        "note": note,
        "votes": votes,
    }


def psychological_levels(price: float, atr: float, step: float = 0.0050) -> dict:
    """
    Niveaux ronds EURUSD : x.xx00 et x.xx50 (ex: 1.0900, 1.0950, 1.1000).
    """
    # Arrondi au pas 50 pips (0.0050) et aussi aux 00 (0.0100)
    base_50 = round(price / 0.005) * 0.005
    candidates = [
        round(base_50 - 0.005, 5),
        round(base_50, 5),
        round(base_50 + 0.005, 5),
        round(round(price, 2), 5),  # niveau .xx00 approximatif
    ]
    # Forcer aussi les .0000 / .0050 propres
    big = round(price, 2)
    candidates.extend([round(big - 0.01, 5), round(big, 5), round(big + 0.01, 5)])
    candidates = sorted(set(candidates))

    nearest = min(candidates, key=lambda x: abs(x - price))
    zone = max(atr * 0.2, 0.0001)
    at_level = abs(price - nearest) <= zone

    votes = 0
    note = f"Niveau psycho le plus proche : {nearest:.5f}"
    if at_level:
        # Au-dessus d'un round = plutôt bullish continuation légère ; en dessous bearish
        if price >= nearest:
            votes = 1
            note += " — prix accroché au round (possible support psychologique)"
        else:
            votes = -1
            note += " — prix sous le round (possible résistance psychologique)"
    else:
        note += f" (distance {abs(price - nearest) / 0.0001:.1f} pips)"

    return {
        "nearest": nearest,
        "candidates": candidates,
        "at_level": at_level,
        "note": note,
        "votes": votes,
    }
