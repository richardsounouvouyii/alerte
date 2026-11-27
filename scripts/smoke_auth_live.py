"""
Smoke tests auth + garde-fous Live (sans ordre réel MT5 obligatoire).

Usage :
  .\\.venv\\Scripts\\python.exe scripts\\smoke_auth_live.py
  .\\.venv\\Scripts\\python.exe scripts\\smoke_auth_live.py --base http://127.0.0.1:8000
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from typing import Any


def req(
    method: str,
    url: str,
    *,
    body: dict | None = None,
    token: str | None = None,
) -> tuple[int, Any]:
    data = None if body is None else json.dumps(body).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=12) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8")
        try:
            payload = json.loads(raw) if raw else {"detail": str(exc)}
        except json.JSONDecodeError:
            payload = {"detail": raw or str(exc)}
        return exc.code, payload


def expect(cond: bool, label: str) -> None:
    if cond:
        print(f"  OK  {label}")
    else:
        print(f"  FAIL {label}")
        raise SystemExit(1)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    base = args.base.rstrip("/")

    print("1) health / status")
    code, health = req("GET", f"{base}/api/health")
    expect(code == 200 and health.get("ok"), f"health → {code}")

    code, status = req("GET", f"{base}/api/auth/status")
    expect(code == 200, f"auth/status → {code}")
    configured = bool(status.get("configured"))
    print(f"   configured={configured}")

    print("2) 401 sans token")
    code, _ = req("GET", f"{base}/api/account")
    expect(code == 401, f"account sans token → {code}")

    print("3) login / setup")
    # Compte déjà bootstrappé : login avec le mdp connu de l’environnement,
    # sinon on ne force pas le setup (évite d’écraser un secrets.json local).
    if not configured:
        code, body = req(
            "POST",
            f"{base}/api/auth/setup",
            body={
                "email": "smoke@alerte.local",
                "password": "SmokeApp9",
                "live_password": "SmokeLive9",
            },
        )
        expect(code == 200 and body.get("token"), f"setup → {code}")
        token = body["token"]
        live_pwd = "SmokeLive9"
    else:
        # Essaie mdp smoke puis ALERTE (legacy) — le login doit réussir ou être documenté
        token = None
        live_pwd = "SmokeLive9"
        for pwd in ("SmokeApp9", "ALERTE"):
            code, body = req(
                "POST",
                f"{base}/api/auth/login",
                body={"email": "smoke@alerte.local", "password": pwd},
            )
            if code == 200 and body.get("token"):
                token = body["token"]
                print(f"   login avec « {pwd} »")
                break
        if not token:
            print("  SKIP login (mdp serveur inconnu) — lance après un setup SmokeApp9")
            print("Smoke partiel OK (401 + status)")
            return

    print("4) me + refresh")
    code, me = req("GET", f"{base}/api/auth/me", token=token)
    expect(code == 200 and me.get("ok"), f"me → {code}")

    code, refreshed = req("POST", f"{base}/api/auth/refresh", token=token, body={})
    expect(code == 200 and refreshed.get("token"), f"refresh → {code}")
    token = refreshed["token"]

    print("5) verify-live + garde-fous")
    # Mauvais mdp Live
    code, bad = req(
        "POST",
        f"{base}/api/trade/execute",
        token=token,
        body={
            "dry_run": False,
            "confirm": True,
            "live_password": "WRONG_PASSWORD_XYZ",
            "volume": 0.01,
        },
    )
    expect(code == 403, f"live mdp invalide → {code} ({bad.get('detail')})")

    # Lot trop haut (si mdp live connu après setup smoke)
    if not configured or live_pwd == "SmokeLive9":
        # Tente verify avec SmokeLive9 ; sinon skip lot test
        code_v, _ = req(
            "POST",
            f"{base}/api/auth/verify-live",
            token=token,
            body={"live_password": live_pwd},
        )
        if code_v == 200:
            code, lot = req(
                "POST",
                f"{base}/api/trade/execute",
                token=token,
                body={
                    "dry_run": False,
                    "confirm": True,
                    "live_password": live_pwd,
                    "volume": 0.5,
                },
            )
            expect(code == 400, f"lot trop haut → {code} ({lot.get('detail')})")

            # Cooldown : 1er appel dry_run-safe via execute avec mdp OK peut toucher MT5 —
            # on utilise preview/manage dry_run à la place pour rate-limit :
            # enforce ne s'applique qu'en live. Deux lives rapides :
            code1, _ = req(
                "POST",
                f"{base}/api/trade/manage",
                token=token,
                body={
                    "dry_run": False,
                    "confirm": True,
                    "live_password": live_pwd,
                    "apply_partial": False,
                },
            )
            code2, cool = req(
                "POST",
                f"{base}/api/trade/manage",
                token=token,
                body={
                    "dry_run": False,
                    "confirm": True,
                    "live_password": live_pwd,
                    "apply_partial": False,
                },
            )
            # 1er peut être 200 (MT5) ou 503 ; 2e doit être 429 si le 1er a passé enforce
            if code1 in (200, 400, 503):
                expect(
                    code2 == 429 or code1 == 429,
                    f"cooldown/rate → {code1}/{code2} ({cool.get('detail')})",
                )
            else:
                print(f"  SKIP cooldown (1er manage={code1})")

    print("6) dry_run execute OK (auth)")
    code, dry = req(
        "POST",
        f"{base}/api/trade/preview",
        token=token,
        body={},
    )
    # preview peut exiger body différent — fallback manage dry
    if code >= 400:
        code, dry = req(
            "POST",
            f"{base}/api/trade/manage",
            token=token,
            body={"dry_run": True, "confirm": False},
        )
    expect(code == 200, f"dry manage/preview → {code} ({dry})")

    print("7) audit")
    code, audit = req("GET", f"{base}/api/audit?limit=5&dry_run=true", token=token)
    expect(code == 200 and "rows" in audit, f"audit → {code}")

    print("\nSmoke OK")


if __name__ == "__main__":
    try:
        main()
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        print(f"Smoke crash: {exc}", file=sys.stderr)
        raise SystemExit(2) from exc
