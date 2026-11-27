"""
Analyse EUR/USD multi-méthodes (Exness / MT5) — mode pédagogique.

Aucun ordre MT5 tant que DRY_RUN = True.
"""

from __future__ import annotations

import json
import sys

import MetaTrader5 as mt5
import requests

from market_intel import run_full_analysis
from market_intel.journal import evaluate_pending, log_signal, print_stats
from market_intel.whatsapp_brief import build_directional_points

# Passe en /webhook/... quand le workflow n8n est ACTIVÉ (toggle en haut à droite).
N8N_WEBHOOK_URL = "https://richard-trader.app.n8n.cloud/webhook-test/forex-trade-summary"
SYMBOL_CANDIDATES = ("EURUSDm", "EURUSD")
DRY_RUN = True


def resolve_symbol() -> str | None:
    for name in SYMBOL_CANDIDATES:
        info = mt5.symbol_info(name)
        if info is None:
            continue
        if not info.visible and not mt5.symbol_select(name, True):
            print(f"[WARN] Impossible d'activer {name}")
            continue
        return name
    return None


def print_report(result: dict) -> None:
    print("\n================ RAPPORT MULTI-METHODES ================")
    print(f"Symbole     : {result['symbole']}")
    print(f"Signal      : {result['signal']}  |  score={result['score']}")
    print(f"Prix        : {result['prix']}")
    print(f"SL / TP     : {result['stop_loss']} / {result['take_profit']}")
    print(f"DRY_RUN     : {DRY_RUN}")
    print(f"Synthèse    : {result['summary']}")

    sess = result["session"]
    print("\n--- Session / ICT / Spread / News ---")
    print(f"  Session   : {sess['name']} | {sess['quality']} | UTC={sess['hour_utc']}")
    print(f"  Killzone  : {result['killzone']['name']} — {result['killzone']['note']}")
    print(f"  Spread    : {result['spread']['note']}")
    print(f"  News      : {result['news']['note']}")

    print("\n--- Structure / SMC / ICT ---")
    bos = result["bos_m15"]
    print(f"  BOS/CHoCH : {bos['event']} — {bos['note']}")
    print(f"  FVG       : {result['fvg']['type']} — {result['fvg']['note']}")
    print(f"  OrderBlock: {result['order_block']['type']} — {result['order_block']['note']}")
    print(f"  Breaker   : {result['breaker']['type']} — {result['breaker']['note']}")
    print(f"  Liquidity : {result['liquidity_sweep']['type']} — {result['liquidity_sweep']['note']}")
    print(f"  Prem/Disc : {result['premium_discount']['zone']} — {result['premium_discount']['note']}")
    print(f"  AsianRange: {result['asian_range']['state']} — {result['asian_range']['note']}")
    print(f"  Displace  : {result['displacement']['type']} — {result['displacement']['note']}")

    print("\n--- Niveaux / Volume Profile ---")
    print(f"  Fib       : {result['fibonacci']['note']}")
    print(f"  Pivots    : {result['pivots']['note']}")
    print(f"  Psycho    : {result['psychological']['note']}")
    print(f"  VWAP      : {result['vwap']['note']}")
    vp = result["volume_profile"]
    print(f"  VP        : POC={vp.get('poc')} VAH={vp.get('vah')} VAL={vp.get('val')}")
    print(f"             {vp.get('note')}")

    print("\n--- Ordres limites (DRY_RUN) ---")
    lim = result["limit_orders"]
    print(f"  {lim['note']}")
    for p in lim["proposals"]:
        print(f"  • {p['type']} @ {p['price']} | SL={p['sl']} TP={p['tp']} | {p['reason']}")

    print("\n--- Trailing (simulation) ---")
    tr = result["trailing"]
    print(f"  {tr['note']}")
    for a in tr["actions"]:
        print(f"  • ticket={a['ticket']} {a['type']} gain={a['gain_pips']}p → SL {a['nouveau_sl']}")

    print("\n--- Momentum / Price action / Pro filters ---")
    print(f"  Chandeliers: {result['candles']['pattern']} — {result['candles']['note']}")
    print(f"  Ichimoku   : {result['ichimoku']['note']}")
    print(f"  HeikinAshi : {result['heikin_ashi']['note']}")
    print(f"  MACD       : {result['macd']['note']}")
    print(f"  Stochastic : {result['stochastic']['note']}")
    print(f"  ADX        : {result['adx']['note']}")
    print(f"  Bollinger  : {result['bollinger']['note']}")
    print(f"  Div. RSI   : {result['rsi_divergence']['note']}")
    print(f"  Corrélation: {result['correlation']['note']}")
    print(f"  Volume     : {result['volume_m5']['note']}")

    print("\n--- Méthodes utilisées ---")
    for m in result["methodes"]:
        print(f"  • {m}")

    for tf_name in ("H1", "M15", "M5"):
        tf = result["timeframes"][tf_name]
        print(f"\n--- {tf_name} ---")
        print(f"  Prix={tf['price']} | EMA20={tf['ema20']} | EMA50={tf['ema50']} | RSI={tf['rsi']}")
        print(f"  Dow : {tf['dow']['label']}")
        sr = tf["sr"]
        print(
            f"  S/R : S={sr['nearest_support']} ({sr['dist_support_pips']} pips) | "
            f"R={sr['nearest_resistance']} ({sr['dist_resistance_pips']} pips)"
        )
        print(f"  Évolution : {tf['evolution']['phase']} — {tf['evolution']['note']}")

    print("\n--- Raisons de confluence ---")
    for r in result["raisons"]:
        print(f"  • {r}")
    print("========================================================\n")


def build_payload(result: dict, journal_id: int | None) -> dict:
    brief = build_directional_points(result)
    plan = brief["plan_trade"]
    # Aligne le lot du payload sur le calcul de sizing
    result["lot"] = plan["lot"]
    return {
        "symbole": result["symbole"],
        "action": result["signal"],
        "prix_entree": result["prix"],
        "stop_loss": result["stop_loss"],
        "take_profit": result["take_profit"],
        "lot": plan["lot"],
        "lot_mode": plan["lot_mode"],
        "lot_note": plan["lot_note"],
        "plan_trade": plan,
        "raison": result["summary"],
        "score_confluence": result["score"],
        "session": result["session"]["name"],
        "killzone": result["killzone"]["name"],
        "bos_event": result["bos_m15"]["event"],
        "fvg": result["fvg"]["type"],
        "breaker": result["breaker"]["type"],
        "news_blocking": result["news"].get("blocking"),
        "news_note": result["news"]["note"],
        "vp_poc": result["volume_profile"].get("poc"),
        "vp_val": result["volume_profile"].get("val"),
        "vp_vah": result["volume_profile"].get("vah"),
        "limit_orders": result["limit_orders"]["proposals"],
        "trailing": result["trailing"]["actions"],
        "spread_points": result["spread"].get("spread_points"),
        "volume_state": result["volume_m5"]["state"],
        "points_baissiers": brief["points_baissiers"],
        "points_haussiers": brief["points_haussiers"],
        "points_neutres": brief["points_neutres"],
        "action_recommandee": brief["action_recommandee"],
        "action_ligne": brief["action_ligne"],
        "journal_id": journal_id,
        "dry_run": DRY_RUN,
        "ordre_envoye": False,
        "message_pedagogique": (
            f"{result['signal']} ({result['score']}) {result['symbole']}. "
            f"{result['summary']} {brief['action_ligne']}."
        ),
        "timestamp_utc": result["timestamp_utc"],
    }


def send_to_n8n(payload: dict) -> None:
    print(f"[INFO] Envoi webhook n8n → {N8N_WEBHOOK_URL}")
    try:
        response = requests.post(
            N8N_WEBHOOK_URL,
            json=payload,
            headers={"Content-Type": "application/json"},
            timeout=15,
        )
        print(f"[n8n] HTTP {response.status_code}")
        body = response.text.strip()
        if body:
            print(f"[n8n] Réponse : {body[:300]}")
        if response.status_code == 404:
            print("[ASTUCE] Active 'Écoutez l'événement de test' ou URL /webhook/ production.")
    except requests.RequestException as exc:
        print(f"[n8n] Échec d'envoi : {exc}")


def main() -> int:
    print("=== Analyse complète multi-méthodes EUR/USD (DRY_RUN) ===\n")

    if not mt5.initialize():
        print(f"[ERREUR] mt5.initialize() : {mt5.last_error()}")
        return 1

    try:
        account = mt5.account_info()
        if account:
            print(
                f"[OK] Compte {account.login} @ {account.server} | "
                f"balance={account.balance} {account.currency}"
            )

        symbol = resolve_symbol()
        if not symbol:
            print(f"[ERREUR] Symbole introuvable parmi {SYMBOL_CANDIDATES}")
            return 1
        print(f"[OK] Symbole : {symbol}")

        updated = evaluate_pending(symbol)
        if updated:
            print("[JOURNAL] Signaux mis à jour :")
            for u in updated:
                print(f"  #{u['id']} {u['signal']} → {u['outcome']}")

        result = run_full_analysis(symbol, dry_run=DRY_RUN)
        print_report(result)

        journal_id = log_signal(result, dry_run=DRY_RUN)
        print(f"[JOURNAL] Signal enregistré id=#{journal_id}")

        payload = build_payload(result, journal_id)
        print("[INFO] Payload JSON :")
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        send_to_n8n(payload)
        print_stats()
        print("[OK] Analyse terminée. Aucune position ouverte (DRY_RUN).")
        return 0
    finally:
        mt5.shutdown()
        print("[INFO] Connexion MT5 fermée.")


if __name__ == "__main__":
    sys.exit(main())
