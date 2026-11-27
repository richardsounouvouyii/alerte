"""
Analyse structurelle du prix :
- pivots (swing high / swing low)
- théorie de Dow (HH/HL vs LH/LL)
- supports & résistances
- momentum de structure (évolution récente)
"""

from __future__ import annotations

from dataclasses import dataclass

import pandas as pd


@dataclass
class SwingPoint:
    index: int
    time: object
    price: float
    kind: str  # "high" | "low"


def find_swings(df: pd.DataFrame, left: int = 3, right: int = 3) -> list[SwingPoint]:
    """Détecte les pivots locaux (méthode classique fractal / swing)."""
    highs = df["high"].values
    lows = df["low"].values
    times = df["time"].values
    swings: list[SwingPoint] = []

    for i in range(left, len(df) - right):
        window_h = highs[i - left : i + right + 1]
        window_l = lows[i - left : i + right + 1]
        if highs[i] == window_h.max() and list(window_h).count(highs[i]) == 1:
            swings.append(SwingPoint(i, times[i], float(highs[i]), "high"))
        if lows[i] == window_l.min() and list(window_l).count(lows[i]) == 1:
            swings.append(SwingPoint(i, times[i], float(lows[i]), "low"))
    return swings


def dow_trend(swings: list[SwingPoint], lookback: int = 6) -> dict:
    """
    Théorie de Dow (simplifiée mais exploitable) :
    - Hausse : Higher Highs + Higher Lows
    - Baisse : Lower Highs + Lower Lows
    - Range  : structure mixte / indécise
    """
    recent = swings[-lookback:] if len(swings) >= lookback else swings
    highs = [s for s in recent if s.kind == "high"]
    lows = [s for s in recent if s.kind == "low"]

    hh = hl = lh = ll = False
    detail = []

    if len(highs) >= 2:
        if highs[-1].price > highs[-2].price:
            hh = True
            detail.append(f"Higher High ({highs[-2].price:.5f} → {highs[-1].price:.5f})")
        else:
            lh = True
            detail.append(f"Lower High ({highs[-2].price:.5f} → {highs[-1].price:.5f})")

    if len(lows) >= 2:
        if lows[-1].price > lows[-2].price:
            hl = True
            detail.append(f"Higher Low ({lows[-2].price:.5f} → {lows[-1].price:.5f})")
        else:
            ll = True
            detail.append(f"Lower Low ({lows[-2].price:.5f} → {lows[-1].price:.5f})")

    if hh and hl:
        bias = "UP"
        label = "Tendance haussière Dow (HH + HL)"
    elif lh and ll:
        bias = "DOWN"
        label = "Tendance baissière Dow (LH + LL)"
    elif hh or hl:
        bias = "UP_WEAK"
        label = "Hausse incomplete Dow (structure partielle)"
    elif lh or ll:
        bias = "DOWN_WEAK"
        label = "Baisse incomplete Dow (structure partielle)"
    else:
        bias = "RANGE"
        label = "Pas de structure Dow claire (range / transition)"

    return {
        "bias": bias,
        "label": label,
        "details": detail,
        "last_swing_high": highs[-1].price if highs else None,
        "last_swing_low": lows[-1].price if lows else None,
        "swing_count": len(recent),
    }


def support_resistance(
    swings: list[SwingPoint],
    price: float,
    atr_value: float,
    max_levels: int = 4,
) -> dict:
    """
    Construit des niveaux S/R à partir des swings.
    Regroupe les prix proches (tolérance ≈ 0.5 ATR) pour éviter le bruit.
    """
    if not swings or atr_value <= 0:
        return {
            "supports": [],
            "resistances": [],
            "nearest_support": None,
            "nearest_resistance": None,
            "dist_support_pips": None,
            "dist_resistance_pips": None,
            "at_support": False,
            "at_resistance": False,
        }

    tol = max(atr_value * 0.5, 0.00015)
    supports_raw = sorted({s.price for s in swings if s.kind == "low" and s.price < price})
    resists_raw = sorted({s.price for s in swings if s.kind == "high" and s.price > price})

    def cluster(levels: list[float]) -> list[float]:
        if not levels:
            return []
        clusters: list[list[float]] = [[levels[0]]]
        for lvl in levels[1:]:
            if abs(lvl - clusters[-1][-1]) <= tol:
                clusters[-1].append(lvl)
            else:
                clusters.append([lvl])
        return [sum(c) / len(c) for c in clusters]

    supports = cluster(supports_raw)[-max_levels:]
    resistances = cluster(resists_raw)[:max_levels]

    nearest_support = supports[-1] if supports else None
    nearest_resistance = resistances[0] if resistances else None

    # 1 pip EURUSD ≈ 0.0001
    pip = 0.0001
    dist_s = (price - nearest_support) / pip if nearest_support is not None else None
    dist_r = (nearest_resistance - price) / pip if nearest_resistance is not None else None

    zone = max(atr_value * 0.35, 0.00012)
    at_support = nearest_support is not None and (price - nearest_support) <= zone
    at_resistance = nearest_resistance is not None and (nearest_resistance - price) <= zone

    return {
        "supports": [round(x, 5) for x in supports],
        "resistances": [round(x, 5) for x in resistances],
        "nearest_support": round(nearest_support, 5) if nearest_support is not None else None,
        "nearest_resistance": round(nearest_resistance, 5) if nearest_resistance is not None else None,
        "dist_support_pips": round(dist_s, 1) if dist_s is not None else None,
        "dist_resistance_pips": round(dist_r, 1) if dist_r is not None else None,
        "at_support": at_support,
        "at_resistance": at_resistance,
    }


def momentum_evolution(df: pd.DataFrame, windows: tuple[int, ...] = (6, 12, 24)) -> dict:
    """
    Compare l'évolution du prix sur plusieurs fenêtres (ex. 30min / 1h / 2h en M5).
    Sert à voir si la baisse/hausse s'accélère ou s'essouffle.
    """
    price = float(df["close"].iloc[-1])
    evo = {}
    for w in windows:
        if len(df) <= w:
            continue
        past = float(df["close"].iloc[-1 - w])
        change_pips = (price - past) / 0.0001
        evo[f"last_{w}_bars_pips"] = round(change_pips, 1)

    values = list(evo.values())
    if len(values) >= 2:
        if all(v < 0 for v in values):
            phase = "BAISSE_CONTINUE"
            note = "Baisse cohérente sur plusieurs fenêtres (pression vendeuse)"
        elif all(v > 0 for v in values):
            phase = "HAUSSE_CONTINUE"
            note = "Hausse cohérente sur plusieurs fenêtres (pression acheteuse)"
        elif values[0] > 0 and values[-1] < 0:
            phase = "REBOND_COURT"
            note = "Rebond court contre une tendance plus longue baissière"
        elif values[0] < 0 and values[-1] > 0:
            phase = "RETRAIT_COURT"
            note = "Retrait court contre une tendance plus longue haussière"
        else:
            phase = "MIXTE"
            note = "Évolution mixte : pas de momentum unilatéral"
    else:
        phase = "INSUFFISANT"
        note = "Historique insuffisant pour l'évolution multi-fenêtres"

    return {"phase": phase, "note": note, "windows_pips": evo}
