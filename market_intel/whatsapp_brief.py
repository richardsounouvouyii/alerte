"""Construit le brief WhatsApp : listes directionnelles + plan de trade (lot/limites)."""

from __future__ import annotations

from .config import compute_lot


def _push(bucket: list[str], text: str, limit: int = 4) -> None:
    if text and len(bucket) < limit:
        bucket.append(text)


def build_directional_points(result: dict) -> dict:
    bullish: list[str] = []
    bearish: list[str] = []
    neutral: list[str] = []

    h1 = result["timeframes"]["H1"]
    m15 = result["timeframes"]["M15"]

    if h1["dow"]["bias"] in ("UP", "UP_WEAK"):
        _push(bullish, f"H1 Dow {h1['dow']['bias']}")
    elif h1["dow"]["bias"] in ("DOWN", "DOWN_WEAK"):
        _push(bearish, f"H1 Dow {h1['dow']['bias']}")

    if m15["dow"]["bias"] in ("UP", "UP_WEAK"):
        _push(bullish, f"M15 Dow {m15['dow']['bias']}")
    elif m15["dow"]["bias"] in ("DOWN", "DOWN_WEAK"):
        _push(bearish, f"M15 Dow {m15['dow']['bias']}")

    if h1["ema20"] > h1["ema50"] and h1["price"] > h1["ema20"]:
        _push(bullish, "H1 prix+EMA haussiers")
    elif h1["ema20"] < h1["ema50"] and h1["price"] < h1["ema20"]:
        _push(bearish, "H1 prix+EMA baissiers")

    if m15["ema20"] > m15["ema50"] and m15["price"] > m15["ema20"]:
        _push(bullish, "M15 prix+EMA haussiers")
    elif m15["ema20"] < m15["ema50"] and m15["price"] < m15["ema20"]:
        _push(bearish, "M15 prix+EMA baissiers")

    bos = result["bos_m15"]
    if bos.get("direction") == "BULLISH":
        _push(bullish, f"{bos.get('event')} haussier")
    elif bos.get("direction") == "BEARISH":
        _push(bearish, f"{bos.get('event')} baissier")

    mapping = [
        ("ichimoku", "bias", {"BULLISH": bullish, "BEARISH": bearish}),
        ("macd", "bias", {"BULLISH": bullish, "BEARISH": bearish}),
        ("heikin_ashi", "bias", {"BULLISH": bullish, "BEARISH": bearish}),
        ("stochastic", "bias", {"BULLISH": bullish, "BEARISH": bearish}),
        ("vwap", "bias", {"BULLISH": bullish, "BEARISH": bearish}),
        ("candles", "bias", {"BULLISH": bullish, "BEARISH": bearish}),
        ("rsi_divergence", "type", {"BULLISH": bullish, "BEARISH": bearish}),
        ("fvg", "type", {"BULLISH": bullish, "BEARISH": bearish}),
        ("order_block", "type", {"BULLISH": bullish, "BEARISH": bearish}),
        ("displacement", "type", {"BULLISH": bullish, "BEARISH": bearish}),
        ("liquidity_sweep", "type", {"BUY_SIDE_SWEEP": bullish, "SELL_SIDE_SWEEP": bearish}),
    ]
    labels = {
        "ichimoku": "Ichimoku",
        "macd": "MACD",
        "heikin_ashi": "Heikin Ashi",
        "stochastic": "Stochastic",
        "vwap": "VWAP",
        "candles": "Chandelier",
        "rsi_divergence": "Divergence RSI",
        "fvg": "FVG",
        "order_block": "Order Block",
        "displacement": "Displacement",
        "liquidity_sweep": "Liquidity",
    }
    for key, field, routes in mapping:
        block = result.get(key) or {}
        val = block.get(field)
        if val in routes:
            _push(routes[val], f"{labels[key]} {val}")

    asia = result.get("asian_range") or {}
    if asia.get("state") == "BREAK_UP":
        _push(bullish, "Asian range BREAK_UP")
    elif asia.get("state") == "BREAK_DOWN":
        _push(bearish, "Asian range BREAK_DOWN")

    prem = result.get("premium_discount") or {}
    if prem.get("zone") == "DISCOUNT":
        _push(bullish, "Prix en DISCOUNT")
    elif prem.get("zone") == "PREMIUM":
        _push(bearish, "Prix en PREMIUM")

    fib = result.get("fibonacci") or {}
    if fib.get("votes", 0) > 0:
        _push(bullish, f"Fib {fib.get('nearest_ratio')}")
    elif fib.get("votes", 0) < 0:
        _push(bearish, f"Fib {fib.get('nearest_ratio')}")

    br = result.get("breaker") or {}
    if br.get("type") == "BULLISH_BREAKER":
        _push(bullish, "Breaker haussier")
    elif br.get("type") == "BEARISH_BREAKER":
        _push(bearish, "Breaker baissier")

    corr = result.get("correlation") or {}
    if corr.get("votes", 0) > 0:
        _push(bullish, "Corrélation USD favorable aux longs")
    elif corr.get("votes", 0) < 0:
        _push(bearish, "Corrélation USD fort (pression EUR)")

    adx = result.get("adx") or {}
    if adx.get("adx") is not None:
        _push(neutral, f"ADX {adx.get('adx')} ({adx.get('state')})", limit=3)
    vol = result.get("volume_m5") or {}
    if vol.get("state"):
        _push(neutral, f"Volume {vol.get('state')}", limit=3)
    spread = result.get("spread") or {}
    if spread.get("spread_points") is not None:
        _push(neutral, f"Spread {spread.get('spread_points')} pts", limit=3)
    news = result.get("news") or {}
    if news.get("blocking"):
        _push(neutral, "News High Impact : trading bloqué", limit=4)
    elif news.get("note"):
        _push(neutral, news["note"][:70], limit=4)
    vp = result.get("volume_profile") or {}
    if vp.get("poc") is not None:
        _push(neutral, f"POC {vp['poc']}", limit=4)

    # --- Plan de taille / exécution ---
    signal = result.get("signal", "WAIT")
    symbol = result.get("symbole", "EURUSDm")
    entry = result.get("prix")
    sl = result.get("stop_loss")
    tp = result.get("take_profit")
    score = result.get("score")
    # Pour une limite, on dimensionne sur le SL de la limite préférée si possible
    limits = (result.get("limit_orders") or {}).get("proposals") or []
    preferred_limit = None
    if signal == "SELL":
        preferred_limit = next((p for p in limits if p["type"] == "SELL_LIMIT"), None)
    elif signal == "BUY":
        preferred_limit = next((p for p in limits if p["type"] == "BUY_LIMIT"), None)
    elif limits:
        preferred_limit = limits[0]

    size_entry = preferred_limit["price"] if preferred_limit else entry
    size_sl = preferred_limit["sl"] if preferred_limit else sl
    sizing = compute_lot(symbol, size_entry, size_sl, score=score)
    lot = sizing["lot"]
    risk_txt = (
        f"risque ~{sizing.get('risk_amount')} {sizing.get('currency', '')}".strip()
        if sizing.get("risk_amount")
        else sizing["note"]
    )

    if signal == "BUY":
        action = "PREPARER_BUY"
        if preferred_limit:
            action_ligne = (
                f"ACTION : préparer BUY_LIMIT {lot} lot @ {preferred_limit['price']} "
                f"(SL {preferred_limit['sl']} / TP {preferred_limit['tp']}) | {risk_txt} — DRY RUN"
            )
            ordre_type = "BUY_LIMIT"
            ordre_prix = preferred_limit["price"]
            ordre_sl = preferred_limit["sl"]
            ordre_tp = preferred_limit["tp"]
        else:
            action_ligne = (
                f"ACTION : préparer BUY marché {lot} lot @ {entry} "
                f"(SL {sl} / TP {tp}) | {risk_txt} — DRY RUN"
            )
            ordre_type, ordre_prix, ordre_sl, ordre_tp = "BUY_MARKET", entry, sl, tp
    elif signal == "SELL":
        action = "PREPARER_SELL"
        if preferred_limit:
            action_ligne = (
                f"ACTION : préparer SELL_LIMIT {lot} lot @ {preferred_limit['price']} "
                f"(SL {preferred_limit['sl']} / TP {preferred_limit['tp']}) | {risk_txt} — DRY RUN"
            )
            ordre_type = "SELL_LIMIT"
            ordre_prix = preferred_limit["price"]
            ordre_sl = preferred_limit["sl"]
            ordre_tp = preferred_limit["tp"]
        else:
            action_ligne = (
                f"ACTION : préparer SELL marché {lot} lot @ {entry} "
                f"(SL {sl} / TP {tp}) | {risk_txt} — DRY RUN"
            )
            ordre_type, ordre_prix, ordre_sl, ordre_tp = "SELL_MARKET", entry, sl, tp
    else:
        action = "NE_RIEN_FAIRE"
        action_ligne = "ACTION : ne pas trader"
        ordre_type = ordre_prix = ordre_sl = ordre_tp = None

    plan_trade = {
        "lot": lot,
        "lot_mode": sizing["mode"],
        "lot_note": sizing["note"],
        "risk_percent": sizing.get("risk_percent"),
        "risk_amount": sizing.get("risk_amount"),
        "loss_if_sl": sizing.get("loss_if_sl"),
        "balance": sizing.get("balance"),
        "currency": sizing.get("currency"),
        "confidence": sizing.get("confidence"),
        "ordre_type": ordre_type,
        "ordre_prix": ordre_prix,
        "ordre_sl": ordre_sl,
        "ordre_tp": ordre_tp,
        "limites_proposees": [
            f"{p['type']} {p['lot']} @ {p['price']} (SL {p['sl']} / TP {p['tp']})"
            for p in limits[:2]
        ],
    }

    return {
        "points_baissiers": bearish,
        "points_haussiers": bullish,
        "points_neutres": neutral,
        "action_recommandee": action,
        "action_ligne": action_ligne,
        "plan_trade": plan_trade,
    }
