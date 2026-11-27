"""
Backtest lecture seule (AUCUN order_send / aucune annulation MT5).

Rejoue H1/M15/M5(/D1) avec le MÊME stack de couches que le live (engine),
puis simule LIMIT + TP/SL en paper.

Mode realistic : session + killzone + news + spread assumé + COT (hebdo courant).
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

import MetaTrader5 as mt5
import pandas as pd

from .bos import detect_bos_choch
from .breaker import detect_breaker_block
from .calibration import load_weights, weighted_total
from .candles import detect_candlestick_patterns
from .config import (
    BACKTEST_MAX_BARS_M5,
    BACKTEST_MAX_SPREAD_PIPS,
    BACKTEST_SPREAD_PIPS,
    SCORE_SIGNAL_MIN,
)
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
from .cot_sentiment import fetch_euro_fx_cot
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
    stochastic,
)
from .sessions import analyze_volume, detect_session
from .smc_extra import detect_fvg, detect_order_block
from .structure import dow_trend, find_swings, momentum_evolution, support_resistance
from .volume_profile import volume_profile

TF = {
    "M5": mt5.TIMEFRAME_M5,
    "M15": mt5.TIMEFRAME_M15,
    "H1": mt5.TIMEFRAME_H1,
    "D1": mt5.TIMEFRAME_D1,
}
PIP = 0.0001
SL_ATR = 1.5
TP_ATR = 2.5

# Couches alignées live (engine) — hors corrélation tick live
ENGINE_ALIGNED_LAYERS = (
    "session",
    "killzone",
    "spread",
    "news",
    "cot_sentiment",
    "h1",
    "m15",
    "support_resistance",
    "bos_choch",
    "fibonacci",
    "pivots",
    "psychological",
    "candles",
    "macd",
    "adx",
    "bollinger",
    "rsi_divergence",
    "fvg",
    "order_block",
    "breaker",
    "volume_profile",
    "ichimoku",
    "stochastic",
    "heikin_ashi",
    "vwap",
    "asian_range",
    "liquidity_sweep",
    "premium_discount",
    "displacement",
    "momentum_m5",
    "volume_m5",
)


def _rates_to_df(rates) -> pd.DataFrame:
    df = pd.DataFrame(rates)
    df["time"] = pd.to_datetime(df["time"], unit="s", utc=True)
    return enrich(df)


def _fetch_history(symbol: str, tf: str, bars: int) -> pd.DataFrame:
    rates = mt5.copy_rates_from_pos(symbol, TF[tf], 0, bars)
    if rates is None or len(rates) < 40:
        raise RuntimeError(f"Historique insuffisant {symbol} {tf}: {mt5.last_error()}")
    return _rates_to_df(rates)


def _slice_until(df: pd.DataFrame, ts, min_bars: int = 40) -> pd.DataFrame:
    sub = df[df["time"] <= ts]
    return sub if len(sub) >= min_bars else df.iloc[:0]


def _as_utc(ts) -> datetime:
    if isinstance(ts, datetime):
        return ts if ts.tzinfo else ts.replace(tzinfo=timezone.utc)
    try:
        dt = ts.to_pydatetime()
        return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    except Exception:
        return datetime.now(timezone.utc)


def _tf_core(df: pd.DataFrame, name: str, prior_bias: str | None = None) -> dict | None:
    if df is None or len(df) < 40:
        return None
    swings = find_swings(df, left=3, right=3)
    dow = dow_trend(swings, lookback=8)
    last = df.iloc[-1]
    price = float(last["close"])
    atr = float(last["atr"]) if "atr" in df.columns else 0.0005
    sr = support_resistance(swings, price, atr)
    evo = momentum_evolution(df, windows=(6, 12, 24) if name == "M5" else (4, 8, 16))
    bos = detect_bos_choch(swings, price, prior_bias or dow["bias"])
    return {
        "price": price,
        "ema20": float(last["ema20"]),
        "ema50": float(last["ema50"]),
        "rsi": float(last.get("rsi", 50)),
        "atr": atr,
        "dow": dow,
        "sr": sr,
        "evolution": evo,
        "bos": bos,
        "swings": swings,
        "_df": df,
    }


def _pivots_at(df_d1: pd.DataFrame, ts, price: float, atr: float) -> dict:
    sub = _slice_until(df_d1, ts, min_bars=2)
    if len(sub) < 2:
        return score_pivots({}, price, atr)
    prev = sub.iloc[-2]
    raw = daily_pivots(
        day_high=float(prev["high"]),
        day_low=float(prev["low"]),
        day_close=float(prev["close"]),
    )
    return score_pivots(raw, price, atr)


def _spread_block(spread_pips: float, max_spread_pips: float) -> dict:
    ok = float(spread_pips) <= float(max_spread_pips)
    points = int(round(float(spread_pips) * 10))  # approx 5 digits
    return {
        "ok": ok,
        "votes": 0 if ok and spread_pips <= 1.5 else (-1 if ok else -3),
        "spread_pips": spread_pips,
        "note": (
            f"Spread paper {spread_pips} p (ok)"
            if ok
            else f"Spread paper trop large ({spread_pips} p)"
        ),
        "spread_points": points,
    }


def _signal_at_full_impl(
    *,
    h1: dict,
    m15: dict,
    m5: dict,
    df_m5: pd.DataFrame,
    df_m15: pd.DataFrame,
    swings_m15: list,
    df_d1: pd.DataFrame,
    weights: dict[str, float],
    now: datetime,
    ts,
    realistic: bool,
    spread_pips: float,
    max_spread_pips: float,
    cot: dict[str, Any],
    filters: dict[str, Any],
    skip_reason: str | None,
) -> dict[str, Any]:
    swings_m5 = find_swings(df_m5, left=3, right=3)

    session = detect_session(now)
    killzone = ict_killzone(now)
    news = (
        analyze_news_window(now=now)
        if realistic
        else {"ok": True, "blocking": False, "votes": 0, "note": "News off (mode simple)"}
    )
    spread = (
        _spread_block(spread_pips, max_spread_pips)
        if realistic
        else {"ok": True, "votes": 0, "note": "Spread off", "spread_pips": 0}
    )
    cot_use = cot if realistic else {"ok": True, "votes": 0, "note": "COT off", "retail_long_pct": None}

    session_ok = bool(session.get("trade_ok")) and bool(killzone.get("trade_ok", True))
    news_ok = not bool(news.get("blocking"))
    spread_ok = bool(spread.get("ok", True))

    filters["session"] = session.get("name")
    filters["killzone"] = killzone.get("name")
    filters["news_blocking"] = bool(news.get("blocking"))
    filters["spread_pips"] = spread.get("spread_pips")
    filters["cot_retail_long_pct"] = cot_use.get("retail_long_pct")

    if realistic:
        if not session_ok:
            skip_reason = "session"
        elif news.get("blocking"):
            skip_reason = "news"
        elif not spread_ok:
            skip_reason = "spread"

    fib = fibonacci_retracement(swings_m15, m15["price"], m15["atr"])
    pivots = _pivots_at(df_d1, ts, m5["price"], m5["atr"])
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

    layers = {
        "session": score_session_layer(session),
        "killzone": score_generic(killzone),
        "spread": score_generic(spread),
        "news": score_generic(news),
        "cot_sentiment": score_generic(cot_use),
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
        "momentum_m5": score_momentum_layer(m5["evolution"], m5["rsi"]),
        "volume_m5": score_volume_layer(volume),
    }

    total = int(round(weighted_total(layers, weights)))
    decision = decide_from_votes(
        total,
        layers,
        session_trade_ok=session_ok if realistic else True,
        spread_ok=spread_ok if realistic else True,
        news_ok=news_ok if realistic else True,
    )
    signal = decision["signal"]
    score = decision["score"]

    # Même filtre soft COT que le live
    retail_pct = cot_use.get("retail_long_pct")
    if (
        signal == "BUY"
        and isinstance(retail_pct, (int, float))
        and retail_pct >= 70
        and abs(float(score or 0)) < 16
    ):
        signal = "WAIT"
        filters["cot_block"] = "retail_long"
        skip_reason = skip_reason or "cot"
    elif (
        signal == "SELL"
        and isinstance(retail_pct, (int, float))
        and retail_pct <= 30
        and abs(float(score or 0)) < 16
    ):
        signal = "WAIT"
        filters["cot_block"] = "retail_short"
        skip_reason = skip_reason or "cot"

    price = m5["price"]
    atr = m5["atr"] or 0.0005
    support = m15["sr"].get("nearest_support")
    resistance = m15["sr"].get("nearest_resistance")
    if vp.get("val") is not None and (
        support is None or abs(vp["val"] - price) < abs((support or price) - price)
    ):
        support = vp["val"]
    if vp.get("vah") is not None and (
        resistance is None or abs(vp["vah"] - price) < abs((resistance or price) - price)
    ):
        resistance = vp["vah"]

    order = None
    if signal == "BUY" and support is not None and support < price:
        entry = round(float(support), 5)
        order = {
            "type": "BUY_LIMIT",
            "entry": entry,
            "sl": round(entry - SL_ATR * atr, 5),
            "tp": round(entry + TP_ATR * atr, 5),
        }
    elif signal == "SELL" and resistance is not None and resistance > price:
        entry = round(float(resistance), 5)
        order = {
            "type": "SELL_LIMIT",
            "entry": entry,
            "sl": round(entry + SL_ATR * atr, 5),
            "tp": round(entry - TP_ATR * atr, 5),
        }
    elif signal == "BUY":
        order = {
            "type": "BUY_MARKET",
            "entry": round(price, 5),
            "sl": round(price - SL_ATR * atr, 5),
            "tp": round(price + TP_ATR * atr, 5),
        }
    elif signal == "SELL":
        order = {
            "type": "SELL_MARKET",
            "entry": round(price, 5),
            "sl": round(price + SL_ATR * atr, 5),
            "tp": round(price - TP_ATR * atr, 5),
        }

    return {
        "signal": signal,
        "score": score,
        "summary": decision.get("summary"),
        "order": order,
        "price": price,
        "skip_reason": skip_reason,
        "filters": filters,
        "layers_count": len(layers),
    }


def _build_signal(
    *,
    df_h1_full: pd.DataFrame,
    df_m15_full: pd.DataFrame,
    df_m5_full: pd.DataFrame,
    df_d1_full: pd.DataFrame,
    weights: dict[str, float],
    ts,
    realistic: bool,
    spread_pips: float,
    max_spread_pips: float,
    cot: dict[str, Any],
) -> dict[str, Any]:
    df_h1 = _slice_until(df_h1_full, ts)
    df_m15 = _slice_until(df_m15_full, ts)
    df_m5 = _slice_until(df_m5_full, ts)
    if df_h1.empty or df_m15.empty or df_m5.empty:
        return {"signal": "WAIT", "score": 0, "skip_reason": "data", "filters": {}}

    h1 = _tf_core(df_h1, "H1")
    m15 = _tf_core(df_m15, "M15", h1["dow"]["bias"] if h1 else None)
    m5 = _tf_core(df_m5, "M5", m15["dow"]["bias"] if m15 else None)
    if not h1 or not m15 or not m5:
        return {"signal": "WAIT", "score": 0, "skip_reason": "data", "filters": {}}

    df_m5_s = m5.pop("_df")
    df_m15_s = m15.pop("_df")
    swings_m15 = m15.pop("swings")
    m5.pop("swings", None)
    h1.pop("swings", None)

    return _signal_at_full_impl(
        h1=h1,
        m15=m15,
        m5=m5,
        df_m5=df_m5_s,
        df_m15=df_m15_s,
        swings_m15=swings_m15,
        df_d1=df_d1_full,
        weights=weights,
        now=_as_utc(ts),
        ts=ts,
        realistic=realistic,
        spread_pips=spread_pips,
        max_spread_pips=max_spread_pips,
        cot=cot,
        filters={},
        skip_reason=None,
    )


def _simulate_trade(
    side_type: str,
    entry: float,
    sl: float,
    tp: float,
    future: pd.DataFrame,
    *,
    max_bars: int = BACKTEST_MAX_BARS_M5,
    spread_pips: float = 0.0,
) -> dict[str, Any]:
    """Paper fill + exit. Spread déduit du PnL si > 0."""
    half = (float(spread_pips) * PIP) / 2.0
    fill_entry = entry
    if side_type.startswith("BUY"):
        fill_entry = round(entry + half, 5)
    elif side_type.startswith("SELL"):
        fill_entry = round(entry - half, 5)

    filled = side_type.endswith("MARKET")
    fill_i = 0
    bars = future.iloc[: max_bars + 1]

    if not filled:
        for i in range(len(bars)):
            row = bars.iloc[i]
            high = float(row["high"])
            low = float(row["low"])
            if side_type == "BUY_LIMIT" and low <= entry <= high:
                filled = True
                fill_i = i
                break
            if side_type == "SELL_LIMIT" and low <= entry <= high:
                filled = True
                fill_i = i
                break
        if not filled:
            return {"status": "no_fill", "bars": len(bars)}

    after = bars.iloc[fill_i:]
    for j in range(len(after)):
        row = after.iloc[j]
        high = float(row["high"])
        low = float(row["low"])
        t = row["time"]
        if side_type.startswith("BUY"):
            if low <= sl:
                return {
                    "status": "SL_HIT",
                    "bars_held": j,
                    "exit": sl,
                    "pnl_pips": round((sl - fill_entry) / PIP, 1),
                    "time": str(t),
                    "fill": fill_entry,
                }
            if high >= tp:
                return {
                    "status": "TP_HIT",
                    "bars_held": j,
                    "exit": tp,
                    "pnl_pips": round((tp - fill_entry) / PIP, 1),
                    "time": str(t),
                    "fill": fill_entry,
                }
        else:
            if high >= sl:
                return {
                    "status": "SL_HIT",
                    "bars_held": j,
                    "exit": sl,
                    "pnl_pips": round((fill_entry - sl) / PIP, 1),
                    "time": str(t),
                    "fill": fill_entry,
                }
            if low <= tp:
                return {
                    "status": "TP_HIT",
                    "bars_held": j,
                    "exit": tp,
                    "pnl_pips": round((fill_entry - tp) / PIP, 1),
                    "time": str(t),
                    "fill": fill_entry,
                }
    return {"status": "EXPIRED", "bars": len(after), "pnl_pips": 0.0}


def run_backtest(
    symbol: str = "EURUSDm",
    *,
    days: int = 14,
    step_m5: int = 6,
    min_score: int = 11,
    max_trades: int = 80,
    realistic: bool = True,
    spread_pips: float | None = None,
) -> dict[str, Any]:
    """
    days: profondeur histo
    step_m5: échantillonnage (6 = toutes les ~30 min)
    realistic: session/killzone/news/spread/COT
    engine_aligned: mêmes couches que le live (sauf corrélation tick GBP)
    Lecture seule MT5 — zéro ordre réel.
    """
    spread = float(spread_pips if spread_pips is not None else BACKTEST_SPREAD_PIPS)
    max_bars = BACKTEST_MAX_BARS_M5 if realistic else 96
    min_score = max(int(min_score), int(SCORE_SIGNAL_MIN))

    bars_m5 = max(500, days * 24 * 12)
    bars_m15 = max(300, days * 24 * 4)
    bars_h1 = max(200, days * 24)
    bars_d1 = max(40, days + 10)

    df_m5 = _fetch_history(symbol, "M5", bars_m5)
    df_m15 = _fetch_history(symbol, "M15", bars_m15)
    df_h1 = _fetch_history(symbol, "H1", bars_h1)
    try:
        df_d1 = _fetch_history(symbol, "D1", bars_d1)
    except Exception:
        df_d1 = df_h1.iloc[:0].copy()

    weights = load_weights()
    cot = fetch_euro_fx_cot() if realistic else {"ok": True, "votes": 0, "note": "COT off"}

    start = max(120, len(df_m5) - days * 24 * 12)
    trades: list[dict[str, Any]] = []
    signals = 0
    skipped = {"session": 0, "news": 0, "spread": 0, "score": 0, "cot": 0, "data": 0}

    i = start
    while i < len(df_m5) - 5 and len(trades) < max_trades:
        ts = df_m5.iloc[i]["time"]
        snap = _build_signal(
            df_h1_full=df_h1,
            df_m15_full=df_m15,
            df_m5_full=df_m5,
            df_d1_full=df_d1,
            weights=weights,
            ts=ts,
            realistic=realistic,
            spread_pips=spread,
            max_spread_pips=BACKTEST_MAX_SPREAD_PIPS,
            cot=cot,
        )
        signals += 1

        if snap.get("skip_reason") in skipped:
            skipped[snap["skip_reason"]] = skipped.get(snap["skip_reason"], 0) + 1
            i += step_m5
            continue

        if snap["signal"] not in ("BUY", "SELL") or abs(int(snap["score"])) < min_score:
            skipped["score"] = skipped.get("score", 0) + 1
            i += step_m5
            continue
        order = snap.get("order")
        if not order:
            i += step_m5
            continue

        future = df_m5.iloc[i + 1 :]
        sim = _simulate_trade(
            order["type"],
            order["entry"],
            order["sl"],
            order["tp"],
            future,
            max_bars=max_bars,
            spread_pips=spread if realistic else 0.0,
        )
        trade = {
            "time": str(ts),
            "signal": snap["signal"],
            "score": snap["score"],
            "order_type": order["type"],
            "entry": order["entry"],
            "sl": order["sl"],
            "tp": order["tp"],
            **sim,
        }
        if snap.get("filters"):
            trade["filters"] = snap["filters"]
        trades.append(trade)

        hold = int(sim.get("bars_held") or sim.get("bars") or step_m5)
        i += max(step_m5, hold + 3)

    wins = sum(1 for t in trades if t.get("status") == "TP_HIT")
    losses = sum(1 for t in trades if t.get("status") == "SL_HIT")
    no_fill = sum(1 for t in trades if t.get("status") == "no_fill")
    expired = sum(1 for t in trades if t.get("status") == "EXPIRED")
    decided = wins + losses
    pnl = round(
        sum(float(t.get("pnl_pips") or 0) for t in trades if t.get("status") in ("TP_HIT", "SL_HIT")),
        1,
    )

    return {
        "ok": True,
        "read_only": True,
        "engine_aligned": True,
        "layers_aligned": list(ENGINE_ALIGNED_LAYERS),
        "layers_count": len(ENGINE_ALIGNED_LAYERS),
        "live_only_skipped": ["correlation_gbp_tick"],
        "realistic": realistic,
        "spread_pips": spread if realistic else 0.0,
        "max_bars_m5": max_bars,
        "note": (
            "Backtest aligné moteur live (~30 couches + session/news/spread/COT) — aucun ordre MT5"
            if realistic
            else "Backtest aligné moteur (filtres off) — aucun ordre MT5"
        ),
        "symbol": symbol,
        "days": days,
        "step_m5": step_m5,
        "min_score": min_score,
        "signals_scanned": signals,
        "skipped": skipped,
        "trades": len(trades),
        "wins": wins,
        "losses": losses,
        "no_fill": no_fill,
        "expired": expired,
        "winrate_pct": round(100.0 * wins / decided, 1) if decided else None,
        "pnl_pips": pnl,
        "recent": trades[-20:],
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }
