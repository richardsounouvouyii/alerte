"""
Gestion dynamique des positions ouvertes.

Règles (dans l'ordre de priorité) :
1) Breakeven : gain ≥ 10 pips → SL au BE (+1 pip)
2) Trailing : SL suit le prix à 8 pips derrière (seulement si ça améliore le SL)
3) Adverse : perte ≥ 8 pips → resserrer le SL pour perdre moins
4) TP+ : gain ≥ 15 pips → étendre le TP de +6 pips (gagner plus), 1 cran à la fois
5) Partial 50% TP : à mi-chemin du TP, fermer ~50% du volume (1 seule fois)

Jamais élargir le SL (augmenter le risque). dry_run=True par défaut.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import MetaTrader5 as mt5

from .audit import already_partial, clear_stale_partials as clear_stale, mark_partial
from .execution import close_position


def mt5_partial_from_history(ticket: int, lookback_days: int = 14) -> bool:
    """Multi-machine : un deal `alerte_partial` sur ce ticket = déjà partiel."""
    try:
        to_dt = datetime.now()
        from_dt = to_dt - timedelta(days=max(1, lookback_days))
        deals = mt5.history_deals_get(from_dt, to_dt)
        if not deals:
            return False
        for d in deals:
            pos_id = int(getattr(d, "position_id", 0) or 0)
            if pos_id != int(ticket):
                continue
            comment = str(getattr(d, "comment", "") or "").lower()
            if "alerte_partial" in comment:
                return True
    except Exception:
        return False
    return False

PIP = 0.0001

BREAKEVEN_TRIGGER_PIPS = 10.0
BREAKEVEN_LOCK_PIPS = 1.0
TRAIL_DISTANCE_PIPS = 8.0

ADVERSE_TRIGGER_PIPS = 8.0
ADVERSE_BUFFER_PIPS = 4.0  # laisse un peu d'air sous/au-dessus du prix

TP_EXTEND_TRIGGER_PIPS = 15.0
TP_EXTEND_PIPS = 6.0
TP_EXTEND_MAX_EXTRA_PIPS = 18.0  # ne pas étendre à l'infini vs entrée

# Partial close à ~50% du chemin vers le TP
PARTIAL_TP_RATIO = 0.50
PARTIAL_MIN_VOLUME = 0.02  # besoin de pouvoir laisser ≥ 0.01

MIN_SL_IMPROVE_PIPS = 0.5
MIN_TP_IMPROVE_PIPS = 0.5


def _positions(symbol: str) -> list:
    positions = mt5.positions_get(symbol=symbol)
    return list(positions) if positions else []


def _round_price(price: float, digits: int) -> float:
    return round(float(price), int(digits))


def _round_volume(vol: float, step: float = 0.01) -> float:
    if step <= 0:
        step = 0.01
    return round(round(vol / step) * step, 2)


def _better_sl(is_buy: bool, candidate: float, current_sl: float | None) -> bool:
    if current_sl is None or current_sl == 0:
        return True
    if is_buy:
        return candidate > current_sl + MIN_SL_IMPROVE_PIPS * PIP
    return candidate < current_sl - MIN_SL_IMPROVE_PIPS * PIP


def _better_tp(is_buy: bool, candidate: float, current_tp: float | None) -> bool:
    if current_tp is None or current_tp == 0:
        return True
    if is_buy:
        return candidate > current_tp + MIN_TP_IMPROVE_PIPS * PIP
    return candidate < current_tp - MIN_TP_IMPROVE_PIPS * PIP


def _partial_volume(open_vol: float, step: float = 0.01, vmin: float = 0.01) -> float | None:
    """Moitié arrondie, en laissant au moins vmin sur le runner."""
    if open_vol + 1e-9 < PARTIAL_MIN_VOLUME:
        return None
    half = _round_volume(open_vol / 2.0, step)
    half = max(vmin, half)
    remain = round(open_vol - half, 2)
    if remain + 1e-9 < vmin:
        return None
    if half + 1e-9 >= open_vol:
        return None
    return half


def _plan_for_position(
    pos,
    *,
    price: float,
    digits: int,
    volume_step: float = 0.01,
    volume_min: float = 0.01,
    signal: str | None = None,
    score: float | None = None,
    apply_partial: bool = True,
) -> dict[str, Any]:
    entry = float(pos.price_open)
    sl = float(pos.sl) if pos.sl else None
    tp = float(pos.tp) if pos.tp else None
    is_buy = pos.type == mt5.POSITION_TYPE_BUY
    side = "BUY" if is_buy else "SELL"
    # Arrondi anti-flottant (ex. 9.999999999 → 10.0)
    gain_pips = round(
        ((price - entry) / PIP) if is_buy else ((entry - price) / PIP),
        2,
    )
    open_vol = float(pos.volume)
    open_time = int(getattr(pos, "time", 0) or 0)

    new_sl = None
    new_tp = None
    partial_volume = None
    tp_progress = None
    reasons: list[str] = []
    kind = "hold"

    # --- Signal adverse fort → resserrer davantage ---
    signal_flip = False
    if signal in ("BUY", "SELL") and score is not None and abs(float(score)) >= 11:
        if (is_buy and signal == "SELL") or ((not is_buy) and signal == "BUY"):
            signal_flip = True

    # 1-2) Breakeven + trailing (uniquement en gain)
    if gain_pips >= BREAKEVEN_TRIGGER_PIPS:
        be = entry + BREAKEVEN_LOCK_PIPS * PIP if is_buy else entry - BREAKEVEN_LOCK_PIPS * PIP
        trail = (
            price - TRAIL_DISTANCE_PIPS * PIP if is_buy else price + TRAIL_DISTANCE_PIPS * PIP
        )
        candidate = max(be, trail) if is_buy else min(be, trail)
        # Ne jamais mettre le SL du mauvais côté du prix
        if is_buy:
            candidate = min(candidate, price - PIP)
        else:
            candidate = max(candidate, price + PIP)
        if _better_sl(is_buy, candidate, sl):
            new_sl = _round_price(candidate, digits)
            kind = "trail" if gain_pips > BREAKEVEN_TRIGGER_PIPS + 2 else "breakeven"
            reasons.append(
                f"{'Trailing' if kind == 'trail' else 'Breakeven'} : "
                f"gain {gain_pips:.1f} p → SL {new_sl}"
            )

    # 3) Adverse : perdre moins (ou signal retourné)
    adverse_needed = gain_pips <= -ADVERSE_TRIGGER_PIPS or signal_flip
    if adverse_needed and new_sl is None:
        if is_buy:
            tightened = price - ADVERSE_BUFFER_PIPS * PIP
            if signal_flip:
                tightened = max(tightened, entry - ADVERSE_BUFFER_PIPS * PIP)
            else:
                tightened = min(tightened, entry - PIP) if entry < price else tightened
            tightened = min(tightened, price - PIP)
        else:
            tightened = price + ADVERSE_BUFFER_PIPS * PIP
            if signal_flip:
                tightened = min(tightened, entry + ADVERSE_BUFFER_PIPS * PIP)
            else:
                tightened = max(tightened, entry + PIP) if entry > price else tightened
            tightened = max(tightened, price + PIP)

        if _better_sl(is_buy, tightened, sl):
            new_sl = _round_price(tightened, digits)
            kind = "adverse_signal" if signal_flip else "adverse"
            tag = "Signal retourné" if signal_flip else "Adverse"
            reasons.append(
                f"{tag} : gain {gain_pips:.1f} p → resserrer SL {new_sl} (perdre moins)"
            )

    # 4) TP+ : gagner plus si déjà bien parti
    if gain_pips >= TP_EXTEND_TRIGGER_PIPS and tp:
        reward0 = abs(tp - entry)
        if is_buy:
            extended = tp + TP_EXTEND_PIPS * PIP
            max_tp = entry + reward0 + TP_EXTEND_MAX_EXTRA_PIPS * PIP
            extended = min(extended, max_tp)
        else:
            extended = tp - TP_EXTEND_PIPS * PIP
            min_tp = entry - reward0 - TP_EXTEND_MAX_EXTRA_PIPS * PIP
            extended = max(extended, min_tp)

        if _better_tp(is_buy, extended, tp):
            new_tp = _round_price(extended, digits)
            if kind == "hold":
                kind = "tp_extend"
            reasons.append(
                f"TP+ : gain {gain_pips:.1f} p → TP {tp} → {new_tp} (viser plus)"
            )

    # 5) Partial 50% TP — une seule fois par position
    if apply_partial and tp:
        reward_pips = abs(tp - entry) / PIP
        if reward_pips > 0:
            tp_progress = max(0.0, min(1.5, round(gain_pips / reward_pips, 4)))
            ticket_i = int(pos.ticket)
            done = already_partial(ticket_i, open_time)
            if not done and mt5_partial_from_history(ticket_i):
                # sync SQLite depuis l’historique MT5 (autre machine)
                mark_partial(ticket_i, open_time, volume=None, dry_run=False)
                done = True
            half = _partial_volume(open_vol, step=volume_step, vmin=volume_min)
            if (
                not done
                and half is not None
                and tp_progress + 1e-9 >= PARTIAL_TP_RATIO
                and gain_pips > 0
            ):
                partial_volume = half
                if kind == "hold":
                    kind = "partial"
                reasons.append(
                    f"Partial 50% TP : progression {tp_progress * 100:.0f}% → "
                    f"fermer {half} lot, garder {round(open_vol - half, 2)}"
                )

    if not reasons:
        reasons.append("Rien à ajuster pour l’instant")

    needs_update = new_sl is not None or new_tp is not None or partial_volume is not None

    return {
        "ticket": int(pos.ticket),
        "type": side,
        "entry": entry,
        "price": price,
        "volume": open_vol,
        "open_time": open_time,
        "gain_pips": round(gain_pips, 1),
        "tp_progress": round(tp_progress, 3) if tp_progress is not None else None,
        "sl_actuel": sl,
        "tp_actuel": tp,
        "nouveau_sl": new_sl,
        "nouveau_tp": new_tp,
        "partial_volume": partial_volume,
        "kind": kind,
        "reason": " · ".join(reasons),
        "signal_flip": signal_flip,
        "needs_update": needs_update,
        "applied": False,
        "partial_applied": False,
    }


def simulate_or_apply_trailing(
    symbol: str,
    dry_run: bool = True,
    *,
    signal: str | None = None,
    score: float | None = None,
    apply_adverse: bool = True,
    apply_tp_extend: bool = True,
    apply_partial: bool = True,
) -> dict[str, Any]:
    positions = _positions(symbol)
    if not positions:
        return {
            "count": 0,
            "actions": [],
            "updates": 0,
            "note": "Aucune position ouverte à gérer",
            "dry_run": dry_run,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    tick = mt5.symbol_info_tick(symbol)
    info = mt5.symbol_info(symbol)
    if tick is None or info is None:
        return {
            "count": 0,
            "actions": [],
            "updates": 0,
            "note": "Tick illisible",
            "dry_run": dry_run,
            "timestamp_utc": datetime.now(timezone.utc).isoformat(),
        }

    digits = int(info.digits)
    volume_step = float(getattr(info, "volume_step", 0.01) or 0.01)
    volume_min = float(getattr(info, "volume_min", 0.01) or 0.01)
    clear_stale({int(p.ticket) for p in positions})
    actions: list[dict[str, Any]] = []

    for pos in positions:
        is_buy = pos.type == mt5.POSITION_TYPE_BUY
        price = float(tick.bid if is_buy else tick.ask)
        action = _plan_for_position(
            pos,
            price=price,
            digits=digits,
            volume_step=volume_step,
            volume_min=volume_min,
            signal=signal,
            score=score,
            apply_partial=apply_partial,
        )

        # Respecter les flags
        if not apply_adverse and action["kind"] in ("adverse", "adverse_signal"):
            action["nouveau_sl"] = None
            action["needs_update"] = (
                action["nouveau_tp"] is not None or action.get("partial_volume") is not None
            )
            action["reason"] = "Adverse désactivé"
            if action.get("partial_volume"):
                action["kind"] = "partial"
            elif action["nouveau_tp"]:
                action["kind"] = "tp_extend"
            else:
                action["kind"] = "hold"

        if not apply_tp_extend and action.get("nouveau_tp") is not None:
            action["nouveau_tp"] = None
            action["needs_update"] = (
                action["nouveau_sl"] is not None or action.get("partial_volume") is not None
            )
            if action["kind"] == "tp_extend":
                action["kind"] = "partial" if action.get("partial_volume") else "hold"
                action["reason"] = "TP+ désactivé"
            else:
                action["reason"] = action["reason"].split(" · TP+")[0]

        if not apply_partial and action.get("partial_volume") is not None:
            action["partial_volume"] = None
            action["needs_update"] = (
                action["nouveau_sl"] is not None or action["nouveau_tp"] is not None
            )
            if action["kind"] == "partial":
                action["kind"] = "hold"
                action["reason"] = "Partial désactivé"

        notes = []
        applied_any = False

        # Apply SL/TP first
        if (action["nouveau_sl"] is not None or action["nouveau_tp"] is not None) and not dry_run:
            sl_out = (
                float(action["nouveau_sl"])
                if action["nouveau_sl"] is not None
                else float(pos.sl or 0)
            )
            tp_out = (
                float(action["nouveau_tp"])
                if action["nouveau_tp"] is not None
                else float(pos.tp or 0)
            )
            req = {
                "action": mt5.TRADE_ACTION_SLTP,
                "position": pos.ticket,
                "symbol": symbol,
                "sl": sl_out,
                "tp": tp_out,
            }
            res = mt5.order_send(req)
            ok_sltp = bool(res and res.retcode == mt5.TRADE_RETCODE_DONE)
            applied_any = applied_any or ok_sltp
            action["retcode"] = None if res is None else res.retcode
            notes.append(
                None if res is None else res.comment or ("SLTP OK" if ok_sltp else "SLTP fail")
            )
        elif action["nouveau_sl"] is not None or action["nouveau_tp"] is not None:
            notes.append("[DRY_RUN] SL/TP non modifiés sur MT5")

        # Apply partial close
        if action.get("partial_volume") is not None:
            close_out = close_position(
                int(pos.ticket),
                dry_run=dry_run,
                volume=float(action["partial_volume"]),
            )
            action["partial_result"] = close_out
            if dry_run:
                notes.append(close_out.get("note") or "[DRY_RUN] Partial")
                action["partial_applied"] = False
            else:
                notes.append(close_out.get("note") or "Partial")
                if close_out.get("ok") and close_out.get("sent"):
                    mark_partial(
                        int(pos.ticket),
                        action.get("open_time"),
                        volume=float(action["partial_volume"]),
                        dry_run=False,
                    )
                    action["partial_applied"] = True
                    applied_any = True
                else:
                    action["partial_applied"] = False

        action["applied"] = applied_any
        action["note_mt5"] = " · ".join([n for n in notes if n]) or None
        actions.append(action)

    updates = sum(1 for a in actions if a.get("needs_update"))
    return {
        "count": len(actions),
        "updates": updates,
        "actions": actions,
        "dry_run": dry_run,
        "note": (
            f"{len(actions)} position(s) · {updates} ajustement(s) proposé(s)"
            if updates
            else f"{len(actions)} position(s) · rien à ajuster"
        ),
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }
