"""Suggestions confiantes + évaluation paper-trade (TP/SL touchés)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import MetaTrader5 as mt5

from .config import SCORE_LIVE_MIN
from .whatsapp_brief import build_directional_points

SCORE_CONFIDENT = 11


def _spread_pips(symbol: str) -> float | None:
    tick = mt5.symbol_info_tick(symbol)
    if tick is None:
        return None
    return round((float(tick.ask) - float(tick.bid)) * 10000, 1)


def build_suggestion(result: dict) -> dict[str, Any]:
    """Construit une suggestion affichable (ou active=False)."""
    brief = build_directional_points(result)
    plan = brief["plan_trade"]
    signal = result.get("signal", "WAIT")
    score = result.get("score")
    symbol = result.get("symbole")
    abs_score = abs(float(score or 0))
    active = (
        signal in ("BUY", "SELL")
        and abs_score >= SCORE_CONFIDENT
        and bool(plan.get("ordre_type"))
    )

    acc = mt5.account_info()
    balance = float(acc.balance) if acc else None
    currency = acc.currency if acc else "USD"

    wait_reasons = list(result.get("wait_reasons") or [])
    live_ready = bool(result.get("live_ready")) or (
        signal in ("BUY", "SELL") and abs_score >= SCORE_LIVE_MIN
    )

    payload: dict[str, Any] = {
        "active": active,
        "action": signal if signal in ("BUY", "SELL") else "WAIT",
        "score": score,
        "symbole": symbol,
        "summary": result.get("summary"),
        "action_ligne": brief.get("action_ligne"),
        "plan_trade": plan,
        "balance": balance,
        "currency": currency,
        "spread_pips": _spread_pips(symbol) if symbol else None,
        "confidence": abs_score,
        "wait_reasons": wait_reasons,
        "live_ready": live_ready,
        "live_score_min": SCORE_LIVE_MIN,
        "news": result.get("news"),
        "timestamp_utc": result.get("timestamp_utc")
        or datetime.now(timezone.utc).isoformat(),
        "reason": None,
    }

    if not active:
        if signal == "WAIT" or not plan.get("ordre_type"):
            payload["reason"] = wait_reasons[0] if wait_reasons else "Pas de setup BUY/SELL assez clair"
        elif abs_score < SCORE_CONFIDENT:
            payload["reason"] = f"Score trop faible (|{score}| < {SCORE_CONFIDENT})"
            wait_reasons.append(payload["reason"])
            payload["wait_reasons"] = wait_reasons
        else:
            payload["reason"] = "Setup non éligible"
        return payload

    if live_ready:
        payload["reason"] = "Setup confiant — éligible Live (score ≥ seuil)"
    else:
        payload["reason"] = (
            f"Setup OK pour simuler — Live exige |score| ≥ {SCORE_LIVE_MIN} "
            f"(actuel |{score}|)"
        )
        wait_reasons.append(payload["reason"])
        payload["wait_reasons"] = wait_reasons
    payload["ticket"] = {
        "ordre_type": plan["ordre_type"],
        "volume": plan["lot"],
        "price": plan["ordre_prix"],
        "sl": plan["ordre_sl"],
        "tp": plan["ordre_tp"],
        "risk_percent": plan.get("risk_percent"),
        "risk_amount": plan.get("risk_amount"),
        "loss_if_sl": plan.get("loss_if_sl"),
        "currency": plan.get("currency") or currency,
    }
    return payload


def evaluate_suggestion(
    *,
    side: str,
    entry: float,
    sl: float,
    tp: float,
    opened_at: datetime,
    volume: float = 0.01,
    symbol: str | None = None,
) -> dict[str, Any]:
    """
    Parcourt les bougies M5 depuis opened_at.
    Premier touché gagne : TP → win, SL → loss, sinon open.
    """
    side = side.upper()
    if side not in ("BUY", "SELL"):
        return {"ok": False, "status": "error", "note": "side invalide"}

    info_symbol = symbol
    if not info_symbol:
        for name in ("EURUSDm", "EURUSD"):
            if mt5.symbol_info(name):
                info_symbol = name
                break
    if not info_symbol:
        return {"ok": False, "status": "error", "note": "symbole introuvable"}

    now = datetime.now()
    rates = mt5.copy_rates_range(info_symbol, mt5.TIMEFRAME_M5, opened_at, now)
    if rates is None or len(rates) == 0:
        return {
            "ok": True,
            "status": "pending",
            "note": "Pas encore assez de bougies pour juger",
            "bars": 0,
        }

    hit = None
    hit_time = None
    hit_price = None
    for r in rates:
        high = float(r["high"])
        low = float(r["low"])
        t = datetime.fromtimestamp(int(r["time"]))

        if side == "BUY":
            sl_hit = low <= sl
            tp_hit = high >= tp
            # si les deux dans la même bougie → pessimiste = SL d'abord
            if sl_hit and tp_hit:
                hit, hit_price = "sl", sl
            elif sl_hit:
                hit, hit_price = "sl", sl
            elif tp_hit:
                hit, hit_price = "tp", tp
        else:
            sl_hit = high >= sl
            tp_hit = low <= tp
            if sl_hit and tp_hit:
                hit, hit_price = "sl", sl
            elif sl_hit:
                hit, hit_price = "sl", sl
            elif tp_hit:
                hit, hit_price = "tp", tp

        if hit:
            hit_time = t.isoformat()
            break

    tick = mt5.symbol_info_tick(info_symbol)
    current = float(tick.bid if side == "SELL" else tick.ask) if tick else None

    pip_move_to_tp = abs(tp - entry) * 10000
    pip_move_to_sl = abs(entry - sl) * 10000
    # approx EURUSD : 10$ / pip / lot
    usd_per_pip = 10.0 * float(volume)

    if hit == "tp":
        pnl = round(pip_move_to_tp * usd_per_pip, 2)
        return {
            "ok": True,
            "status": "win",
            "hit": "tp",
            "hit_time": hit_time,
            "hit_price": hit_price,
            "pnl_est": pnl,
            "pips": round(pip_move_to_tp, 1),
            "bars": len(rates),
            "current": current,
            "note": f"TP touché — gain estimé +{pnl}",
        }
    if hit == "sl":
        pnl = round(-pip_move_to_sl * usd_per_pip, 2)
        return {
            "ok": True,
            "status": "loss",
            "hit": "sl",
            "hit_time": hit_time,
            "hit_price": hit_price,
            "pnl_est": pnl,
            "pips": round(-pip_move_to_sl, 1),
            "bars": len(rates),
            "current": current,
            "note": f"SL touché — perte estimée {pnl}",
        }

    # flottant paper
    if current is not None:
        move = (current - entry) if side == "BUY" else (entry - current)
        float_pips = round(move * 10000, 1)
        float_pnl = round(float_pips * usd_per_pip, 2)
    else:
        float_pips = None
        float_pnl = None

    return {
        "ok": True,
        "status": "open",
        "hit": None,
        "pnl_est": float_pnl,
        "pips": float_pips,
        "bars": len(rates),
        "current": current,
        "note": "Toujours ouverte (paper) — ni TP ni SL encore",
    }
