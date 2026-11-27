"""
Break of Structure (BOS) & Change of Character (CHoCH).

Concepts SMC / price action :
- BOS   : cassure dans le sens de la tendance (continuation)
- CHoCH : cassure contre la tendance (possible retournement)

On s'appuie sur les swings déjà détectés + le close actuel.
"""

from __future__ import annotations

from .structure import SwingPoint


def detect_bos_choch(
    swings: list[SwingPoint],
    price: float,
    prior_bias: str,
) -> dict:
    """
    prior_bias : biais Dow récent ("UP", "DOWN", "RANGE", ...).
    """
    highs = [s for s in swings if s.kind == "high"]
    lows = [s for s in swings if s.kind == "low"]

    last_high = highs[-1].price if highs else None
    last_low = lows[-1].price if lows else None
    prev_high = highs[-2].price if len(highs) >= 2 else None
    prev_low = lows[-2].price if len(lows) >= 2 else None

    event = "NONE"
    direction = "NEUTRE"
    level = None
    note = "Pas de BOS/CHoCH confirmé sur le dernier swing"
    votes = 0

    bullish_break = last_high is not None and price > last_high
    bearish_break = last_low is not None and price < last_low

    # Si le dernier swing n'est pas encore cassé, on regarde le précédent
    # (souvent le vrai niveau structurel).
    if not bullish_break and prev_high is not None and price > prev_high:
        bullish_break = True
        level = prev_high
    elif bullish_break:
        level = last_high

    if not bearish_break and prev_low is not None and price < prev_low:
        bearish_break = True
        level = prev_low
    elif bearish_break:
        level = last_low

    upish = prior_bias in ("UP", "UP_WEAK")
    downish = prior_bias in ("DOWN", "DOWN_WEAK")

    if bullish_break and not bearish_break:
        direction = "BULLISH"
        if downish:
            event = "CHoCH"
            note = (
                f"CHoCH haussier : cassure de {level:.5f} contre biais baissier "
                "→ possible retournement"
            )
            votes = 2
        else:
            event = "BOS"
            note = (
                f"BOS haussier : cassure de {level:.5f} dans le sens de la hausse "
                "→ continuation possible"
            )
            votes = 2 if upish else 1
    elif bearish_break and not bullish_break:
        direction = "BEARISH"
        if upish:
            event = "CHoCH"
            note = (
                f"CHoCH baissier : cassure de {level:.5f} contre biais haussier "
                "→ possible retournement"
            )
            votes = -2
        else:
            event = "BOS"
            note = (
                f"BOS baissier : cassure de {level:.5f} dans le sens de la baisse "
                "→ continuation possible"
            )
            votes = -2 if downish else -1
    elif bullish_break and bearish_break:
        event = "NOISE"
        note = "Cassures contradictoires (bruit) → on ignore"
        votes = 0
        direction = "NEUTRE"

    return {
        "event": event,
        "direction": direction,
        "level": round(level, 5) if level is not None else None,
        "last_swing_high": round(last_high, 5) if last_high is not None else None,
        "last_swing_low": round(last_low, 5) if last_low is not None else None,
        "note": note,
        "votes": votes,
    }
