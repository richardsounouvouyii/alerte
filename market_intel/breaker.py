"""
Breaker Block (SMC) :
Order Block cassé qui change de polarité (support → résistance ou inverse).
"""

from __future__ import annotations

import pandas as pd

from .smc_extra import detect_order_block


def detect_breaker_block(df: pd.DataFrame) -> dict:
    ob = detect_order_block(df, lookback=40)
    if ob.get("type") == "NONE" or not ob.get("zone"):
        return {
            "type": "NONE",
            "zone": None,
            "note": "Pas de breaker block clair",
            "votes": 0,
            "source_ob": ob.get("type"),
        }

    price = float(df["close"].iloc[-1])
    top = ob["zone"]["top"]
    bottom = ob["zone"]["bottom"]
    typ = ob["type"]

    # Bullish OB cassé par le bas → devient bearish breaker (résistance)
    if typ == "BULLISH" and price < bottom:
        return {
            "type": "BEARISH_BREAKER",
            "zone": ob["zone"],
            "note": f"Breaker baissier : bullish OB cassé [{bottom} – {top}] → zone de rejet",
            "votes": -2,
            "source_ob": typ,
        }
    # Bearish OB cassé par le haut → devient bullish breaker (support)
    if typ == "BEARISH" and price > top:
        return {
            "type": "BULLISH_BREAKER",
            "zone": ob["zone"],
            "note": f"Breaker haussier : bearish OB cassé [{bottom} – {top}] → zone de soutien",
            "votes": 2,
            "source_ob": typ,
        }

    # Prix de retour dans la zone après cassure = mitigation du breaker
    in_zone = bottom <= price <= top
    if in_zone and typ == "BULLISH":
        # pas encore cassé
        return {
            "type": "NONE",
            "zone": ob["zone"],
            "note": "OB haussier encore intact (pas un breaker)",
            "votes": 0,
            "source_ob": typ,
        }
    if in_zone and typ == "BEARISH":
        return {
            "type": "NONE",
            "zone": ob["zone"],
            "note": "OB baissier encore intact (pas un breaker)",
            "votes": 0,
            "source_ob": typ,
        }

    return {
        "type": "NONE",
        "zone": ob.get("zone"),
        "note": "Pas de breaker actif (OB non invalidé en polarité inverse)",
        "votes": 0,
        "source_ob": typ,
    }
