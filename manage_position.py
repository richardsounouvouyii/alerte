"""
Gestion de position : trailing / breakeven + rappel des limites proposées.

Par défaut DRY_RUN=True → simulation seule, aucune modification MT5.
"""

from __future__ import annotations

import json
import sys

import MetaTrader5 as mt5

from market_intel import run_full_analysis
from market_intel.limit_orders import send_limit_order
from market_intel.trailing import simulate_or_apply_trailing

SYMBOL_CANDIDATES = ("EURUSDm", "EURUSD")
DRY_RUN = True
SEND_LIMITS = False  # même si DRY_RUN=False, rester False tant que non validé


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
    print(f"=== Gestion positions (DRY_RUN={DRY_RUN}) ===")
    if not mt5.initialize():
        print(f"[ERREUR] MT5 : {mt5.last_error()}")
        return 1
    try:
        symbol = resolve_symbol()
        if not symbol:
            print("[ERREUR] Symbole introuvable")
            return 1

        trailing = simulate_or_apply_trailing(symbol, dry_run=DRY_RUN)
        print("\n--- Trailing / Breakeven ---")
        print(trailing["note"])
        for a in trailing["actions"]:
            print(
                f"  ticket={a['ticket']} {a['type']} gain={a['gain_pips']}p "
                f"SL {a['sl_actuel']} → {a['nouveau_sl']} | {a['reason']}"
            )

        result = run_full_analysis(symbol, dry_run=DRY_RUN)
        limits = result["limit_orders"]
        print("\n--- Ordres limites proposés ---")
        print(limits["note"])
        for p in limits["proposals"]:
            print(
                f"  {p['type']} @ {p['price']} | SL={p['sl']} TP={p['tp']} | {p['reason']}"
            )
            if SEND_LIMITS:
                sent = send_limit_order(symbol, p, dry_run=DRY_RUN)
                print(f"    → {sent['note']}")

        print("\n[JSON]")
        print(
            json.dumps(
                {"trailing": trailing, "limit_orders": limits, "signal": result["signal"]},
                indent=2,
                ensure_ascii=False,
                default=str,
            )
        )
        return 0
    finally:
        mt5.shutdown()


if __name__ == "__main__":
    sys.exit(main())
