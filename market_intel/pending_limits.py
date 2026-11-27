"""
Surveillance des ordres LIMIT Alerte encore en attente.

Annule (ou propose d'annuler en dry_run) si :
- trop vieux (scalp M5–M15)
- prix trop loin → fill improbable
- signal actuel opposé au sens de l'ordre
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import MetaTrader5 as mt5

from .execution import MAGIC

PIP = 0.0001
LIMIT_MAX_AGE_MIN = 45
LIMIT_MAX_AWAY_PIPS = 28
COMMENT_PREFIX = "alerte"


def _is_alerte_order(order) -> bool:
    magic = int(getattr(order, "magic", 0) or 0)
    comment = str(getattr(order, "comment", "") or "").lower()
    return magic == MAGIC or comment.startswith(COMMENT_PREFIX)


def _order_side(order) -> str | None:
    # MT5: BUY_LIMIT=2, SELL_LIMIT=3, BUY_STOP=4, SELL_STOP=5
    t = int(order.type)
    if t in (mt5.ORDER_TYPE_BUY_LIMIT, mt5.ORDER_TYPE_BUY_STOP, mt5.ORDER_TYPE_BUY):
        return "BUY"
    if t in (mt5.ORDER_TYPE_SELL_LIMIT, mt5.ORDER_TYPE_SELL_STOP, mt5.ORDER_TYPE_SELL):
        return "SELL"
    return None


def _away_pips(side: str, limit_price: float, bid: float, ask: float) -> float:
    """Distance « défavorable » : marché s'éloigne de la zone de fill."""
    if side == "BUY":
        # BUY_LIMIT fill si prix descend → éloigné si ask >> limit
        return max(0.0, (ask - limit_price) / PIP)
    # SELL_LIMIT fill si prix monte → éloigné si bid << limit
    return max(0.0, (limit_price - bid) / PIP)


def _cancel_order(ticket: int) -> dict[str, Any]:
    req = {"action": mt5.TRADE_ACTION_REMOVE, "order": int(ticket)}
    res = mt5.order_send(req)
    if res is None:
        return {"ok": False, "note": f"order_send None: {mt5.last_error()}"}
    ok = res.retcode == mt5.TRADE_RETCODE_DONE
    return {
        "ok": ok,
        "retcode": res.retcode,
        "note": res.comment or ("annulé" if ok else "échec annulation"),
    }


def audit_pending_limits(
    symbol: str,
    *,
    dry_run: bool = True,
    signal: str | None = None,
    max_age_min: float = LIMIT_MAX_AGE_MIN,
    max_away_pips: float = LIMIT_MAX_AWAY_PIPS,
) -> dict[str, Any]:
    """
    Scanne les pending Alerte sur `symbol`.
    dry_run=True → ne fait qu'évaluer ; False → annule vraiment.
    """
    orders = mt5.orders_get(symbol=symbol)
    tick = mt5.symbol_info_tick(symbol)
    now = datetime.now().timestamp()
    if orders is None:
        orders = []
    if tick is None:
        return {
            "ok": False,
            "dry_run": dry_run,
            "count": 0,
            "stale": 0,
            "cancelled": 0,
            "orders": [],
            "note": "Tick illisible",
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    bid = float(tick.bid)
    ask = float(tick.ask)
    rows: list[dict[str, Any]] = []
    stale_n = 0
    cancelled_n = 0

    for o in orders:
        if not _is_alerte_order(o):
            continue
        side = _order_side(o)
        if not side:
            continue
        limit_price = float(o.price_open)
        age_min = max(0.0, (now - float(o.time_setup)) / 60.0)
        away = round(_away_pips(side, limit_price, bid, ask), 1)
        reasons: list[str] = []
        if age_min >= max_age_min:
            reasons.append(f"âge {age_min:.0f} min ≥ {max_age_min:.0f} min")
        if away >= max_away_pips:
            reasons.append(f"marché à {away:.1f} p (≥ {max_away_pips:.0f} p)")
        if signal in ("BUY", "SELL") and signal != side:
            reasons.append(f"signal actuel {signal} ≠ {side}")

        stale = bool(reasons)
        if stale:
            stale_n += 1

        row: dict[str, Any] = {
            "ticket": int(o.ticket),
            "symbol": o.symbol,
            "side": side,
            "type": int(o.type),
            "price": limit_price,
            "sl": float(o.sl),
            "tp": float(o.tp),
            "volume": float(o.volume_current),
            "age_min": round(age_min, 1),
            "away_pips": away,
            "stale": stale,
            "reasons": reasons,
            "cancelled": False,
            "note": None,
        }

        if stale and not dry_run:
            out = _cancel_order(int(o.ticket))
            row["cancelled"] = bool(out.get("ok"))
            row["note"] = out.get("note")
            if out.get("ok"):
                cancelled_n += 1
        elif stale:
            row["note"] = "[DRY_RUN] serait annulé — " + " · ".join(reasons)
        else:
            row["note"] = "OK — encore valide"

        rows.append(row)

    note = (
        f"{len(rows)} limit(s) Alerte · {stale_n} périmé(s)"
        + (f" · {cancelled_n} annulé(s)" if not dry_run else " · dry_run")
    )
    return {
        "ok": True,
        "dry_run": dry_run,
        "count": len(rows),
        "stale": stale_n,
        "cancelled": cancelled_n,
        "orders": rows,
        "max_age_min": max_age_min,
        "max_away_pips": max_away_pips,
        "signal": signal,
        "note": note,
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }
