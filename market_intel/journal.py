"""
Journal des signaux (SQLite) pour mesurer la qualité dans le temps.

Chaque analyse est enregistrée. On peut ensuite :
- voir l'historique
- estimer si un ancien signal BUY/SELL aurait touché TP ou SL (évaluation différée)
"""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import MetaTrader5 as mt5

DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "signal_journal.db"


def _connect(db_path: Path = DEFAULT_DB) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path = DEFAULT_DB) -> None:
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS signals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp_utc TEXT NOT NULL,
                symbole TEXT NOT NULL,
                signal TEXT NOT NULL,
                score INTEGER,
                prix REAL,
                stop_loss REAL,
                take_profit REAL,
                session TEXT,
                bos_event TEXT,
                volume_state TEXT,
                dry_run INTEGER,
                payload_json TEXT,
                outcome TEXT DEFAULT 'PENDING',
                outcome_checked_at TEXT,
                notes TEXT
            )
            """
        )
        conn.commit()


def log_signal(result: dict, dry_run: bool = True, db_path: Path = DEFAULT_DB) -> int:
    init_db(db_path)
    session = (result.get("session") or {}).get("name")
    bos = (result.get("bos_m15") or {}).get("event")
    vol = (result.get("volume_m5") or {}).get("state")

    with _connect(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO signals (
                timestamp_utc, symbole, signal, score, prix, stop_loss, take_profit,
                session, bos_event, volume_state, dry_run, payload_json, outcome
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
            """,
            (
                result.get("timestamp_utc") or datetime.now(timezone.utc).isoformat(),
                result["symbole"],
                result["signal"],
                result.get("score"),
                result.get("prix"),
                result.get("stop_loss"),
                result.get("take_profit"),
                session,
                bos,
                vol,
                1 if dry_run else 0,
                json.dumps(result, ensure_ascii=False, default=str),
            ),
        )
        conn.commit()
        return int(cur.lastrowid)


def _entry_from_row(row: sqlite3.Row) -> float:
    """Préfère le prix LIMIT du plan si présent dans le payload."""
    entry = float(row["prix"])
    raw = row["payload_json"]
    if not raw:
        return entry
    try:
        payload = json.loads(raw)
        plan = (payload.get("plan_trade") or {}) if isinstance(payload, dict) else {}
        if not plan and isinstance(payload, dict):
            brief = payload.get("whatsapp_brief") or {}
            plan = brief.get("plan_trade") or {}
        px = plan.get("ordre_prix")
        if px is not None:
            return float(px)
    except Exception:
        pass
    return entry


def evaluate_pending(
    symbol: str,
    db_path: Path = DEFAULT_DB,
    max_age_hours: int | None = None,
) -> list[dict]:
    """
    Pour chaque signal BUY/SELL encore PENDING avec SL/TP :
    regarde l'historique MT5 depuis l'entrée et marque TP_HIT / SL_HIT / EXPIRED.
    """
    from .config import JOURNAL_EXPIRE_HOURS

    if max_age_hours is None:
        max_age_hours = JOURNAL_EXPIRE_HOURS

    init_db(db_path)
    updated: list[dict] = []

    with _connect(db_path) as conn:
        rows = conn.execute(
            """
            SELECT * FROM signals
            WHERE symbole = ? AND signal IN ('BUY', 'SELL')
              AND outcome = 'PENDING'
              AND stop_loss IS NOT NULL AND take_profit IS NOT NULL
            ORDER BY id ASC
            """,
            (symbol,),
        ).fetchall()

    if not rows:
        return updated

    now = datetime.now(timezone.utc)
    for row in rows:
        ts = datetime.fromisoformat(row["timestamp_utc"])
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=timezone.utc)
        age_h = (now - ts).total_seconds() / 3600
        entry = _entry_from_row(row)
        sl = float(row["stop_loss"])
        tp = float(row["take_profit"])
        side = row["signal"]

        rates = mt5.copy_rates_from(symbol, mt5.TIMEFRAME_M5, ts, 500)
        outcome = None
        if rates is not None and len(rates) > 0:
            for bar in rates:
                high = float(bar["high"])
                low = float(bar["low"])
                # Même barre SL+TP → pessimiste (SL d'abord)
                if side == "BUY":
                    if low <= sl:
                        outcome = "SL_HIT"
                        break
                    if high >= tp:
                        outcome = "TP_HIT"
                        break
                else:  # SELL
                    if high >= sl:
                        outcome = "SL_HIT"
                        break
                    if low <= tp:
                        outcome = "TP_HIT"
                        break

        if outcome is None and age_h >= max_age_hours:
            outcome = "EXPIRED"

        if outcome is None:
            continue

        with _connect(db_path) as conn:
            conn.execute(
                """
                UPDATE signals
                SET outcome = ?, outcome_checked_at = ?
                WHERE id = ?
                """,
                (outcome, now.isoformat(), row["id"]),
            )
            conn.commit()

        updated.append({"id": row["id"], "signal": side, "outcome": outcome, "entry": entry})

    return updated


# Throttle serveur pour auto-évaluation (évite MT5 à chaque poll)
_last_auto_eval_ts: float = 0.0
_AUTO_EVAL_MIN_SEC = 15 * 60


def maybe_auto_evaluate(
    symbol: str,
    *,
    force: bool = False,
    min_interval_sec: int = _AUTO_EVAL_MIN_SEC,
) -> dict:
    """Évalue les PENDING si assez de temps s'est écoulé depuis le dernier passage."""
    import time

    global _last_auto_eval_ts
    now = time.time()
    if not force and now - _last_auto_eval_ts < min_interval_sec:
        return {"ok": True, "skipped": True, "reason": "throttled", "count": 0}
    stats = get_stats()
    pending = int(stats.get("pending_trades") or 0)
    if pending <= 0:
        _last_auto_eval_ts = now
        return {"ok": True, "skipped": True, "reason": "no_pending", "count": 0}
    updated = evaluate_pending(symbol)
    _last_auto_eval_ts = now
    return {"ok": True, "skipped": False, "count": len(updated), "updated": updated}


def get_stats(db_path: Path = DEFAULT_DB) -> dict:
    init_db(db_path)
    with _connect(db_path) as conn:
        total = conn.execute("SELECT COUNT(*) AS c FROM signals").fetchone()["c"]
        by_signal = {
            r["signal"]: r["c"]
            for r in conn.execute(
                "SELECT signal, COUNT(*) AS c FROM signals GROUP BY signal"
            ).fetchall()
        }
        outcomes = {
            r["outcome"]: r["c"]
            for r in conn.execute(
                """
                SELECT outcome, COUNT(*) AS c FROM signals
                WHERE signal IN ('BUY', 'SELL')
                GROUP BY outcome
                """
            ).fetchall()
        }
        recent = conn.execute(
            """
            SELECT id, timestamp_utc, symbole, signal, score, prix,
                   stop_loss, take_profit, outcome, session, dry_run,
                   bos_event, volume_state, outcome_checked_at, notes
            FROM signals ORDER BY id DESC LIMIT 40
            """
        ).fetchall()

        pending = conn.execute(
            """
            SELECT COUNT(*) AS c FROM signals
            WHERE signal IN ('BUY', 'SELL') AND outcome = 'PENDING'
            """
        ).fetchone()["c"]

        daily_rows = conn.execute(
            """
            SELECT substr(timestamp_utc, 1, 10) AS day,
                   SUM(CASE WHEN outcome = 'TP_HIT' THEN 1 ELSE 0 END) AS wins,
                   SUM(CASE WHEN outcome = 'SL_HIT' THEN 1 ELSE 0 END) AS losses
            FROM signals
            WHERE signal IN ('BUY', 'SELL')
              AND outcome IN ('TP_HIT', 'SL_HIT')
              AND timestamp_utc >= datetime('now', '-7 days')
            GROUP BY substr(timestamp_utc, 1, 10)
            ORDER BY day ASC
            """
        ).fetchall()

    decided = outcomes.get("TP_HIT", 0) + outcomes.get("SL_HIT", 0)
    wins = outcomes.get("TP_HIT", 0)
    losses = outcomes.get("SL_HIT", 0)
    expired = outcomes.get("EXPIRED", 0)
    winrate = (
        round(100.0 * wins / decided, 1) if decided else None
    )

    # Série winrate 7 jours (jours sans trade = null)
    by_day = {r["day"]: dict(r) for r in daily_rows}
    winrate_7d: list[dict] = []
    today = datetime.now(timezone.utc).date()
    for i in range(6, -1, -1):
        d = (today - timedelta(days=i)).isoformat()
        row = by_day.get(d)
        if not row:
            winrate_7d.append({"day": d, "wins": 0, "losses": 0, "decided": 0, "winrate": None})
            continue
        w = int(row["wins"] or 0)
        l = int(row["losses"] or 0)
        dec = w + l
        winrate_7d.append(
            {
                "day": d,
                "wins": w,
                "losses": l,
                "decided": dec,
                "winrate": round(100.0 * w / dec, 1) if dec else None,
            }
        )

    return {
        "total_analyses": total,
        "by_signal": by_signal,
        "outcomes": outcomes,
        "winrate_pct": winrate,
        "decided_trades": decided,
        "wins": wins,
        "losses": losses,
        "expired": expired,
        "pending_trades": pending,
        "winrate_7d": winrate_7d,
        "recent": [dict(r) for r in recent],
    }



def print_stats(db_path: Path = DEFAULT_DB) -> None:
    stats = get_stats(db_path)
    print("\n========== JOURNAL DES SIGNAUX ==========")
    print(f"Analyses totales : {stats['total_analyses']}")
    print(f"Répartition      : {stats['by_signal']}")
    print(f"Outcomes BUY/SELL: {stats['outcomes']}")
    if stats["winrate_pct"] is not None:
        print(
            f"Winrate estimé   : {stats['winrate_pct']}% "
            f"sur {stats['decided_trades']} signaux tranchés (TP vs SL)"
        )
    else:
        print("Winrate estimé   : pas encore assez de BUY/SELL tranchés")
    print("\nDerniers signaux :")
    for r in stats["recent"]:
        print(
            f"  #{r['id']} {r['timestamp_utc'][:19]} | {r['signal']:4} "
            f"score={r['score']} prix={r['prix']} | {r['outcome']} | {r['session']}"
        )
    print("=========================================\n")
