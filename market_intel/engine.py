"""
Orchestrateur multi-méthodes.

Couches :
1) Session Londres/NY
2) H1 biais Dow + EMA
3) M15 Dow / S-R / BOS-CHoCH / Fib / FVG / Order Block
4) M5 candles / MACD / ADX / Bollinger / divergence / volume / momentum
5) Pivots journaliers + niveaux psychologiques
6) Score de confluence exigeant
"""

from __future__ import annotations

from datetime import datetime, timezone

import MetaTrader5 as mt5
import pandas as pd

from .bos import detect_bos_choch
from .candles import detect_candlestick_patterns
from .confluence import (
    decide_from_votes,
    score_bos_layer,
    score_generic,
    score_momentum_layer,
    score_session_layer,
    score_sr_layer,
    score_timeframe_layer,
    score_volume_layer,
)
from .indicators import enrich
from .levels_extra import (
    daily_pivots,
    fibonacci_retracement,
    psychological_levels,
    score_pivots,
)
from .momentum_extra import (
    analyze_adx,
    analyze_bollinger,
    analyze_macd,
    rsi_divergence,
)
from .breaker import detect_breaker_block
from .limit_orders import propose_limit_orders
from .cot_sentiment import fetch_euro_fx_cot
from .news_filter import analyze_news_window
from .pro_methods import (
    asian_range,
    displacement,
    heikin_ashi_trend,
    ichimoku,
    ict_killzone,
    liquidity_sweep,
    premium_discount,
    session_vwap,
    spread_filter,
    stochastic,
    usd_correlation_proxy,
)
from .sessions import analyze_volume, detect_session
from .smc_extra import detect_fvg, detect_order_block
from .structure import dow_trend, find_swings, momentum_evolution, support_resistance
from .trailing import simulate_or_apply_trailing
from .volume_profile import volume_profile

TF_MAP = {
    "M5": mt5.TIMEFRAME_M5,
    "M15": mt5.TIMEFRAME_M15,
    "H1": mt5.TIMEFRAME_H1,
    "D1": mt5.TIMEFRAME_D1,
}

BARS = {"M5": 220, "M15": 180, "H1": 150, "D1": 40}
SL_ATR_MULT = 1.5
TP_ATR_MULT = 2.5
LOT = 0.01


def _fetch(symbol: str, tf_name: str) -> pd.DataFrame:
    rates = mt5.copy_rates_from_pos(symbol, TF_MAP[tf_name], 0, BARS[tf_name])
    if rates is None or len(rates) < 30:
        raise RuntimeError(f"Données insuffisantes {symbol} {tf_name}: {mt5.last_error()}")
    df = pd.DataFrame(rates)
    df["time"] = pd.to_datetime(df["time"], unit="s", utc=True)
    return enrich(df)


def _analyze_tf(df: pd.DataFrame, tf_name: str, prior_bias_for_bos: str | None = None) -> dict:
    swings = find_swings(df, left=3, right=3)
    dow = dow_trend(swings, lookback=8)
    last = df.iloc[-1]
    price = float(last["close"])
    atr_v = float(last["atr"])
    sr = support_resistance(swings, price, atr_v)
    evo = momentum_evolution(df, windows=(6, 12, 24) if tf_name == "M5" else (4, 8, 16))
    bos = detect_bos_choch(swings, price, prior_bias_for_bos or dow["bias"])

    if not sr["supports"] and len(df) >= 30:
        emergency = float(df["low"].iloc[-30:].min())
        if emergency < price:
            sr["supports"] = [round(emergency, 5)]
            sr["nearest_support"] = round(emergency, 5)
            sr["dist_support_pips"] = round((price - emergency) / 0.0001, 1)

    out = {
        "tf": tf_name,
        "price": round(price, 5),
        "ema20": round(float(last["ema20"]), 5),
        "ema50": round(float(last["ema50"]), 5),
        "rsi": round(float(last["rsi"]), 2),
        "atr": round(atr_v, 5),
        "dow": dow,
        "sr": sr,
        "evolution": evo,
        "bos": bos,
        "swings": swings,
        "swings_detected": len(swings),
        "_df": df,
    }
    return out


def _build_daily_pivots(symbol: str, price: float, atr: float) -> dict:
    d1 = _fetch(symbol, "D1")
    # Journée précédente complète = avant-dernière bougie D1
    if len(d1) < 2:
        raw = {}
    else:
        prev = d1.iloc[-2]
        raw = daily_pivots(
            day_high=float(prev["high"]),
            day_low=float(prev["low"]),
            day_close=float(prev["close"]),
        )
    return score_pivots(raw, price, atr)


def run_full_analysis(symbol: str, dry_run: bool = True) -> dict:
    session = detect_session()
    killzone = ict_killzone()
    spread = spread_filter(symbol)
    news = analyze_news_window()
    cot = fetch_euro_fx_cot()

    h1 = _analyze_tf(_fetch(symbol, "H1"), "H1")
    m15 = _analyze_tf(_fetch(symbol, "M15"), "M15", prior_bias_for_bos=h1["dow"]["bias"])
    m5 = _analyze_tf(_fetch(symbol, "M5"), "M5", prior_bias_for_bos=m15["dow"]["bias"])

    df_m5 = m5.pop("_df")
    df_m15 = m15.pop("_df")
    h1.pop("_df", None)
    swings_m15 = m15.pop("swings")
    swings_m5 = m5.pop("swings")

    fib = fibonacci_retracement(swings_m15, m15["price"], m15["atr"])
    pivots = _build_daily_pivots(symbol, m5["price"], m5["atr"])
    psycho = psychological_levels(m5["price"], m5["atr"])
    candles = detect_candlestick_patterns(df_m5)
    macd_a = analyze_macd(df_m5)
    adx_a = analyze_adx(df_m5)
    bb_a = analyze_bollinger(df_m5)
    div_a = rsi_divergence(df_m5)
    fvg = detect_fvg(df_m15)
    ob = detect_order_block(df_m15)
    breaker = detect_breaker_block(df_m15)
    volume = analyze_volume(df_m5)
    vp = volume_profile(df_m15)

    ichi = ichimoku(df_m15)
    stoch = stochastic(df_m5)
    ha = heikin_ashi_trend(df_m5)
    vwap = session_vwap(df_m5)
    asia = asian_range(df_m15, m5["price"])
    liq = liquidity_sweep(df_m5, swings_m5, m5["atr"])
    prem = premium_discount(swings_m15, m15["price"])
    disp = displacement(df_m5)
    corr = usd_correlation_proxy(symbol)

    m5["volume"] = volume
    m5["candles"] = candles
    m5["macd"] = macd_a
    m5["adx"] = adx_a
    m5["bollinger"] = bb_a
    m5["rsi_divergence"] = div_a
    m5["stochastic"] = stoch
    m5["heikin_ashi"] = ha
    m5["vwap"] = vwap
    m5["displacement"] = disp
    m5["liquidity"] = liq
    m15["fibonacci"] = fib
    m15["fvg"] = fvg
    m15["order_block"] = ob
    m15["breaker"] = breaker
    m15["volume_profile"] = vp
    m15["ichimoku"] = ichi
    m15["asian_range"] = asia
    m15["premium_discount"] = prem

    layers = {
        "session": score_session_layer(session),
        "killzone": score_generic(killzone),
        "spread": score_generic(spread),
        "news": score_generic(news),
        "cot_sentiment": score_generic(cot),
        "h1": score_timeframe_layer("H1", h1["dow"], h1["ema20"], h1["ema50"], h1["price"]),
        "m15": score_timeframe_layer("M15", m15["dow"], m15["ema20"], m15["ema50"], m15["price"]),
        "support_resistance": score_sr_layer(m15["sr"], h1["dow"]["bias"]),
        "bos_choch": score_bos_layer(m15["bos"]),
        "fibonacci": score_generic(fib),
        "pivots": score_generic(pivots),
        "psychological": score_generic(psycho),
        "candles": score_generic(candles),
        "macd": score_generic(macd_a),
        "adx": score_generic(adx_a),
        "bollinger": score_generic(bb_a),
        "rsi_divergence": score_generic(div_a),
        "fvg": score_generic(fvg),
        "order_block": score_generic(ob),
        "breaker": score_generic(breaker),
        "volume_profile": score_generic(vp),
        "ichimoku": score_generic(ichi),
        "stochastic": score_generic(stoch),
        "heikin_ashi": score_generic(ha),
        "vwap": score_generic(vwap),
        "asian_range": score_generic(asia),
        "liquidity_sweep": score_generic(liq),
        "premium_discount": score_generic(prem),
        "displacement": score_generic(disp),
        "correlation": score_generic(corr),
        "momentum_m5": score_momentum_layer(m5["evolution"], m5["rsi"]),
        "volume_m5": score_volume_layer(volume),
    }

    from .calibration import load_weights, weighted_total

    layer_weights = load_weights()
    total = int(round(weighted_total(layers, layer_weights)))

    session_ok = session["trade_ok"] and killzone.get("trade_ok", True)
    decision = decide_from_votes(
        total,
        layers,
        session_trade_ok=session_ok,
        spread_ok=spread.get("ok", True),
        news_ok=news.get("ok", True),
    )

    price = m5["price"]
    atr = m5["atr"]
    signal = decision["signal"]

    # Filtre soft COT : retail extrême contre le signal (sauf score très fort)
    retail_pct = cot.get("retail_long_pct")
    if (
        signal == "BUY"
        and isinstance(retail_pct, (int, float))
        and retail_pct >= 70
        and abs(float(decision["score"] or 0)) < 16
    ):
        signal = "WAIT"
        decision["signal"] = "WAIT"
        decision["summary"] = (
            f"COT : retail trop long ({retail_pct}%) — BUY reporté (contrarian)"
        )
        decision.setdefault("wait_reasons", []).append(
            f"Retail COT long {retail_pct}% (contrarian)"
        )
    elif (
        signal == "SELL"
        and isinstance(retail_pct, (int, float))
        and retail_pct <= 30
        and abs(float(decision["score"] or 0)) < 16
    ):
        signal = "WAIT"
        decision["signal"] = "WAIT"
        decision["summary"] = (
            f"COT : retail trop short ({100 - float(retail_pct):.0f}% short) — SELL reporté"
        )
        decision.setdefault("wait_reasons", []).append(
            f"Retail COT short {100 - float(retail_pct):.0f}% (contrarian)"
        )

    if signal == "BUY":
        sl = round(price - SL_ATR_MULT * atr, 5)
        tp = round(price + TP_ATR_MULT * atr, 5)
    elif signal == "SELL":
        sl = round(price + SL_ATR_MULT * atr, 5)
        tp = round(price - TP_ATR_MULT * atr, 5)
    else:
        sl = tp = None

    all_reasons: list[str] = []
    for layer in decision["layers"].values():
        all_reasons.extend(layer["reasons"])

    from .config import SCORE_LIVE_MIN

    abs_score = abs(float(decision["score"] or 0))
    live_ready = signal in ("BUY", "SELL") and abs_score >= SCORE_LIVE_MIN

    result = {
        "symbole": symbol,
        "signal": signal,
        "score": decision["score"],
        "summary": decision["summary"],
        "wait_reasons": decision.get("wait_reasons") or [],
        "live_ready": live_ready,
        "live_score_min": SCORE_LIVE_MIN,
        "layers": {
            k: {
                "votes": v.get("votes"),
                "weight": float(layer_weights.get(k, 2.0 if k == "h1" else 1.0)),
                "reasons": (v.get("reasons") or [])[:3],
            }
            for k, v in layers.items()
        },
        "prix": price,
        "stop_loss": sl,
        "take_profit": tp,
        "lot": LOT,
        "session": session,
        "killzone": killzone,
        "spread": spread,
        "news": news,
        "cot_sentiment": cot,
        "bos_m15": m15["bos"],
        "volume_m5": volume,
        "volume_profile": vp,
        "breaker": breaker,
        "fibonacci": fib,
        "pivots": pivots,
        "psychological": psycho,
        "candles": candles,
        "macd": macd_a,
        "adx": adx_a,
        "bollinger": bb_a,
        "rsi_divergence": div_a,
        "fvg": fvg,
        "order_block": ob,
        "ichimoku": ichi,
        "stochastic": stoch,
        "heikin_ashi": ha,
        "vwap": vwap,
        "asian_range": asia,
        "liquidity_sweep": liq,
        "premium_discount": prem,
        "displacement": disp,
        "correlation": corr,
        "timeframes": {"M5": m5, "M15": m15, "H1": h1},
        "raisons": all_reasons,
        "methodes": [
            "Multi-timeframe (H1 / M15 / M5)",
            "Dow / S-R / BOS-CHoCH",
            "Fib + pivots + psycho",
            "Chandeliers / MACD / ADX / Bollinger / Div RSI",
            "FVG + Order Blocks + Breaker Blocks",
            "Volume Profile (POC/VAH/VAL)",
            "Ichimoku / Stochastic / Heikin Ashi / VWAP",
            "Killzones ICT + Asian Range",
            "Liquidity / Premium-Discount / Displacement",
            "Filtre spread + news High Impact",
            "Corrélation EUR/GBP",
            "Ordres limites proposés (DRY_RUN)",
            "Trailing / breakeven / partial 50% TP",
            "Score confluence + journal",
        ],
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }

    result["limit_orders"] = propose_limit_orders(result)
    result["trailing"] = simulate_or_apply_trailing(
        symbol,
        dry_run=dry_run,
        signal=result.get("signal"),
        score=result.get("score"),
    )
    return result
