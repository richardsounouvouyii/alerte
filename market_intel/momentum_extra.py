"""
Indicateurs de momentum avancés :
- MACD
- ADX (force de tendance)
- Bollinger (squeeze / band walk)
- Divergence RSI vs prix
"""

from __future__ import annotations

import pandas as pd

from .indicators import ema, rsi


def macd(series: pd.Series, fast: int = 12, slow: int = 26, signal: int = 9) -> pd.DataFrame:
    ef = ema(series, fast)
    es = ema(series, slow)
    line = ef - es
    sig = ema(line, signal)
    hist = line - sig
    return pd.DataFrame({"macd": line, "signal": sig, "hist": hist})


def adx(df: pd.DataFrame, period: int = 14) -> pd.Series:
    high = df["high"]
    low = df["low"]
    close = df["close"]
    up = high.diff()
    down = -low.diff()
    plus_dm = up.where((up > down) & (up > 0), 0.0)
    minus_dm = down.where((down > up) & (down > 0), 0.0)
    tr = pd.concat(
        [
            (high - low).abs(),
            (high - close.shift(1)).abs(),
            (low - close.shift(1)).abs(),
        ],
        axis=1,
    ).max(axis=1)
    atr = tr.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()
    plus_di = 100 * plus_dm.ewm(alpha=1 / period, min_periods=period, adjust=False).mean() / atr
    minus_di = 100 * minus_dm.ewm(alpha=1 / period, min_periods=period, adjust=False).mean() / atr
    dx = ((plus_di - minus_di).abs() / (plus_di + minus_di).replace(0, pd.NA)) * 100
    return dx.ewm(alpha=1 / period, min_periods=period, adjust=False).mean()


def bollinger(series: pd.Series, period: int = 20, n_std: float = 2.0) -> pd.DataFrame:
    mid = series.rolling(period).mean()
    std = series.rolling(period).std()
    upper = mid + n_std * std
    lower = mid - n_std * std
    width = (upper - lower) / mid.replace(0, pd.NA)
    return pd.DataFrame({"mid": mid, "upper": upper, "lower": lower, "width": width})


def analyze_macd(df: pd.DataFrame) -> dict:
    m = macd(df["close"])
    hist = float(m["hist"].iloc[-1])
    prev = float(m["hist"].iloc[-2])
    line = float(m["macd"].iloc[-1])
    sig = float(m["signal"].iloc[-1])

    votes = 0
    if hist > 0 and hist > prev:
        bias = "BULLISH"
        votes = 1
        note = f"MACD haussier (hist={hist:.6f}, croissant)"
    elif hist < 0 and hist < prev:
        bias = "BEARISH"
        votes = -1
        note = f"MACD baissier (hist={hist:.6f}, décroissant)"
    elif line > sig and hist > 0:
        bias = "BULLISH"
        votes = 1
        note = "MACD au-dessus du signal"
    elif line < sig and hist < 0:
        bias = "BEARISH"
        votes = -1
        note = "MACD sous le signal"
    else:
        bias = "NEUTRE"
        note = "MACD mixte / transition"

    # Cross detection
    if m["macd"].iloc[-2] <= m["signal"].iloc[-2] and line > sig:
        note = "Croisement MACD haussier"
        votes = 2
        bias = "BULLISH"
    elif m["macd"].iloc[-2] >= m["signal"].iloc[-2] and line < sig:
        note = "Croisement MACD baissier"
        votes = -2
        bias = "BEARISH"

    return {
        "bias": bias,
        "hist": round(hist, 6),
        "macd": round(line, 6),
        "signal": round(sig, 6),
        "note": note,
        "votes": votes,
    }


def analyze_adx(df: pd.DataFrame) -> dict:
    series = adx(df)
    val = float(series.iloc[-1])
    if val >= 25:
        state = "TENDANCE_FORTE"
        note = f"ADX={val:.1f} → tendance assez forte (les breakouts valent plus)"
        votes = 1  # favorise suivre la structure, pas contrarian
    elif val <= 18:
        state = "RANGE"
        note = f"ADX={val:.1f} → marché en range (moins fiable pour suivre la tendance)"
        votes = -1
    else:
        state = "TRANSITION"
        note = f"ADX={val:.1f} → force de tendance moyenne"
        votes = 0
    return {"adx": round(val, 2), "state": state, "note": note, "votes": votes}


def analyze_bollinger(df: pd.DataFrame) -> dict:
    bb = bollinger(df["close"])
    price = float(df["close"].iloc[-1])
    upper = float(bb["upper"].iloc[-1])
    lower = float(bb["lower"].iloc[-1])
    mid = float(bb["mid"].iloc[-1])
    width = float(bb["width"].iloc[-1])
    avg_width = float(bb["width"].iloc[-30:].mean())

    votes = 0
    if width < avg_width * 0.7:
        state = "SQUEEZE"
        note = "Bollinger squeeze → compression, breakout probable bientôt"
        votes = 0
    elif price >= upper:
        state = "UPPER_BAND"
        note = "Prix sur bande haute Bollinger → extension / risque de rejet"
        votes = -1
    elif price <= lower:
        state = "LOWER_BAND"
        note = "Prix sur bande basse Bollinger → extension / risque de rebond"
        votes = 1
    else:
        state = "INSIDE"
        note = "Prix dans les bandes Bollinger"
        votes = 0

    return {
        "state": state,
        "upper": round(upper, 5),
        "lower": round(lower, 5),
        "mid": round(mid, 5),
        "width": round(width, 5),
        "note": note,
        "votes": votes,
    }


def rsi_divergence(df: pd.DataFrame, lookback: int = 30) -> dict:
    """
    Divergence simplifiée :
    - prix LL mais RSI HL → bullish divergence
    - prix HH mais RSI LH → bearish divergence
    """
    if len(df) < lookback + 5:
        return {"type": "NONE", "note": "Historique insuffisant pour divergence", "votes": 0}

    window = df.iloc[-lookback:]
    price = window["close"]
    r = rsi(price, 14) if "rsi" not in window.columns else window["rsi"]

    p_min_i = int(price.idxmin()) if hasattr(price, "idxmin") else price.values.argmin()
    p_max_i = int(price.idxmax()) if hasattr(price, "idxmax") else price.values.argmax()

    # Utiliser positions locales
    lows_idx = price.nsmallest(2).index.tolist()
    highs_idx = price.nlargest(2).index.tolist()

    typ = "NONE"
    note = "Pas de divergence RSI claire"
    votes = 0

    if len(lows_idx) == 2:
        i1, i2 = sorted(lows_idx)
        if price.loc[i2] < price.loc[i1] and r.loc[i2] > r.loc[i1]:
            typ = "BULLISH"
            note = "Divergence haussière RSI (prix LL, RSI HL) → possible rebond"
            votes = 2

    if len(highs_idx) == 2:
        i1, i2 = sorted(highs_idx)
        if price.loc[i2] > price.loc[i1] and r.loc[i2] < r.loc[i1]:
            # Priorité si plus récente / plus forte : on remplace si déjà bullish lointain
            typ = "BEARISH"
            note = "Divergence baissière RSI (prix HH, RSI LH) → possible rejet"
            votes = -2

    return {"type": typ, "note": note, "votes": votes}
