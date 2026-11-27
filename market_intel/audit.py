"""Audit des actions Live + store partial robuste (SQLite)."""

from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

DEFAULT_DB = Path(__file__).resolve().parent.parent / "data" / "signal_journal.db"


def _connect(db_path: Path = DEFAULT_DB) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    return conn


def init_audit_db(db_path: Path = DEFAULT_DB) -> None:
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS trade_audit (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp_utc TEXT NOT NULL,
                email TEXT,
                action TEXT NOT NULL,
                dry_run INTEGER NOT NULL,
                ok INTEGER,
                ticket INTEGER,
                volume REAL,
                note TEXT,
                payload_json TEXT
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS partial_done (
                fingerprint TEXT PRIMARY KEY,
                ticket INTEGER NOT NULL,
                open_time INTEGER,
                volume REAL,
                dry_run INTEGER,
                created_utc TEXT NOT NULL
            )
            """
        )
        conn.commit()


def log_trade_audit(
    *,
    action: str,
    dry_run: bool,
    ok: bool | None = None,
    ticket: int | None = None,
    volume: float | None = None,
    note: str | None = None,
    email: str | None = None,
    payload: dict | None = None,
    db_path: Path = DEFAULT_DB,
) -> int:
    init_audit_db(db_path)
    with _connect(db_path) as conn:
        cur = conn.execute(
            """
            INSERT INTO trade_audit (
                timestamp_utc, email, action, dry_run, ok, ticket, volume, note, payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                datetime.now(timezone.utc).isoformat(),
                email,
                action,
                1 if dry_run else 0,
                None if ok is None else (1 if ok else 0),
                ticket,
                volume,
                note,
                json.dumps(payload or {}, ensure_ascii=False, default=str),
            ),
        )
        conn.commit()
        return int(cur.lastrowid)


def list_audit(
    limit: int = 40,
    *,
    action: str | None = None,
    dry_run: bool | None = None,
    ok: bool | None = None,
    db_path: Path = DEFAULT_DB,
) -> list[dict[str, Any]]:
    init_audit_db(db_path)
    clauses: list[str] = []
    params: list[Any] = []
    if action:
        clauses.append("action = ?")
        params.append(str(action).strip())
    if dry_run is not None:
        clauses.append("dry_run = ?")
        params.append(1 if dry_run else 0)
    if ok is not None:
        clauses.append("ok = ?")
        params.append(1 if ok else 0)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    params.append(max(1, min(200, int(limit))))
    with _connect(db_path) as conn:
        rows = conn.execute(
            f"""
            SELECT id, timestamp_utc, email, action, dry_run, ok, ticket, volume, note, payload_json
            FROM trade_audit
            {where}
            ORDER BY id DESC
            LIMIT ?
            """,
            params,
        ).fetchall()
    out: list[dict[str, Any]] = []
    for r in rows:
        item = dict(r)
        payload = {}
        raw = item.pop("payload_json", None)
        if raw:
            try:
                payload = json.loads(raw) or {}
            except Exception:
                payload = {}
        if isinstance(payload, dict) and payload.get("reason"):
            item["reason"] = payload["reason"]
        out.append(item)
    return out


def fingerprint(ticket: int, open_time: int | float | None = None) -> str:
    if open_time:
        return f"{int(ticket)}:{int(open_time)}"
    return str(int(ticket))


def already_partial(
    ticket: int,
    open_time: int | float | None = None,
    db_path: Path = DEFAULT_DB,
) -> bool:
    init_audit_db(db_path)
    fp = fingerprint(ticket, open_time)
    with _connect(db_path) as conn:
        row = conn.execute(
            "SELECT 1 FROM partial_done WHERE fingerprint = ? OR fingerprint = ?",
            (fp, str(int(ticket))),
        ).fetchone()
    return row is not None


def mark_partial(
    ticket: int,
    open_time: int | float | None = None,
    *,
    volume: float | None = None,
    dry_run: bool = False,
    db_path: Path = DEFAULT_DB,
) -> None:
    init_audit_db(db_path)
    fp = fingerprint(ticket, open_time)
    with _connect(db_path) as conn:
        conn.execute(
            """
            INSERT OR REPLACE INTO partial_done
            (fingerprint, ticket, open_time, volume, dry_run, created_utc)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                fp,
                int(ticket),
                int(open_time) if open_time else None,
                volume,
                1 if dry_run else 0,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        conn.commit()


def clear_stale_partials(open_tickets: set[int], db_path: Path = DEFAULT_DB) -> None:
    init_audit_db(db_path)
    with _connect(db_path) as conn:
        rows = conn.execute("SELECT fingerprint, ticket FROM partial_done").fetchall()
        for r in rows:
            if int(r["ticket"]) not in open_tickets:
                conn.execute(
                    "DELETE FROM partial_done WHERE fingerprint = ?",
                    (r["fingerprint"],),
                )
        conn.commit()
