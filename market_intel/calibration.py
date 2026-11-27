"""
Calibration des poids de couches à partir du journal (TP_HIT / SL_HIT).

Sans assez d'échantillons → poids par défaut (H1×2).
Avec sklearn (si installé) → régression logistique légère.
Sinon → corrélation heuristique win vs loss.

Couches bruyantes (oscillateurs / patterns) plafonnées.
Couches cœur (H1/S-R/session/news) plancherées.
"""

from __future__ import annotations

import json
import math
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "signal_journal.db"
WEIGHTS_PATH = Path(__file__).resolve().parent.parent / "data" / "layer_weights.json"

DEFAULT_WEIGHTS: dict[str, float] = {
    "h1": 2.0,
    "m15": 1.3,
    "bos_choch": 1.25,
    "support_resistance": 1.35,
    "news": 1.5,
    "spread": 1.4,
    "session": 1.25,
    "killzone": 1.15,
    "cot_sentiment": 0.85,
    "momentum_m5": 0.9,
    "volume_m5": 0.95,
}

# Oscillateurs / micro-patterns souvent corrélés aux faux signaux
NOISY_LAYERS = {
    "stochastic",
    "bollinger",
    "rsi_divergence",
    "candles",
    "heikin_ashi",
    "macd",
    "adx",
    "ichimoku",
    "fibonacci",
    "psychological",
    "asian_range",
}

CORE_LAYERS = {
    "h1",
    "m15",
    "support_resistance",
    "bos_choch",
    "session",
    "news",
    "spread",
    "killzone",
    "cot_sentiment",
}

MIN_SAMPLES = 15
WEIGHT_MIN = 0.25
WEIGHT_MAX = 2.8
NOISY_MAX = 0.65
CORE_MIN = 0.95
MUTE_BELOW = 0.32  # poids trop bas → couche ignorée dans weighted_total


def default_weight(layer: str) -> float:
    if layer in NOISY_LAYERS:
        return 0.55
    return float(DEFAULT_WEIGHTS.get(layer, 1.0))


def load_weights() -> dict[str, float]:
    try:
        if WEIGHTS_PATH.exists():
            raw = json.loads(WEIGHTS_PATH.read_text(encoding="utf-8"))
            weights = raw.get("weights") if isinstance(raw, dict) else raw
            if isinstance(weights, dict) and weights:
                return {str(k): float(v) for k, v in weights.items()}
    except Exception:
        pass
    return dict(DEFAULT_WEIGHTS)


def save_weights(weights: dict[str, float], meta: dict[str, Any] | None = None) -> Path:
    WEIGHTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "weights": {k: round(float(v), 3) for k, v in sorted(weights.items())},
        "updated_utc": datetime.now(timezone.utc).isoformat(),
        "meta": meta or {},
    }
    WEIGHTS_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    return WEIGHTS_PATH


def _clip(w: float) -> float:
    return max(WEIGHT_MIN, min(WEIGHT_MAX, float(w)))


def _apply_guards(name: str, w: float) -> float:
    w = _clip(w)
    if name in NOISY_LAYERS:
        w = min(w, NOISY_MAX)
    if name in CORE_LAYERS:
        w = max(w, CORE_MIN)
    return _clip(w)


def _direction(signal: str) -> int:
    return 1 if signal == "BUY" else -1


def _layer_votes_from_payload(payload: dict, signal: str) -> dict[str, float]:
    """Préfère layers stockées ; sinon proxies depuis les blocs connus."""
    layers = payload.get("layers")
    out: dict[str, float] = {}
    if isinstance(layers, dict) and layers:
        for name, data in layers.items():
            if isinstance(data, dict) and "votes" in data:
                out[str(name)] = float(data.get("votes") or 0)
            elif isinstance(data, (int, float)):
                out[str(name)] = float(data)
        return out

    bos = (payload.get("bos_m15") or {}).get("event") or "NONE"
    if bos == "BOS":
        out["bos_choch"] = 2.0 * _direction(signal)
    elif bos == "CHOCH":
        out["bos_choch"] = 1.0 * _direction(signal)
    else:
        out["bos_choch"] = 0.0

    sess = payload.get("session") or {}
    out["session"] = 1.0 if sess.get("trade_ok") else -1.0
    news = payload.get("news") or {}
    out["news"] = float(news.get("votes") or (0 if news.get("ok", True) else -2))
    spread = payload.get("spread") or {}
    out["spread"] = float(spread.get("votes") or (0 if spread.get("ok", True) else -2))
    vol = payload.get("volume_m5") or {}
    state = str(vol.get("state") or "").upper()
    out["volume_m5"] = 1.0 if state == "NORMAL" else (-1.0 if state == "FAIBLE" else 0.0)
    cot = payload.get("cot_sentiment") or {}
    if cot:
        out["cot_sentiment"] = float(cot.get("votes") or 0)
    score = float(payload.get("score") or 0)
    out["h1"] = 2.0 if abs(score) >= 12 else (1.0 if abs(score) >= 8 else 0.0)
    out["h1"] *= _direction(signal)
    return out


def _fetch_decided(db_path: Path = DEFAULT_DB) -> list[dict[str, Any]]:
    if not db_path.exists():
        return []
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        rows = conn.execute(
            """
            SELECT signal, score, outcome, payload_json, id
            FROM signals
            WHERE signal IN ('BUY', 'SELL')
              AND outcome IN ('TP_HIT', 'SL_HIT')
            ORDER BY id DESC
            LIMIT 500
            """
        ).fetchall()
    finally:
        conn.close()

    out = []
    for idx, r in enumerate(rows):
        try:
            payload = json.loads(r["payload_json"] or "{}")
        except Exception:
            payload = {}
        # Plus récent = poids plus élevé (idx 0 = plus récent)
        recency = math.exp(-idx / 120.0)
        out.append(
            {
                "signal": r["signal"],
                "score": r["score"],
                "outcome": r["outcome"],
                "y": 1 if r["outcome"] == "TP_HIT" else 0,
                "layers": _layer_votes_from_payload(payload, r["signal"]),
                "recency": recency,
                "abs_score": abs(float(r["score"] or 0)),
            }
        )
    return out


def _layer_quality(samples: list[dict[str, Any]], layer_names: list[str]) -> list[dict[str, Any]]:
    """Delta win−loss (feature alignée trade) → utile pour UI feedback."""
    quality: list[dict[str, Any]] = []
    for name in layer_names:
        win_vals: list[float] = []
        loss_vals: list[float] = []
        for s in samples:
            d = _direction(s["signal"])
            v = float(s["layers"].get(name, 0.0)) * d
            if s["y"] == 1:
                win_vals.append(v)
            else:
                loss_vals.append(v)
        if not win_vals and not loss_vals:
            continue
        win_m = sum(win_vals) / len(win_vals) if win_vals else 0.0
        loss_m = sum(loss_vals) / len(loss_vals) if loss_vals else 0.0
        delta = win_m - loss_m
        quality.append(
            {
                "layer": name,
                "delta": round(delta, 3),
                "noisy": name in NOISY_LAYERS,
                "core": name in CORE_LAYERS,
                "hint": (
                    "utile"
                    if delta > 0.15
                    else ("bruyante" if delta < -0.1 else "neutre")
                ),
            }
        )
    quality.sort(key=lambda x: x["delta"])
    return quality


def calibrate_from_journal(
    db_path: Path = DEFAULT_DB,
    *,
    min_samples: int = MIN_SAMPLES,
) -> dict[str, Any]:
    samples = _fetch_decided(db_path)
    # Focus calibration sur scores ≥ 11 (les 8-10 tirent le modèle vers le bruit)
    focused = [s for s in samples if s.get("abs_score", 0) >= 11] or samples
    n = len(focused)
    wins = sum(1 for s in focused if s["y"] == 1)
    losses = n - wins
    all_n = len(samples)

    if n < min_samples:
        weights = load_weights()
        return {
            "ok": True,
            "calibrated": False,
            "reason": f"Pas assez d'échantillons tranchés ({n} < {min_samples})",
            "samples": n,
            "samples_all": all_n,
            "wins": wins,
            "losses": losses,
            "weights": weights,
            "method": "default",
        }

    layer_names = sorted({k for s in focused for k in s["layers"]})
    X: list[list[float]] = []
    y: list[int] = []
    sample_w: list[float] = []
    for s in focused:
        d = _direction(s["signal"])
        X.append([float(s["layers"].get(name, 0.0)) * d for name in layer_names])
        y.append(int(s["y"]))
        sample_w.append(float(s.get("recency") or 1.0))

    method = "heuristic"
    coefs: dict[str, float] = {}

    try:
        from sklearn.linear_model import LogisticRegression  # type: ignore
        import numpy as np  # type: ignore

        if wins >= 5 and losses >= 5:
            clf = LogisticRegression(max_iter=500, class_weight="balanced")
            clf.fit(np.array(X), np.array(y), sample_weight=np.array(sample_w))
            raw = clf.coef_[0]
            for name, c in zip(layer_names, raw):
                coefs[name] = _clip(1.0 + float(c))
            method = "sklearn_logreg_recency"
    except Exception:
        method = "heuristic"

    if method == "heuristic":
        for i, name in enumerate(layer_names):
            win_vals = [X[j][i] * sample_w[j] for j, yy in enumerate(y) if yy == 1]
            loss_vals = [X[j][i] * sample_w[j] for j, yy in enumerate(y) if yy == 0]
            win_m = sum(win_vals) / len(win_vals) if win_vals else 0.0
            loss_m = sum(loss_vals) / len(loss_vals) if loss_vals else 0.0
            delta = win_m - loss_m
            coefs[name] = _clip(1.0 + 0.45 * delta)

    weights = {k: default_weight(k) for k in set(DEFAULT_WEIGHTS) | set(layer_names) | NOISY_LAYERS}
    for name, w in coefs.items():
        base = default_weight(name)
        # Couches bruyantes : tire plus fort vers le bas
        blend = 0.35 * base + 0.65 * w if name in NOISY_LAYERS else 0.45 * base + 0.55 * w
        weights[name] = _apply_guards(name, blend)

    # Toujours appliquer les gardes sur toutes les couches connues
    for name in list(weights.keys()):
        weights[name] = _apply_guards(name, weights[name])

    # Forcer un plafond net sur les couches très négatives
    quality = _layer_quality(focused, layer_names)
    for q in quality:
        if q["hint"] == "bruyante":
            name = q["layer"]
            weights[name] = _apply_guards(name, min(weights.get(name, 0.5), 0.45))

    if wins == 0 and losses >= min_samples:
        for name in ("bos_choch", "displacement", "liquidity_sweep", "momentum_m5"):
            weights[name] = _apply_guards(name, weights.get(name, 1.0) * 0.7)
        method = f"{method}+no_win_penalty"

    muted = sorted([k for k, v in weights.items() if float(v) < MUTE_BELOW])

    meta = {
        "samples": n,
        "samples_all": all_n,
        "wins": wins,
        "losses": losses,
        "method": method,
        "layers_used": layer_names,
        "muted_layers": muted,
        "noisy_cap": NOISY_MAX,
        "core_floor": CORE_MIN,
        "focus_min_score": 11,
        "layer_quality": quality[:12],
    }
    save_weights(weights, meta)
    return {
        "ok": True,
        "calibrated": True,
        "samples": n,
        "samples_all": all_n,
        "wins": wins,
        "losses": losses,
        "weights": weights,
        "method": method,
        "muted_layers": muted,
        "layer_quality": quality,
        "path": str(WEIGHTS_PATH),
    }


def weighted_total(layers: dict[str, dict], weights: dict[str, float] | None = None) -> float:
    w = weights or load_weights()
    total = 0.0
    for name, data in layers.items():
        votes = float((data or {}).get("votes") or 0)
        ww = float(w.get(name, default_weight(name)))
        if ww < MUTE_BELOW:
            continue
        total += votes * ww
    return total


def weights_status() -> dict[str, Any]:
    weights = load_weights()
    meta: dict[str, Any] = {}
    try:
        if WEIGHTS_PATH.exists():
            raw = json.loads(WEIGHTS_PATH.read_text(encoding="utf-8"))
            meta = raw.get("meta") or {}
            meta["updated_utc"] = raw.get("updated_utc")
    except Exception:
        pass
    return {"ok": True, "weights": weights, "meta": meta, "path": str(WEIGHTS_PATH)}
