"""
Exécution d'ordres MT5 depuis le dashboard.

Par défaut dry_run=True → aucune requête order_send réelle.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import MetaTrader5 as mt5

from .config import SCORE_LIVE_MIN
from .whatsapp_brief import build_directional_points

MAGIC = 20260325
DEVIATION = 20
COMMENT = "alerte_dash"


def build_order_from_analysis(
    result: dict,
    *,
    volume: float | None = None,
    sl: float | None = None,
    tp: float | None = None,
    price: float | None = None,
) -> dict[str, Any]:
    """Construit le payload d'ordre à partir d'une analyse complète (+ overrides optionnels)."""
    brief = build_directional_points(result)
    plan = brief["plan_trade"]
    signal = result.get("signal", "WAIT")

    if signal == "WAIT" or not plan.get("ordre_type"):
        return {
            "allowed": False,
            "reason": "Signal WAIT — aucun ordre à envoyer",
            "signal": signal,
            "plan_trade": plan,
            "action_ligne": brief["action_ligne"],
        }

    news = result.get("news") or {}
    if news.get("blocking"):
        return {
            "allowed": False,
            "reason": f"News bloquante : {news.get('note', 'high impact')}",
            "signal": signal,
            "plan_trade": plan,
            "action_ligne": brief["action_ligne"],
        }

    ordre_type = plan["ordre_type"]
    out_volume = float(volume) if volume is not None else float(plan["lot"])
    out_price = float(price) if price is not None else plan["ordre_prix"]
    out_sl = float(sl) if sl is not None else plan["ordre_sl"]
    out_tp = float(tp) if tp is not None else plan["ordre_tp"]

    return {
        "allowed": True,
        "reason": "OK",
        "signal": signal,
        "symbole": result["symbole"],
        "ordre_type": ordre_type,
        "volume": out_volume,
        "price": out_price,
        "sl": out_sl,
        "tp": out_tp,
        "plan_trade": plan,
        "action_ligne": brief["action_ligne"],
        "score": result.get("score"),
        "overrides": {
            "volume": volume is not None,
            "sl": sl is not None,
            "tp": tp is not None,
            "price": price is not None,
        },
    }


def _filling_mode(info) -> int:
    """Choisit un mode de filling accepté par le symbole."""
    filling = info.filling_mode
    if filling & 1:  # FOK
        return mt5.ORDER_FILLING_FOK
    if filling & 2:  # IOC
        return mt5.ORDER_FILLING_IOC
    return mt5.ORDER_FILLING_RETURN


def preview_trade(
    result: dict,
    *,
    volume: float | None = None,
    sl: float | None = None,
    tp: float | None = None,
    price: float | None = None,
) -> dict[str, Any]:
    order = build_order_from_analysis(
        result, volume=volume, sl=sl, tp=tp, price=price
    )
    return {
        "dry_run": True,
        "sent": False,
        "ok": order.get("allowed", False),
        "order": order,
        "note": (
            f"[PREVIEW] {order.get('ordre_type')} {order.get('volume')} @ {order.get('price')}"
            if order.get("allowed")
            else order.get("reason", "non autorisé")
        ),
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }


def execute_trade(
    result: dict,
    dry_run: bool = True,
    *,
    volume: float | None = None,
    sl: float | None = None,
    tp: float | None = None,
    price: float | None = None,
) -> dict[str, Any]:
    """Envoie l'ordre issu de l'analyse. dry_run=True = simulation seule."""
    order = build_order_from_analysis(
        result, volume=volume, sl=sl, tp=tp, price=price
    )
    if not order.get("allowed"):
        return {
            "ok": False,
            "sent": False,
            "dry_run": dry_run,
            "note": order.get("reason", "Ordre non autorisé"),
            "order": order,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    if dry_run:
        return {
            "ok": True,
            "sent": False,
            "dry_run": True,
            "note": (
                f"Simu OK (papier) — {order['ordre_type']} {order['volume']} lot "
                f"@ {order['price']} (SL {order['sl']} / TP {order['tp']}) "
                f"— volontairement pas envoyé à MT5"
            ),
            "order": order,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    # Live réel : score plus strict que la suggestion
    score = result.get("score")
    abs_score = abs(float(score or 0))
    if abs_score < SCORE_LIVE_MIN:
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "note": (
                f"Live refusé — score |{score}| < seuil Live {SCORE_LIVE_MIN} "
                "(simulation encore possible)"
            ),
            "order": order,
            "live_score_min": SCORE_LIVE_MIN,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    news = result.get("news") or {}
    if news.get("blocking"):
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "note": news.get("note") or "Live refusé — news high impact proche",
            "order": order,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    symbol = order["symbole"]
    info = mt5.symbol_info(symbol)
    tick = mt5.symbol_info_tick(symbol)
    if info is None or tick is None:
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "note": "Symbole/tick illisible",
            "order": order,
        }

    ordre_type = order["ordre_type"]
    volume = float(order["volume"])
    sl = float(order["sl"]) if order["sl"] is not None else 0.0
    tp = float(order["tp"]) if order["tp"] is not None else 0.0
    filling = _filling_mode(info)

    if ordre_type == "BUY_MARKET":
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": symbol,
            "volume": volume,
            "type": mt5.ORDER_TYPE_BUY,
            "price": tick.ask,
            "sl": sl,
            "tp": tp,
            "deviation": DEVIATION,
            "magic": MAGIC,
            "comment": COMMENT,
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": filling,
        }
    elif ordre_type == "SELL_MARKET":
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": symbol,
            "volume": volume,
            "type": mt5.ORDER_TYPE_SELL,
            "price": tick.bid,
            "sl": sl,
            "tp": tp,
            "deviation": DEVIATION,
            "magic": MAGIC,
            "comment": COMMENT,
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": filling,
        }
    elif ordre_type == "BUY_LIMIT":
        request = {
            "action": mt5.TRADE_ACTION_PENDING,
            "symbol": symbol,
            "volume": volume,
            "type": mt5.ORDER_TYPE_BUY_LIMIT,
            "price": float(order["price"]),
            "sl": sl,
            "tp": tp,
            "deviation": DEVIATION,
            "magic": MAGIC,
            "comment": COMMENT,
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": mt5.ORDER_FILLING_RETURN,
        }
    elif ordre_type == "SELL_LIMIT":
        request = {
            "action": mt5.TRADE_ACTION_PENDING,
            "symbol": symbol,
            "volume": volume,
            "type": mt5.ORDER_TYPE_SELL_LIMIT,
            "price": float(order["price"]),
            "sl": sl,
            "tp": tp,
            "deviation": DEVIATION,
            "magic": MAGIC,
            "comment": COMMENT,
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": mt5.ORDER_FILLING_RETURN,
        }
    else:
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "note": f"Type d'ordre inconnu: {ordre_type}",
            "order": order,
        }

    result_mt5 = mt5.order_send(request)
    if result_mt5 is None:
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "note": f"order_send None: {mt5.last_error()}",
            "order": order,
            "request": request,
        }

    ok = result_mt5.retcode == mt5.TRADE_RETCODE_DONE
    return {
        "ok": ok,
        "sent": True,
        "dry_run": False,
        "retcode": result_mt5.retcode,
        "deal": result_mt5.deal,
        "mt5_order": result_mt5.order,
        "price_filled": result_mt5.price,
        "note": result_mt5.comment,
        "order": order,
        "request": request,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }


def close_position(
    ticket: int,
    dry_run: bool = True,
    *,
    volume: float | None = None,
) -> dict[str, Any]:
    """Ferme une position (totale ou partielle). dry_run=True = simulation seule."""
    positions = mt5.positions_get(ticket=ticket)
    if not positions:
        return {
            "ok": False,
            "sent": False,
            "dry_run": dry_run,
            "note": f"Position #{ticket} introuvable",
            "ticket": ticket,
        }

    pos = positions[0]
    info = mt5.symbol_info(pos.symbol)
    step = float(getattr(info, "volume_step", 0.01) or 0.01) if info else 0.01
    vmin = float(getattr(info, "volume_min", 0.01) or 0.01) if info else 0.01
    open_vol = float(pos.volume)

    if volume is None:
        close_vol = open_vol
    else:
        # arrondi au step, borné
        raw = float(volume)
        close_vol = round(round(raw / step) * step, 2)
        close_vol = max(vmin, min(open_vol, close_vol))
        # garder au moins vmin sur la position restante si partial
        if close_vol < open_vol and (open_vol - close_vol) < vmin - 1e-9:
            close_vol = open_vol  # trop petit reste → ferme tout

    partial = close_vol + 1e-9 < open_vol
    side = "BUY" if pos.type == mt5.POSITION_TYPE_BUY else "SELL"
    label = "partielle" if partial else "totale"

    if dry_run:
        return {
            "ok": True,
            "sent": False,
            "dry_run": True,
            "partial": partial,
            "note": (
                f"[DRY_RUN] Fermeture {label} #{ticket} {pos.symbol} {side} "
                f"{close_vol} / {open_vol} lot non envoyée"
            ),
            "ticket": ticket,
            "symbol": pos.symbol,
            "volume": close_vol,
            "volume_open": open_vol,
            "volume_remain": round(open_vol - close_vol, 2) if partial else 0.0,
            "profit": pos.profit,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    tick = mt5.symbol_info_tick(pos.symbol)
    if tick is None or info is None:
        return {"ok": False, "sent": False, "dry_run": False, "note": "Tick/info illisible", "ticket": ticket}

    is_buy = pos.type == mt5.POSITION_TYPE_BUY
    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": pos.symbol,
        "volume": close_vol,
        "type": mt5.ORDER_TYPE_SELL if is_buy else mt5.ORDER_TYPE_BUY,
        "position": ticket,
        "price": tick.bid if is_buy else tick.ask,
        "deviation": DEVIATION,
        "magic": MAGIC,
        "comment": "alerte_partial" if partial else "alerte_close",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": _filling_mode(info),
    }
    result_mt5 = mt5.order_send(request)
    if result_mt5 is None:
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "partial": partial,
            "note": f"order_send None: {mt5.last_error()}",
            "ticket": ticket,
        }

    ok = result_mt5.retcode == mt5.TRADE_RETCODE_DONE
    return {
        "ok": ok,
        "sent": True,
        "dry_run": False,
        "partial": partial,
        "retcode": result_mt5.retcode,
        "deal": result_mt5.deal,
        "note": result_mt5.comment,
        "ticket": ticket,
        "volume": close_vol,
        "volume_open": open_vol,
        "price_filled": result_mt5.price,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }


def modify_position(
    ticket: int,
    *,
    sl: float | None = None,
    tp: float | None = None,
    dry_run: bool = True,
) -> dict[str, Any]:
    """Modifie SL/TP d'une position. dry_run=True = simulation seule."""
    positions = mt5.positions_get(ticket=ticket)
    if not positions:
        return {
            "ok": False,
            "sent": False,
            "dry_run": dry_run,
            "note": f"Position #{ticket} introuvable",
            "ticket": ticket,
        }

    pos = positions[0]
    new_sl = float(sl) if sl is not None else float(pos.sl or 0)
    new_tp = float(tp) if tp is not None else float(pos.tp or 0)

    if dry_run:
        return {
            "ok": True,
            "sent": False,
            "dry_run": True,
            "note": (
                f"[DRY_RUN] Modify #{ticket} SL {new_sl or '—'} / TP {new_tp or '—'} non envoyé"
            ),
            "ticket": ticket,
            "sl": new_sl or None,
            "tp": new_tp or None,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    request = {
        "action": mt5.TRADE_ACTION_SLTP,
        "symbol": pos.symbol,
        "position": ticket,
        "sl": new_sl,
        "tp": new_tp,
    }
    result_mt5 = mt5.order_send(request)
    if result_mt5 is None:
        return {
            "ok": False,
            "sent": False,
            "dry_run": False,
            "note": f"order_send None: {mt5.last_error()}",
            "ticket": ticket,
        }

    ok = result_mt5.retcode == mt5.TRADE_RETCODE_DONE
    return {
        "ok": ok,
        "sent": True,
        "dry_run": False,
        "retcode": result_mt5.retcode,
        "note": result_mt5.comment,
        "ticket": ticket,
        "sl": new_sl or None,
        "tp": new_tp or None,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }
