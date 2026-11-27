"""
Gate de fiabilité pour le semi-auto.

Par défaut : PAS prêt. Le semi-auto reste verrouillé tant que
journal + critères ne sont pas atteints.
"""

from __future__ import annotations

from typing import Any

from .journal import get_stats

# Seuils volontiers stricts — on préfère attendre
MIN_DECIDED = 40
MIN_WINS = 15
MIN_WINRATE = 50.0


def reliability_gate() -> dict[str, Any]:
    j = get_stats()
    decided = int(j.get("decided_trades") or 0)
    wins = int(j.get("wins") or 0)
    losses = int(j.get("losses") or 0)
    pending = int(j.get("pending_trades") or 0)
    winrate = j.get("winrate_pct")

    checks = [
        {
            "id": "decided",
            "ok": decided >= MIN_DECIDED,
            "label": f"Signaux tranchés ≥ {MIN_DECIDED}",
            "value": decided,
            "need": MIN_DECIDED,
        },
        {
            "id": "wins",
            "ok": wins >= MIN_WINS,
            "label": f"Vrais TP (wins) ≥ {MIN_WINS}",
            "value": wins,
            "need": MIN_WINS,
        },
        {
            "id": "winrate",
            "ok": winrate is not None and float(winrate) >= MIN_WINRATE,
            "label": f"Winrate journal ≥ {MIN_WINRATE:.0f}%",
            "value": winrate,
            "need": MIN_WINRATE,
        },
    ]
    ready = all(c["ok"] for c in checks)
    blockers = [c["label"] for c in checks if not c["ok"]]

    return {
        "ok": True,
        "ready": ready,
        "semi_auto_allowed": ready,
        "checks": checks,
        "blockers": blockers,
        "progress": {
            "decided": decided,
            "need_decided": MIN_DECIDED,
            "wins": wins,
            "need_wins": MIN_WINS,
            "winrate_pct": winrate,
            "need_winrate": MIN_WINRATE,
            "pending": pending,
        },
        "thresholds": {
            "min_decided": MIN_DECIDED,
            "min_wins": MIN_WINS,
            "min_winrate": MIN_WINRATE,
            "live_score_min": 14,
            "limits_only": True,
        },
        "summary": (
            "Fiabilité OK — semi-auto peut prendre les LIMIT seul"
            if ready
            else "Semi-auto verrouillé — fiabilité insuffisante (cases encore rouges)"
        ),
        "journal": {
            "decided": decided,
            "wins": wins,
            "losses": losses,
            "pending": pending,
            "winrate_pct": winrate,
        },
    }
