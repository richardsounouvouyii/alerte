"""
Proposition d'ordres limites (DRY_RUN par défaut).

- BUY_LIMIT près d'un support / VAL / discount
- SELL_LIMIT près d'une résistance / VAH / premium
"""

from __future__ import annotations

from datetime import datetime, timezone

import MetaTrader5 as mt5

SL_ATR_MULT = 1.5
TP_ATR_MULT = 2.5


def propose_limit_orders(result: dict) -> dict:
    from .config import compute_lot

    price = float(result["prix"])
    atr = float(result["timeframes"]["M5"]["atr"])
    signal = result["signal"]
    symbol = result["symbole"]
    sr = result["timeframes"]["M15"]["sr"]
    vp = result.get("volume_profile") or {}
    prem = result.get("premium_discount") or {}

    support = sr.get("nearest_support")
    resistance = sr.get("nearest_resistance")
    # Affiner avec VAL/VAH si dispo
    if vp.get("val") is not None and (support is None or abs(vp["val"] - price) < abs((support or price) - price)):
        support = vp["val"]
    if vp.get("vah") is not None and (resistance is None or abs(vp["vah"] - price) < abs((resistance or price) - price)):
        resistance = vp["vah"]

    proposals = []

    # BUY LIMIT si biais pas fortement SELL, et support sous le prix
    if support is not None and support < price and signal != "SELL":
        entry = round(support, 5)
        sl = round(entry - SL_ATR_MULT * atr, 5)
        tp = round(entry + TP_ATR_MULT * atr, 5)
        sizing = compute_lot(symbol, entry, sl, score=result.get("score"))
        if prem.get("zone") in ("DISCOUNT", "EQUILIBRIUM") or signal == "BUY":
            proposals.append(
                {
                    "type": "BUY_LIMIT",
                    "price": entry,
                    "sl": sl,
                    "tp": tp,
                    "lot": sizing["lot"],
                    "lot_note": sizing["note"],
                    "risk_amount": sizing.get("risk_amount"),
                    "reason": f"Limit achat sur support/VAL {entry} (discount/structure)",
                }
            )

    # SELL LIMIT si biais pas fortement BUY, et résistance au-dessus
    if resistance is not None and resistance > price and signal != "BUY":
        entry = round(resistance, 5)
        sl = round(entry + SL_ATR_MULT * atr, 5)
        tp = round(entry - TP_ATR_MULT * atr, 5)
        sizing = compute_lot(symbol, entry, sl, score=result.get("score"))
        if prem.get("zone") in ("PREMIUM", "EQUILIBRIUM") or signal == "SELL":
            proposals.append(
                {
                    "type": "SELL_LIMIT",
                    "price": entry,
                    "sl": sl,
                    "tp": tp,
                    "lot": sizing["lot"],
                    "lot_note": sizing["note"],
                    "risk_amount": sizing.get("risk_amount"),
                    "reason": f"Limit vente sous résistance/VAH {entry} (premium/structure)",
                }
            )

    # Si signal fort, prioriser la limite dans le sens du signal
    if signal == "SELL":
        proposals = [p for p in proposals if p["type"] == "SELL_LIMIT"] or proposals
    elif signal == "BUY":
        proposals = [p for p in proposals if p["type"] == "BUY_LIMIT"] or proposals

    return {
        "dry_run": True,
        "count": len(proposals),
        "proposals": proposals,
        "note": (
            f"{len(proposals)} ordre(s) limite proposé(s) — NON envoyés (DRY_RUN)"
            if proposals
            else "Aucune limite pertinente pour l'instant"
        ),
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }


def send_limit_order(symbol: str, proposal: dict, dry_run: bool = True) -> dict:
    """Envoie un vrai pending order MT5 si dry_run=False."""
    if dry_run:
        return {
            "ok": True,
            "dry_run": True,
            "sent": False,
            "note": f"[DRY_RUN] {proposal['type']} @ {proposal['price']} non envoyé",
            "proposal": proposal,
        }

    tick = mt5.symbol_info_tick(symbol)
    info = mt5.symbol_info(symbol)
    if tick is None or info is None:
        return {"ok": False, "note": "Symbole/tick illisible", "sent": False}

    order_type = (
        mt5.ORDER_TYPE_BUY_LIMIT
        if proposal["type"] == "BUY_LIMIT"
        else mt5.ORDER_TYPE_SELL_LIMIT
    )
    request = {
        "action": mt5.TRADE_ACTION_PENDING,
        "symbol": symbol,
        "volume": float(proposal["lot"]),
        "type": order_type,
        "price": float(proposal["price"]),
        "sl": float(proposal["sl"]),
        "tp": float(proposal["tp"]),
        "deviation": 20,
        "magic": 20260324,
        "comment": "limit_dry_off",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_RETURN,
    }
    result = mt5.order_send(request)
    if result is None:
        return {"ok": False, "sent": False, "note": f"order_send None: {mt5.last_error()}"}
    ok = result.retcode == mt5.TRADE_RETCODE_DONE
    return {
        "ok": ok,
        "sent": True,
        "dry_run": False,
        "retcode": result.retcode,
        "order": result.order,
        "note": result.comment,
        "proposal": proposal,
    }
