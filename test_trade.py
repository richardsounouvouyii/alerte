"""
Étape 1 — Test de connexion MT5 (Exness démo) + envoi webhook n8n.
Passe un ordre d'achat EUR/USD 0.01 lot avec SL/TP, puis notifie n8n.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone

import MetaTrader5 as mt5
import requests

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
N8N_WEBHOOK_URL = "https://richard-trader.app.n8n.cloud/webhook-test/forex-trade-summary"
LOT = 0.01
SL_POINTS = 100  # 10 pips sur un broker 5 digits
TP_POINTS = 200  # 20 pips
SYMBOL_CANDIDATES = ("EURUSDm", "EURUSD")
DEVIATION = 20
MAGIC = 20260323
COMMENT = "test_trade_etape1"


def resolve_symbol() -> str | None:
    """Retourne le premier symbole EUR/USD disponible sur le compte."""
    for name in SYMBOL_CANDIDATES:
        info = mt5.symbol_info(name)
        if info is None:
            continue
        if not info.visible:
            if not mt5.symbol_select(name, True):
                print(f"[WARN] Impossible d'activer le symbole {name}")
                continue
        print(f"[OK] Symbole trouvé : {name}")
        return name
    return None


def place_buy_order(symbol: str) -> dict:
    """Place un ordre BUY 0.01 lot avec SL/TP et renvoie un résumé structuré."""
    tick = mt5.symbol_info_tick(symbol)
    info = mt5.symbol_info(symbol)
    if tick is None or info is None:
        raise RuntimeError(f"Impossible de lire le prix/info pour {symbol}")

    point = info.point
    ask = tick.ask
    stop_loss = round(ask - SL_POINTS * point, info.digits)
    take_profit = round(ask + TP_POINTS * point, info.digits)

    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": LOT,
        "type": mt5.ORDER_TYPE_BUY,
        "price": ask,
        "sl": stop_loss,
        "tp": take_profit,
        "deviation": DEVIATION,
        "magic": MAGIC,
        "comment": COMMENT,
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }

    print(
        f"[INFO] Ordre BUY {LOT} {symbol} @ {ask} | "
        f"SL={stop_loss} (-{SL_POINTS} pts) | TP={take_profit} (+{TP_POINTS} pts)"
    )

    result = mt5.order_send(request)
    if result is None:
        err = mt5.last_error()
        raise RuntimeError(f"order_send a retourné None — last_error={err}")

    ok = result.retcode == mt5.TRADE_RETCODE_DONE
    summary = {
        "ok": ok,
        "retcode": result.retcode,
        "retcode_label": "TRADE_RETCODE_DONE" if ok else str(result.retcode),
        "comment": result.comment,
        "order": result.order,
        "deal": result.deal,
        "volume": result.volume,
        "price": result.price,
        "bid": result.bid,
        "ask": result.ask,
        "request_id": result.request_id,
        "symbole": symbol,
        "action": "BUY",
        "prix_entree": round(result.price if ok else ask, info.digits),
        "stop_loss": stop_loss,
        "take_profit": take_profit,
        "lot": LOT,
        "raison": "Test de connexion MT5 + n8n (étape 1)",
        "timestamp_utc": datetime.now(timezone.utc).isoformat(),
    }
    return summary


def send_to_n8n(payload: dict) -> None:
    """Envoie le payload JSON au webhook n8n."""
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
            print(f"[n8n] Réponse : {body[:500]}")
    except requests.RequestException as exc:
        print(f"[n8n] Échec d'envoi : {exc}")


def main() -> int:
    print("=== Test connexion MetaTrader 5 (Exness démo) ===")

    if not mt5.initialize():
        print(f"[ERREUR] mt5.initialize() a échoué : {mt5.last_error()}")
        print("Vérifiez que le terminal MetaTrader 5 est ouvert et connecté au compte démo.")
        return 1

    try:
        terminal = mt5.terminal_info()
        account = mt5.account_info()
        if terminal:
            print(f"[OK] Terminal : {terminal.name} | build={terminal.build}")
        if account:
            print(
                f"[OK] Compte : login={account.login} | serveur={account.server} | "
                f"balance={account.balance} {account.currency} | trade_allowed={account.trade_allowed}"
            )

        symbol = resolve_symbol()
        if not symbol:
            print(
                f"[ERREUR] Aucun symbole parmi {SYMBOL_CANDIDATES} n'est disponible. "
                "Vérifiez Market Watch dans MT5."
            )
            return 1

        trade = place_buy_order(symbol)

        if trade["ok"]:
            print(
                f"[OK] TRADE_RETCODE_DONE — deal={trade['deal']} order={trade['order']} "
                f"prix={trade['prix_entree']}"
            )
        else:
            print(
                f"[ERREUR] Ordre refusé — retcode={trade['retcode']} "
                f"comment={trade['comment']}"
            )

        payload = {
            "symbole": trade["symbole"],
            "action": trade["action"],
            "prix_entree": trade["prix_entree"],
            "stop_loss": trade["stop_loss"],
            "take_profit": trade["take_profit"],
            "lot": trade["lot"],
            "raison": trade["raison"],
            "ok": trade["ok"],
            "retcode": trade["retcode"],
            "retcode_label": trade["retcode_label"],
            "deal": trade["deal"],
            "order": trade["order"],
            "timestamp_utc": trade["timestamp_utc"],
        }
        print("[INFO] Payload n8n :")
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        send_to_n8n(payload)

        return 0 if trade["ok"] else 2
    finally:
        mt5.shutdown()
        print("[INFO] Connexion MT5 fermée.")


if __name__ == "__main__":
    sys.exit(main())
