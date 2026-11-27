"""
Feedback modèle : journal + stats Bilan (paper) → conseils actionnables.
"""

from __future__ import annotations

from typing import Any

from .calibration import weights_status
from .journal import get_stats


def build_model_feedback(lab_stats: dict | None = None) -> dict[str, Any]:
    journal = get_stats()
    weights = weights_status()
    tips: list[dict[str, str]] = []
    severity = "info"  # info | warning | success | error

    decided = int(journal.get("decided_trades") or 0)
    wins = int(journal.get("wins") or 0)
    losses = int(journal.get("losses") or 0)
    winrate = journal.get("winrate_pct")
    pending = int(journal.get("pending_trades") or 0)

    if decided == 0:
        tips.append(
            {
                "tone": "info",
                "text": "Pas encore assez de signaux tranchés (TP/SL) dans le journal pour juger le modèle.",
            }
        )
    elif winrate is not None and winrate < 35:
        severity = "error"
        tips.append(
            {
                "tone": "error",
                "text": (
                    f"Winrate journal faible ({winrate}% sur {decided}). "
                    "Serre le Live (|score|≥14) et laisse la calibration baisser les couches bruyantes."
                ),
            }
        )
    elif winrate is not None and winrate < 50:
        severity = "warning"
        tips.append(
            {
                "tone": "warning",
                "text": (
                    f"Winrate journal ({winrate}% sur {decided}) — "
                    "seuil |score|≥11 + COT actifs ; les 8–10 (≈0% WR) ne passent plus."
                ),
            }
        )
    elif winrate is not None:
        severity = "success"
        tips.append(
            {
                "tone": "success",
                "text": f"Winrate journal correct ({winrate}% sur {decided}). Continue à journaliser.",
            }
        )

    if losses >= 20 and wins == 0:
        severity = "error"
        tips.append(
            {
                "tone": "error",
                "text": "Beaucoup de SL_HIT sans TP_HIT — le modèle overfire : préfère WAIT / Limits stricts.",
            }
        )

    if pending >= 5:
        tips.append(
            {
                "tone": "warning" if pending >= 15 else "info",
                "text": (
                    f"{pending} signaux encore PENDING — l’auto-évaluation "
                    "tranche TP/SL pour débloquer la fiabilité semi-auto."
                ),
            }
        )

    lab = lab_stats or {}
    missed = int(lab.get("missedWins") or 0)
    dodged = int(lab.get("dodged") or 0)
    judged = int(lab.get("judged") or 0)

    if judged >= 5:
        if missed > dodged * 1.5 and missed >= 3:
            if severity == "info":
                severity = "warning"
            tips.append(
                {
                    "tone": "warning",
                    "text": (
                        f"Bilan : {missed} occasions ratées vs {dodged} évitées — "
                        "tu filtres peut‑être trop (ou Limits trop loin)."
                    ),
                }
            )
        elif dodged > missed * 1.5 and dodged >= 3:
            tips.append(
                {
                    "tone": "success",
                    "text": (
                        f"Bilan : {dodged} pertes évitées vs {missed} ratées — "
                        "bon filtre personnel ; le modèle propose encore trop de bruit."
                    ),
                }
            )
        else:
            tips.append(
                {
                    "tone": "info",
                    "text": f"Bilan équilibré ({missed} ratées / {dodged} évitées sur {judged} jugés).",
                }
            )
    elif judged > 0:
        tips.append(
            {
                "tone": "info",
                "text": "Bilan encore petit — archive plus de suggestions pour un feedback fiable.",
            }
        )

    meta = weights.get("meta") or {}
    if meta.get("method"):
        tips.append(
            {
                "tone": "info",
                "text": (
                    f"Poids calibrés ({meta.get('method')}) sur "
                    f"{meta.get('samples', '?')} trades journal."
                ),
            }
        )

    summary = tips[0]["text"] if tips else "Pas encore de feedback."
    return {
        "ok": True,
        "severity": severity,
        "summary": summary,
        "tips": tips,
        "journal": {
            "winrate_pct": winrate,
            "decided": decided,
            "wins": wins,
            "losses": losses,
            "pending": pending,
        },
        "lab": {
            "judged": judged,
            "missedWins": missed,
            "dodged": dodged,
        },
        "weights_meta": meta,
    }
