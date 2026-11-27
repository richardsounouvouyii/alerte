"""
Money management strict.

Règles d'or :
- On ne risque JAMAIS tout le compte, ni la moitié, ni 10%.
- On risque seulement un TOUT PETIT % du solde (par défaut 0.25% → 1% max).
- Plus le score de confluence est fort, un peu plus on peut risquer (dans la limite).
- Le lot est calculé pour que la perte max si SL touché ≈ ce petit montant.
- Plafonds durs : LOT_MAX + RISK_PERCENT_MAX.
"""

from __future__ import annotations

import MetaTrader5 as mt5

# ---------------------------------------------------------------------------
# Réglages sécurité (modifiables)
# ---------------------------------------------------------------------------
LOT_MODE = "smart"  # "smart" | "fixed" | "risk"

# Mode fixed (secours)
LOT_FIXE = 0.01

# Risque de base / max (% du solde) — volontairement bas
RISK_PERCENT_BASE = 0.25   # score minimal acceptable
RISK_PERCENT_MAX = 1.0     # même si ultra confiant, JAMAIS plus de 1%
# Exemple : solde 500$ → risque max = 5$ par trade

LOT_MIN = 0.01
LOT_MAX = 0.05  # plafond lot démo (évite les tailles absurdes)

# Score |risque| pour commencer à trader (aligné avec confluence)
# Journal local : |score| 8-10 ≈ 0% WR → seuil signal relevé à 11
SCORE_MIN_ABS = 11

# Confluence : en dessous → WAIT (plus de BUY/SELL « juste acceptables »)
SCORE_SIGNAL_MIN = 11

# Live réel : plus strict que la suggestion (évite les setups juste "acceptables")
SCORE_LIVE_MIN = 14

# Journal / backtest paper : expire si ni TP ni SL
JOURNAL_EXPIRE_HOURS = 48
# Backtest LIMIT : max barres M5 après signal (~24 h)
BACKTEST_MAX_BARS_M5 = 288
# Spread paper assumé (pips) quand realistic=True
BACKTEST_SPREAD_PIPS = 1.2
BACKTEST_MAX_SPREAD_PIPS = 2.5


def risk_percent_from_score(score: int | float | None) -> float:
    """
    Convertit la confiance (score) en % de risque autorisé.

    |score| < 8  → 0% (pas de trade / lot min info seulement)
    |score| 8-10 → 0.25%
    |score| 11-14 → 0.50%
    |score| 15-19 → 0.75%
    |score| >= 20 → 1.00% (plafond)
    """
    if score is None:
        return RISK_PERCENT_BASE
    s = abs(float(score))
    if s < SCORE_MIN_ABS:
        return 0.0
    if s <= 10:
        return 0.25
    if s <= 14:
        return 0.50
    if s <= 19:
        return 0.75
    return min(1.0, RISK_PERCENT_MAX)


def _round_lot(lot: float, step: float = 0.01) -> float:
    if step <= 0:
        step = 0.01
    rounded = round(round(lot / step) * step, 2)
    return max(LOT_MIN, min(LOT_MAX, rounded))


def _point_value_per_lot(info) -> float:
    point = float(info.point) or 0.00001
    tick_value = float(info.trade_tick_value or 0)
    tick_size = float(info.trade_tick_size or 0) or point
    if tick_value > 0 and tick_size > 0:
        return tick_value * (point / tick_size)
    # Approx EURUSD compte en USD : ~1 USD / point / lot (5 digits)
    return 1.0


def compute_lot(
    symbol: str,
    entry: float | None,
    sl: float | None,
    score: int | float | None = None,
) -> dict:
    """
    Calcule le lot selon le mode + le score.
    Retourne aussi le montant risqué en devise du compte.
    """
    info = mt5.symbol_info(symbol)
    account = mt5.account_info()
    step = float(getattr(info, "volume_step", 0.01) or 0.01) if info else 0.01
    balance = float(account.balance) if account else 0.0
    currency = account.currency if account else "USD"
    free_margin = float(account.margin_free) if account else balance

    # Ne jamais baser le risque sur plus que le solde réel disponible
    capital = min(balance, free_margin) if free_margin > 0 else balance

    # --- Mode fixed ---
    if LOT_MODE == "fixed":
        lot = _round_lot(LOT_FIXE, step)
        return {
            "lot": lot,
            "mode": "fixed",
            "risk_percent": None,
            "risk_amount": None,
            "balance": balance,
            "capital_used_for_risk": capital,
            "currency": currency,
            "confidence": abs(score) if score is not None else None,
            "note": f"Lot fixe {lot} (pas de calcul risque)",
        }

    # --- Déterminer % risque ---
    if LOT_MODE == "smart":
        risk_pct = risk_percent_from_score(score)
    else:
        risk_pct = min(RISK_PERCENT_BASE, RISK_PERCENT_MAX)

    # Score trop faible → pas d'exposition
    if risk_pct <= 0 or entry is None or sl is None or info is None or account is None:
        lot = _round_lot(LOT_MIN, step)
        return {
            "lot": lot if (score is not None and abs(score) >= SCORE_MIN_ABS) else LOT_MIN,
            "mode": LOT_MODE,
            "risk_percent": 0.0,
            "risk_amount": 0.0,
            "balance": balance,
            "capital_used_for_risk": capital,
            "currency": currency,
            "confidence": abs(score) if score is not None else None,
            "note": (
                "Confiance insuffisante → pas d'augmentation de lot "
                f"(risque 0%, lot info {LOT_MIN})"
            ),
        }

    risk_amount = capital * (risk_pct / 100.0)
    # Double sécurité : jamais plus de RISK_PERCENT_MAX du capital
    risk_amount = min(risk_amount, capital * (RISK_PERCENT_MAX / 100.0))

    point = float(info.point) or 0.00001
    sl_points = abs(float(entry) - float(sl)) / point
    if sl_points <= 0:
        lot = _round_lot(LOT_MIN, step)
        return {
            "lot": lot,
            "mode": f"{LOT_MODE}_fallback",
            "risk_percent": risk_pct,
            "risk_amount": round(risk_amount, 2),
            "balance": balance,
            "capital_used_for_risk": capital,
            "currency": currency,
            "confidence": abs(score) if score is not None else None,
            "note": f"SL invalide → lot minimal {lot}",
        }

    pv = _point_value_per_lot(info)
    raw_lot = risk_amount / (sl_points * pv)
    lot = _round_lot(raw_lot, step)

    # Si même le lot min dépasse le risque max voulu, on garde le min mais on le signale
    loss_if_sl = sl_points * pv * lot
    note = (
        f"Lot {lot} | risque {risk_pct}% ≈ {risk_amount:.2f} {currency} "
        f"(perte SL estimée {loss_if_sl:.2f} {currency}) | "
        f"solde {balance:.2f} | confiance |score|={abs(score) if score is not None else '?'}"
    )

    return {
        "lot": lot,
        "mode": LOT_MODE,
        "risk_percent": risk_pct,
        "risk_amount": round(risk_amount, 2),
        "loss_if_sl": round(loss_if_sl, 2),
        "balance": balance,
        "capital_used_for_risk": capital,
        "currency": currency,
        "sl_points": round(sl_points, 1),
        "confidence": abs(score) if score is not None else None,
        "note": note,
    }
