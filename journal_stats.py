"""Affiche les stats du journal et évalue les anciens signaux BUY/SELL vs TP/SL."""

from __future__ import annotations

import sys

import MetaTrader5 as mt5

from market_intel.journal import evaluate_pending, print_stats

SYMBOL_CANDIDATES = ("EURUSDm", "EURUSD")


def resolve_symbol() -> str | None:
    for name in SYMBOL_CANDIDATES:
        info = mt5.symbol_info(name)
        if info is None:
            continue
        if not info.visible:
            mt5.symbol_select(name, True)
        return name
    return None


def main() -> int:
    if not mt5.initialize():
        print(f"[ERREUR] MT5 : {mt5.last_error()}")
        print_stats()
        return 1

    try:
        symbol = resolve_symbol()
        if symbol:
            updated = evaluate_pending(symbol)
            if updated:
                print("[OK] Signaux réévalués :")
                for u in updated:
                    print(f"  #{u['id']} {u['signal']} @ {u['entry']} → {u['outcome']}")
            else:
                print("[INFO] Aucun signal PENDING à trancher pour le moment.")
        print_stats()
        return 0
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    sys.exit(main())
