"""
Méthodes utilisées par beaucoup de traders pro / ICT / institutional-style :

- Ichimoku Kinko Hyo
- Stochastic
- Heikin Ashi (filtre de tendance)
- VWAP de session (proxy tick volume)
- Killzones ICT (London Open / NY Open / London Close)
- Asian Range breakout
- Liquidity sweeps (equal highs/lows)
- Premium / Discount (dealing range)
- Displacement (bougie d'impulsion)
- Filtre de spread MT5
- Corrélation EURUSD vs GBPUSD (proxy risque USD)
"""

from __future__ import annotations

from datetime import datetime, timezone

import MetaTrader5 as mt5
import pandas as pd

from .structure import SwingPoint


# ---------------------------------------------------------------------------
# Ichimoku
# ---------------------------------------------------------------------------
def ichimoku(df: pd.DataFrame) -> dict:
    high, low, close = df["high"], df["low"], df["close"]
    tenkan = (high.rolling(9).max() + low.rolling(9).min()) / 2
    kijun = (high.rolling(26).max() + low.rolling(26).min()) / 2
    span_a = ((tenkan + kijun) / 2).shift(26)
    span_b = ((high.rolling(52).max() + low.rolling(52).min()) / 2).shift(26)
    chikou = close.shift(-26)

    i = -1
    price = float(close.iloc[i])
    t = float(tenkan.iloc[i])
    k = float(kijun.iloc[i])
    sa = float(span_a.iloc[i]) if pd.notna(span_a.iloc[i]) else price
    sb = float(span_b.iloc[i]) if pd.notna(span_b.iloc[i]) else price
    cloud_top = max(sa, sb)
    cloud_bot = min(sa, sb)

    votes = 0
    if price > cloud_top and t > k:
        bias = "BULLISH"
        votes = 2
        note = f"Ichimoku haussier : prix au-dessus du nuage, Tenkan({t:.5f})>Kijun({k:.5f})"
    elif price < cloud_bot and t < k:
        bias = "BEARISH"
        votes = -2
        note = f"Ichimoku baissier : prix sous le nuage, Tenkan({t:.5f})<Kijun({k:.5f})"
    elif price > cloud_top:
        bias = "BULLISH"
        votes = 1
        note = "Prix au-dessus du nuage Ichimoku (biais haussier modéré)"
    elif price < cloud_bot:
        bias = "BEARISH"
        votes = -1
        note = "Prix sous le nuage Ichimoku (biais baissier modéré)"
    else:
        bias = "NEUTRE"
        note = "Prix dans le nuage Ichimoku → zone d'équilibre / WAIT"

    return {
        "bias": bias,
        "tenkan": round(t, 5),
        "kijun": round(k, 5),
        "cloud_top": round(cloud_top, 5),
        "cloud_bottom": round(cloud_bot, 5),
        "note": note,
        "votes": votes,
    }


# ---------------------------------------------------------------------------
# Stochastic
# ---------------------------------------------------------------------------
def stochastic(df: pd.DataFrame, k_period: int = 14, d_period: int = 3) -> dict:
    low_min = df["low"].rolling(k_period).min()
    high_max = df["high"].rolling(k_period).max()
    k = 100 * (df["close"] - low_min) / (high_max - low_min).replace(0, pd.NA)
    d = k.rolling(d_period).mean()
    k_v, d_v = float(k.iloc[-1]), float(d.iloc[-1])
    k_prev, d_prev = float(k.iloc[-2]), float(d.iloc[-2])

    votes = 0
    if k_v < 20 and k_prev <= d_prev and k_v > d_v:
        bias = "BULLISH"
        votes = 2
        note = f"Stochastic croisement haussier en survente (K={k_v:.1f})"
    elif k_v > 80 and k_prev >= d_prev and k_v < d_v:
        bias = "BEARISH"
        votes = -2
        note = f"Stochastic croisement baissier en surachat (K={k_v:.1f})"
    elif k_v < 20:
        bias = "BULLISH"
        votes = 1
        note = f"Stochastic en survente (K={k_v:.1f})"
    elif k_v > 80:
        bias = "BEARISH"
        votes = -1
        note = f"Stochastic en surachat (K={k_v:.1f})"
    else:
        bias = "NEUTRE"
        note = f"Stochastic neutre (K={k_v:.1f}, D={d_v:.1f})"

    return {"bias": bias, "k": round(k_v, 2), "d": round(d_v, 2), "note": note, "votes": votes}


# ---------------------------------------------------------------------------
# Heikin Ashi filter
# ---------------------------------------------------------------------------
def heikin_ashi_trend(df: pd.DataFrame, lookback: int = 5) -> dict:
    ha = df.copy()
    ha_close = (df["open"] + df["high"] + df["low"] + df["close"]) / 4
    ha_open = ha_close.copy()
    for i in range(1, len(df)):
        ha_open.iloc[i] = (ha_open.iloc[i - 1] + ha_close.iloc[i - 1]) / 2
    bull = int((ha_close.iloc[-lookback:] > ha_open.iloc[-lookback:]).sum())
    bear = lookback - bull

    if bull == lookback:
        bias, votes = "BULLISH", 2
        note = f"Heikin Ashi : {lookback} bougies haussières d'affilée"
    elif bear == lookback:
        bias, votes = "BEARISH", -2
        note = f"Heikin Ashi : {lookback} bougies baissières d'affilée"
    elif bull >= lookback - 1:
        bias, votes = "BULLISH", 1
        note = "Heikin Ashi majoritairement haussier"
    elif bear >= lookback - 1:
        bias, votes = "BEARISH", -1
        note = "Heikin Ashi majoritairement baissier"
    else:
        bias, votes = "NEUTRE", 0
        note = "Heikin Ashi mixte → pas de filtre clair"

    return {"bias": bias, "bull_count": bull, "bear_count": bear, "note": note, "votes": votes}


# ---------------------------------------------------------------------------
# Session VWAP (tick volume proxy)
# ---------------------------------------------------------------------------
def session_vwap(df: pd.DataFrame) -> dict:
    if "tick_volume" not in df.columns or len(df) < 20:
        return {"vwap": None, "note": "VWAP indisponible", "votes": 0, "bias": "NEUTRE"}

    now = df["time"].iloc[-1]
    # Session courante approximative : depuis 00:00 UTC du jour
    day_start = pd.Timestamp(year=now.year, month=now.month, day=now.day, tz="UTC")
    sess = df[df["time"] >= day_start].copy()
    if len(sess) < 5:
        sess = df.tail(48).copy()

    typical = (sess["high"] + sess["low"] + sess["close"]) / 3
    vol = sess["tick_volume"].astype(float)
    vwap = float((typical * vol).sum() / vol.sum()) if vol.sum() else float(typical.iloc[-1])
    price = float(df["close"].iloc[-1])
    dist_pips = (price - vwap) / 0.0001

    if price > vwap and dist_pips > 3:
        bias, votes = "BULLISH", 1
        note = f"Prix au-dessus VWAP session ({vwap:.5f}, +{dist_pips:.1f} pips)"
    elif price < vwap and dist_pips < -3:
        bias, votes = "BEARISH", -1
        note = f"Prix sous VWAP session ({vwap:.5f}, {dist_pips:.1f} pips)"
    else:
        bias, votes = "NEUTRE", 0
        note = f"Prix proche du VWAP ({vwap:.5f})"

    return {"vwap": round(vwap, 5), "bias": bias, "dist_pips": round(dist_pips, 1), "note": note, "votes": votes}


# ---------------------------------------------------------------------------
# ICT Killzones
# ---------------------------------------------------------------------------
def ict_killzone(now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    h, m = now.hour, now.minute
    mins = h * 60 + m

    # Fenêtres UTC approximatives (pro-style)
    zones = [
        ("ASIAN_RANGE", 0 * 60, 7 * 60, 0, "Construction du range asiatique"),
        ("LONDON_OPEN_KZ", 7 * 60, 10 * 60, 2, "Killzone London Open — volatilité EUR forte"),
        ("NY_OPEN_KZ", 12 * 60, 15 * 60, 2, "Killzone New York Open — overlap + news US"),
        ("LONDON_CLOSE_KZ", 15 * 60, 17 * 60, 1, "London Close — prises de profits / retournements"),
    ]

    for name, start, end, quality, note in zones:
        if start <= mins < end:
            trade_ok = name != "ASIAN_RANGE"
            votes = quality if trade_ok else -1
            return {
                "name": name,
                "quality": quality,
                "trade_ok": trade_ok,
                "note": note,
                "votes": votes,
                "hour_utc": h,
            }

    return {
        "name": "NO_KILLZONE",
        "quality": 0,
        "trade_ok": True,
        "note": "Hors killzone ICT majeure — setups possibles mais moins idéaux",
        "votes": 0,
        "hour_utc": h,
    }


# ---------------------------------------------------------------------------
# Asian Range
# ---------------------------------------------------------------------------
def asian_range(df_m15_or_m5: pd.DataFrame, price: float) -> dict:
    """High/Low de 00:00–07:00 UTC du jour, puis état breakout/inside."""
    now = df_m15_or_m5["time"].iloc[-1]
    day0 = pd.Timestamp(year=now.year, month=now.month, day=now.day, tz="UTC")
    asia_end = day0 + pd.Timedelta(hours=7)
    asia = df_m15_or_m5[(df_m15_or_m5["time"] >= day0) & (df_m15_or_m5["time"] < asia_end)]
    if len(asia) < 3:
        # fallback : 7h de bougies M15 ≈ 28 barres
        asia = df_m15_or_m5.tail(28)

    hi = float(asia["high"].max())
    lo = float(asia["low"].min())
    mid = (hi + lo) / 2

    if price > hi:
        state, votes = "BREAK_UP", 2
        note = f"Cassure haussière du range asiatique (H={hi:.5f})"
    elif price < lo:
        state, votes = "BREAK_DOWN", -2
        note = f"Cassure baissière du range asiatique (L={lo:.5f})"
    else:
        state, votes = "INSIDE", 0
        note = f"Prix dans le range asiatique [{lo:.5f} – {hi:.5f}]"

    return {
        "high": round(hi, 5),
        "low": round(lo, 5),
        "mid": round(mid, 5),
        "state": state,
        "note": note,
        "votes": votes,
    }


# ---------------------------------------------------------------------------
# Liquidity sweeps
# ---------------------------------------------------------------------------
def liquidity_sweep(df: pd.DataFrame, swings: list[SwingPoint], atr: float) -> dict:
    """
    Sweep = mèche qui casse un equal high/low puis close de l'autre côté
    (chasse de stops puis rejet).
    """
    if len(df) < 5 or not swings:
        return {"type": "NONE", "note": "Pas de liquidity sweep", "votes": 0}

    last = df.iloc[-1]
    prev_swings_high = [s.price for s in swings if s.kind == "high"][-4:]
    prev_swings_low = [s.price for s in swings if s.kind == "low"][-4:]
    tol = max(atr * 0.15, 0.00008)

    # Equal highs / lows
    eq_high = None
    for i, a in enumerate(prev_swings_high):
        for b in prev_swings_high[i + 1 :]:
            if abs(a - b) <= tol:
                eq_high = (a + b) / 2
    eq_low = None
    for i, a in enumerate(prev_swings_low):
        for b in prev_swings_low[i + 1 :]:
            if abs(a - b) <= tol:
                eq_low = (a + b) / 2

    hi, lo, o, c = float(last["high"]), float(last["low"]), float(last["open"]), float(last["close"])
    level = eq_high or (prev_swings_high[-1] if prev_swings_high else None)
    level_l = eq_low or (prev_swings_low[-1] if prev_swings_low else None)

    if level is not None and hi > level and c < level and c < o:
        return {
            "type": "SELL_SIDE_SWEEP",
            "level": round(level, 5),
            "note": f"Liquidity sweep des highs @ {level:.5f} puis rejet → bias SELL",
            "votes": -2,
            "equal_high": round(eq_high, 5) if eq_high else None,
            "equal_low": round(eq_low, 5) if eq_low else None,
        }
    if level_l is not None and lo < level_l and c > level_l and c > o:
        return {
            "type": "BUY_SIDE_SWEEP",
            "level": round(level_l, 5),
            "note": f"Liquidity sweep des lows @ {level_l:.5f} puis rejet → bias BUY",
            "votes": 2,
            "equal_high": round(eq_high, 5) if eq_high else None,
            "equal_low": round(eq_low, 5) if eq_low else None,
        }

    note = "Pas de sweep de liquidité clair"
    if eq_high:
        note += f" | equal highs ~{eq_high:.5f}"
    if eq_low:
        note += f" | equal lows ~{eq_low:.5f}"
    return {
        "type": "NONE",
        "level": None,
        "note": note,
        "votes": 0,
        "equal_high": round(eq_high, 5) if eq_high else None,
        "equal_low": round(eq_low, 5) if eq_low else None,
    }


# ---------------------------------------------------------------------------
# Premium / Discount
# ---------------------------------------------------------------------------
def premium_discount(swings: list[SwingPoint], price: float) -> dict:
    """
    Dealing range = dernier swing low → swing high.
    Au-dessus de 50% = premium (chercher SELL), en-dessous = discount (chercher BUY).
    """
    highs = [s for s in swings if s.kind == "high"]
    lows = [s for s in swings if s.kind == "low"]
    if not highs or not lows:
        return {"zone": "UNKNOWN", "note": "Dealing range indisponible", "votes": 0, "eq": None}

    # Range le plus récent cohérent
    hi = highs[-1].price
    lo = lows[-1].price
    if hi < lo:
        hi, lo = max(hi, lo), min(hi, lo)
    # Étendre avec swings récents
    recent = swings[-8:]
    hi = max(s.price for s in recent if s.kind == "high") if any(s.kind == "high" for s in recent) else hi
    lo = min(s.price for s in recent if s.kind == "low") if any(s.kind == "low" for s in recent) else lo
    if hi == lo:
        return {"zone": "UNKNOWN", "note": "Range nul", "votes": 0, "eq": None}

    eq = (hi + lo) / 2
    pos = (price - lo) / (hi - lo)

    if pos > 1:
        zone, votes = "PREMIUM", -1
        note = f"Prix au-dessus du dealing range ({pos:.0%}) → zone premium extrême"
    elif pos < 0:
        zone, votes = "DISCOUNT", 1
        note = f"Prix sous le dealing range ({pos:.0%}) → discount extrême / extension"
    elif pos >= 0.7:
        zone, votes = "PREMIUM", -1
        note = f"Prix en PREMIUM ({pos:.0%} du range) → privilégier SELL / éviter BUY"
    elif pos <= 0.3:
        zone, votes = "DISCOUNT", 1
        note = f"Prix en DISCOUNT ({pos:.0%} du range) → privilégier BUY / éviter SELL"
    else:
        zone, votes = "EQUILIBRIUM", 0
        note = f"Prix près de l'équilibre ({pos:.0%}) → moins d'edge directionnel"

    return {
        "zone": zone,
        "eq": round(eq, 5),
        "range_high": round(hi, 5),
        "range_low": round(lo, 5),
        "position": round(pos, 3),
        "note": note,
        "votes": votes,
    }


# ---------------------------------------------------------------------------
# Displacement
# ---------------------------------------------------------------------------
def displacement(df: pd.DataFrame) -> dict:
    """Grande bougie corporelle vs ATR = déplacement institutionnel."""
    if "atr" not in df.columns or len(df) < 5:
        return {"type": "NONE", "note": "Displacement indisponible", "votes": 0}

    last = df.iloc[-1]
    body = abs(float(last["close"]) - float(last["open"]))
    atr = float(last["atr"])
    ratio = body / atr if atr else 0

    if ratio >= 1.5 and float(last["close"]) > float(last["open"]):
        return {
            "type": "BULLISH",
            "ratio": round(ratio, 2),
            "note": f"Displacement haussier fort (corps={ratio:.2f}×ATR)",
            "votes": 2,
        }
    if ratio >= 1.5 and float(last["close"]) < float(last["open"]):
        return {
            "type": "BEARISH",
            "ratio": round(ratio, 2),
            "note": f"Displacement baissier fort (corps={ratio:.2f}×ATR)",
            "votes": -2,
        }
    return {
        "type": "NONE",
        "ratio": round(ratio, 2),
        "note": f"Pas de displacement (corps={ratio:.2f}×ATR)",
        "votes": 0,
    }


# ---------------------------------------------------------------------------
# Spread filter
# ---------------------------------------------------------------------------
def spread_filter(symbol: str, max_points: int = 25) -> dict:
    tick = mt5.symbol_info_tick(symbol)
    info = mt5.symbol_info(symbol)
    if tick is None or info is None:
        return {"ok": True, "spread_points": None, "note": "Spread illisible", "votes": 0}

    spread_points = int(round((tick.ask - tick.bid) / info.point))
    # Exness EURUSDm souvent ~10-20 points (5 digits)
    if spread_points > max_points:
        return {
            "ok": False,
            "spread_points": spread_points,
            "spread_price": round(tick.ask - tick.bid, 5),
            "note": f"Spread trop large ({spread_points} points) → ne pas trader",
            "votes": -3,
        }
    return {
        "ok": True,
        "spread_points": spread_points,
        "spread_price": round(tick.ask - tick.bid, 5),
        "note": f"Spread acceptable ({spread_points} points)",
        "votes": 0 if spread_points <= 15 else -1,
    }


# ---------------------------------------------------------------------------
# Correlation EURUSD vs GBPUSD (USD risk proxy)
# ---------------------------------------------------------------------------
def usd_correlation_proxy(symbol_eur: str) -> dict:
    """
    Si GBPUSD baisse aussi fortement, pression USD globale → conforte SELL EURUSD.
    Si divergence (EUR↓ GBP↑) → prudence.
    """
    candidates = ["GBPUSDm", "GBPUSD"]
    gbp = None
    for name in candidates:
        info = mt5.symbol_info(name)
        if info is not None:
            if not info.visible:
                mt5.symbol_select(name, True)
            gbp = name
            break
    if gbp is None:
        return {"note": "GBPUSD indisponible pour corrélation", "votes": 0, "bias": "NEUTRE"}

    e = mt5.copy_rates_from_pos(symbol_eur, mt5.TIMEFRAME_M15, 0, 20)
    g = mt5.copy_rates_from_pos(gbp, mt5.TIMEFRAME_M15, 0, 20)
    if e is None or g is None or len(e) < 10 or len(g) < 10:
        return {"note": "Historique corrélation insuffisant", "votes": 0, "bias": "NEUTRE"}

    e_chg = float(e[-1]["close"] - e[0]["close"]) / 0.0001
    g_chg = float(g[-1]["close"] - g[0]["close"]) / 0.0001

    # Même direction = corrélation USD confirmée
    if e_chg < -5 and g_chg < -5:
        return {
            "bias": "BEARISH_USD_RISK",
            "eur_pips": round(e_chg, 1),
            "gbp_pips": round(g_chg, 1),
            "note": f"Corrélation : EUR et GBP baissent ensemble (USD fort) EUR={e_chg:.1f}p GBP={g_chg:.1f}p",
            "votes": -1,
            "pair": gbp,
        }
    if e_chg > 5 and g_chg > 5:
        return {
            "bias": "BULLISH_USD_RISK",
            "eur_pips": round(e_chg, 1),
            "gbp_pips": round(g_chg, 1),
            "note": f"Corrélation : EUR et GBP montent ensemble (USD faible) EUR={e_chg:.1f}p GBP={g_chg:.1f}p",
            "votes": 1,
            "pair": gbp,
        }
    if (e_chg < -5 and g_chg > 5) or (e_chg > 5 and g_chg < -5):
        return {
            "bias": "DIVERGENCE",
            "eur_pips": round(e_chg, 1),
            "gbp_pips": round(g_chg, 1),
            "note": f"Divergence EUR/GBP (mouvement EUR moins fiable) EUR={e_chg:.1f}p GBP={g_chg:.1f}p",
            "votes": 0,
            "pair": gbp,
        }
    return {
        "bias": "NEUTRE",
        "eur_pips": round(e_chg, 1),
        "gbp_pips": round(g_chg, 1),
        "note": f"Corrélation neutre EUR={e_chg:.1f}p GBP={g_chg:.1f}p",
        "votes": 0,
        "pair": gbp,
    }
