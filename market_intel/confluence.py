"""
Score de confluence : on ne décide PAS sur une seule condition.

Chaque couche vote (bullish / bearish / neutre).
Un trade n'est proposé que si plusieurs couches s'alignent.
"""

from __future__ import annotations


def score_timeframe_layer(tf_name: str, dow: dict, ema20: float, ema50: float, price: float) -> dict:
    votes = 0
    reasons = []

    bias = dow["bias"]
    if bias in ("UP", "UP_WEAK"):
        votes += 2 if bias == "UP" else 1
        reasons.append(f"{tf_name}: {dow['label']}")
    elif bias in ("DOWN", "DOWN_WEAK"):
        votes -= 2 if bias == "DOWN" else 1
        reasons.append(f"{tf_name}: {dow['label']}")
    else:
        reasons.append(f"{tf_name}: {dow['label']}")

    if ema20 > ema50 and price > ema20:
        votes += 1
        reasons.append(f"{tf_name}: prix + EMA alignés haussier")
    elif ema20 < ema50 and price < ema20:
        votes -= 1
        reasons.append(f"{tf_name}: prix + EMA alignés baissier")
    else:
        reasons.append(f"{tf_name}: EMA/prix non alignés → neutre")

    return {"votes": votes, "reasons": reasons}


def score_sr_layer(sr: dict, dow_h1_bias: str) -> dict:
    """
    Trading near S/R :
    - près d'un support en tendance UP → bonus BUY
    - près d'une résistance en tendance DOWN → bonus SELL
    - contre un mur S/R fort → pénalité
    """
    votes = 0
    reasons = []

    if sr["at_support"]:
        reasons.append(
            f"Prix proche du support {sr['nearest_support']} "
            f"(~{sr['dist_support_pips']} pips)"
        )
        if dow_h1_bias in ("UP", "UP_WEAK"):
            votes += 2
            reasons.append("Rebond possible sur support dans biais haussier H1")
        elif dow_h1_bias in ("DOWN", "DOWN_WEAK"):
            votes += 0
            reasons.append("Support touché mais biais H1 baissier → prudence (WAIT possible)")
        else:
            votes += 1

    if sr["at_resistance"]:
        reasons.append(
            f"Prix proche de la résistance {sr['nearest_resistance']} "
            f"(~{sr['dist_resistance_pips']} pips)"
        )
        if dow_h1_bias in ("DOWN", "DOWN_WEAK"):
            votes -= 2
            reasons.append("Rejet possible sous résistance dans biais baissier H1")
        elif dow_h1_bias in ("UP", "UP_WEAK"):
            votes += 0
            reasons.append("Résistance touchée mais biais H1 haussier → prudence")
        else:
            votes -= 1

    if not sr["at_support"] and not sr["at_resistance"]:
        if sr["dist_support_pips"] is not None and sr["dist_resistance_pips"] is not None:
            reasons.append(
                f"Entre S/R : support à {sr['dist_support_pips']} pips, "
                f"résistance à {sr['dist_resistance_pips']} pips (zone intermédiaire)"
            )
        else:
            reasons.append("Pas de S/R proche clairement identifiable")

    return {"votes": votes, "reasons": reasons}


def score_momentum_layer(evolution: dict, rsi_m5: float) -> dict:
    votes = 0
    reasons = [evolution["note"]]

    phase = evolution["phase"]
    if phase == "HAUSSE_CONTINUE":
        votes += 1
    elif phase == "BAISSE_CONTINUE":
        votes -= 1
    elif phase == "REBOND_COURT":
        votes += 0
        reasons.append("Rebond court : souvent piège si on achète trop tôt")
    elif phase == "RETRAIT_COURT":
        votes += 0
        reasons.append("Retrait court : souvent piège si on vend trop tôt")

    # RSI = filtre d'extrême, pas signal principal
    if rsi_m5 <= 25:
        votes += 1  # biais léger vers rebond, mais ne force pas BUY seul
        reasons.append(f"RSI M5 extrême bas ({rsi_m5:.1f}) → risque de rebond technique")
    elif rsi_m5 >= 75:
        votes -= 1
        reasons.append(f"RSI M5 extrême haut ({rsi_m5:.1f}) → risque de rejet technique")
    else:
        reasons.append(f"RSI M5={rsi_m5:.1f} dans une zone neutre/utilisable")

    return {"votes": votes, "reasons": reasons}


def score_bos_layer(bos: dict) -> dict:
    return {"votes": bos.get("votes", 0), "reasons": [bos.get("note", "BOS/CHoCH neutre")]}


def score_session_layer(session: dict) -> dict:
    reasons = [f"Session {session['name']} ({session['quality']}) — {session['note']}"]
    return {"votes": session.get("votes", 0), "reasons": reasons, "trade_ok": session.get("trade_ok", True)}


def score_volume_layer(volume: dict) -> dict:
    return {"votes": volume.get("votes", 0), "reasons": [volume.get("note", "Volume neutre")]}


def score_generic(block: dict, label: str | None = None) -> dict:
    """Transforme un bloc d'analyse {votes, note, ...} en couche de confluence."""
    note = block.get("note") or label or "Couche neutre"
    return {"votes": int(block.get("votes", 0) or 0), "reasons": [note]}


def decide_from_votes(
    total: int,
    layers: dict,
    session_trade_ok: bool = True,
    spread_ok: bool = True,
    news_ok: bool = True,
) -> dict:
    """
    Seuils (journal : |score| 8-10 ≈ 0% WR) :
    - >= +SCORE_SIGNAL_MIN → BUY
    - <= -SCORE_SIGNAL_MIN → SELL
    - sinon WAIT

    Hard filters : news / session / spread → WAIT forcé.
    """
    from .config import SCORE_SIGNAL_MIN

    thr = int(SCORE_SIGNAL_MIN)
    wait_reasons: list[str] = []

    if not news_ok:
        signal = "WAIT"
        summary = "News High Impact proche (EUR/USD) : pas d'entrée pendant la fenêtre."
        wait_reasons.append("News high impact proche (EUR/USD)")
    elif not spread_ok:
        signal = "WAIT"
        summary = "Spread trop large : les pros n'entrent pas, coûts trop élevés."
        wait_reasons.append("Spread trop large")
    elif not session_trade_ok:
        signal = "WAIT"
        summary = (
            "Session / killzone défavorable : même avec un score correct, "
            "on évite EUR/USD ici pour limiter les faux signaux."
        )
        wait_reasons.append("Session / killzone défavorable")
    elif total >= thr:
        signal = "BUY"
        summary = "Confluence haussière pro (structure + ICT/SMC + indicateurs + contexte)"
    elif total <= -thr:
        signal = "SELL"
        summary = "Confluence baissière pro (structure + ICT/SMC + indicateurs + contexte)"
    else:
        signal = "WAIT"
        summary = (
            "Pas assez de confluence malgré toutes les méthodes pro : "
            "attendre un alignement plus net."
        )
        wait_reasons.append(
            f"Score {total:+d} entre −{thr} et +{thr} (pas assez de confluence)"
        )

    if signal == "WAIT" and not wait_reasons:
        wait_reasons.append(summary)

    # Couches les plus opposées / faibles pour expliquer le WAIT
    if signal == "WAIT" and layers:
        ranked = sorted(
            ((name, data.get("votes", 0)) for name, data in layers.items()),
            key=lambda x: abs(x[1]),
            reverse=True,
        )
        for name, votes in ranked[:3]:
            if votes == 0:
                continue
            wait_reasons.append(f"Couche {name}: {votes:+d}")

    return {
        "signal": signal,
        "score": total,
        "summary": summary,
        "layers": layers,
        "wait_reasons": wait_reasons,
        "threshold_buy": thr,
        "threshold_sell": -thr,
    }
