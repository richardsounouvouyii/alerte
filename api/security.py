"""
Auth locale + garde-fous Live pour l'API Alerte.

- Mot de passe app + mdp Live stockés dans data/secrets.json
- Tokens Bearer (HMAC) avec expiration
- Rate-limit / cooldown / plafond lot pour les actions Live
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import time
from pathlib import Path
from typing import Any

from fastapi import Header, HTTPException

from market_intel.config import LOT_MAX

ROOT = Path(__file__).resolve().parent.parent
SECRETS_PATH = ROOT / "data" / "secrets.json"

DEFAULT_APP_PASSWORD = os.environ.get("ALERTE_APP_PASSWORD", "ALERTE")
DEFAULT_LIVE_PASSWORD = os.environ.get("ALERTE_LIVE_PASSWORD", "ALERTE")

TOKEN_TTL_SEC = int(os.environ.get("ALERTE_TOKEN_TTL", str(60 * 60 * 24)))  # 24 h
LIVE_COOLDOWN_SEC = float(os.environ.get("ALERTE_LIVE_COOLDOWN", "3"))
LIVE_MAX_PER_WINDOW = int(os.environ.get("ALERTE_LIVE_MAX", "12"))
LIVE_WINDOW_SEC = int(os.environ.get("ALERTE_LIVE_WINDOW", "300"))  # 5 min

_live_hits: list[float] = []
_last_live_at: float = 0.0


def _load_raw() -> dict[str, Any]:
    try:
        if SECRETS_PATH.exists():
            data = json.loads(SECRETS_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
    except Exception:
        pass
    return {}


def _save_raw(data: dict[str, Any]) -> None:
    SECRETS_PATH.parent.mkdir(parents=True, exist_ok=True)
    SECRETS_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


def ensure_secrets() -> dict[str, Any]:
    data = _load_raw()
    changed = False
    if not data.get("token_secret"):
        data["token_secret"] = secrets.token_hex(32)
        changed = True
    if not data.get("app_password"):
        data["app_password"] = DEFAULT_APP_PASSWORD
        data["bootstrapped"] = False
        changed = True
    if not data.get("live_password"):
        data["live_password"] = DEFAULT_LIVE_PASSWORD
        changed = True
    if "bootstrapped" not in data:
        # déjà un mdp custom = considéré bootstrappé
        data["bootstrapped"] = data.get("app_password") != DEFAULT_APP_PASSWORD
        changed = True
    if changed:
        _save_raw(data)
    return data


def auth_status() -> dict[str, Any]:
    data = ensure_secrets()
    return {
        "configured": bool(data.get("bootstrapped")),
        "default_hint": not bool(data.get("bootstrapped")),
        "live_password_set": bool(data.get("live_password")),
        "token_ttl_sec": TOKEN_TTL_SEC,
        "lot_max": LOT_MAX,
        "live_cooldown_sec": LIVE_COOLDOWN_SEC,
        "live_max_per_window": LIVE_MAX_PER_WINDOW,
        "live_window_sec": LIVE_WINDOW_SEC,
    }


def _reject_default_password(password: str, *, label: str) -> str:
    clean = str(password or "").strip()
    if len(clean) < 4:
        raise HTTPException(status_code=400, detail=f"{label} trop court (min. 4)")
    if clean.upper() == DEFAULT_APP_PASSWORD.upper():
        raise HTTPException(
            status_code=400,
            detail=f"{label} : choisis autre chose que le défaut {DEFAULT_APP_PASSWORD}",
        )
    return clean


def setup_passwords(app_password: str, live_password: str | None = None) -> dict[str, Any]:
    data = ensure_secrets()
    if data.get("bootstrapped"):
        raise HTTPException(status_code=400, detail="Déjà configuré — utilise /api/auth/login")
    clean = _reject_default_password(app_password, label="Mot de passe app")
    data["app_password"] = clean
    if not live_password:
        raise HTTPException(
            status_code=400,
            detail="Mot de passe Live requis au 1er setup (différent de ALERTE)",
        )
    live = _reject_default_password(live_password, label="Mot de passe Live")
    data["live_password"] = live
    data["bootstrapped"] = True
    _save_raw(data)
    return {"ok": True, "configured": True}


def verify_app_password(password: str) -> bool:
    data = ensure_secrets()
    return hmac.compare_digest(str(password or ""), str(data.get("app_password") or ""))


def change_app_password(current: str, new_password: str) -> None:
    if not verify_app_password(current):
        raise HTTPException(status_code=403, detail="Mot de passe actuel incorrect")
    clean = _reject_default_password(new_password, label="Nouveau mot de passe")
    data = ensure_secrets()
    data["app_password"] = clean
    data["bootstrapped"] = True
    _save_raw(data)


def get_live_password() -> str:
    return str(ensure_secrets().get("live_password") or DEFAULT_LIVE_PASSWORD)


def live_password_is_default() -> bool:
    return get_live_password().upper() == DEFAULT_LIVE_PASSWORD.upper()


def set_live_password(password: str) -> None:
    clean = _reject_default_password(password, label="Mot de passe Live")
    data = ensure_secrets()
    data["live_password"] = clean
    _save_raw(data)


def verify_live_password(password: str | None) -> None:
    expected = get_live_password()
    if not password or not hmac.compare_digest(str(password), expected):
        raise HTTPException(
            status_code=403,
            detail="Mot de passe Live invalide — action réelle refusée",
        )


def _b64url(raw: bytes) -> str:
    import base64

    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _b64url_decode(raw: str) -> bytes:
    import base64

    pad = "=" * (-len(raw) % 4)
    return base64.urlsafe_b64decode(raw + pad)


def issue_token(email: str) -> dict[str, Any]:
    data = ensure_secrets()
    now = int(time.time())
    exp = now + TOKEN_TTL_SEC
    payload = json.dumps(
        {"email": email, "iat": now, "exp": exp, "nonce": secrets.token_hex(8)},
        separators=(",", ":"),
    ).encode("utf-8")
    body = _b64url(payload)
    sig = _b64url(
        hmac.new(
            str(data["token_secret"]).encode("utf-8"),
            body.encode("ascii"),
            hashlib.sha256,
        ).digest()
    )
    token = f"{body}.{sig}"
    return {
        "token": token,
        "token_type": "Bearer",
        "expires_at": exp,
        "email": email,
    }


def decode_token(token: str) -> dict[str, Any]:
    data = ensure_secrets()
    try:
        body, sig = token.split(".", 1)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail="Token invalide") from exc
    expect = _b64url(
        hmac.new(
            str(data["token_secret"]).encode("utf-8"),
            body.encode("ascii"),
            hashlib.sha256,
        ).digest()
    )
    if not hmac.compare_digest(sig, expect):
        raise HTTPException(status_code=401, detail="Token invalide")
    try:
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=401, detail="Token illisible") from exc
    if int(payload.get("exp") or 0) < int(time.time()):
        raise HTTPException(status_code=401, detail="Session expirée — reconnecte-toi")
    return payload


def require_auth(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authorization Bearer requis")
    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail="Token manquant")
    return decode_token(token)


def enforce_live_guards(
    *,
    dry_run: bool,
    confirm: bool,
    live_password: str | None,
    volume: float | None = None,
) -> None:
    """Appeler avant toute action qui peut toucher MT5 en réel."""
    if dry_run:
        return
    if not confirm:
        raise HTTPException(
            status_code=400,
            detail="Pour un ordre réel, envoyer dry_run=false et confirm=true",
        )
    verify_live_password(live_password)

    global _last_live_at, _live_hits
    now = time.time()
    if now - _last_live_at < LIVE_COOLDOWN_SEC:
        wait = round(LIVE_COOLDOWN_SEC - (now - _last_live_at), 1)
        raise HTTPException(
            status_code=429,
            detail=f"Cooldown-froid Live : attends {wait}s",
        )

    _live_hits = [t for t in _live_hits if now - t <= LIVE_WINDOW_SEC]
    if len(_live_hits) >= LIVE_MAX_PER_WINDOW:
        raise HTTPException(
            status_code=429,
            detail=(
                f"Rate-limit Live : max {LIVE_MAX_PER_WINDOW} actions "
                f"/{LIVE_WINDOW_SEC}s"
            ),
        )

    if volume is not None:
        try:
            vol = float(volume)
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail="Volume invalide") from exc
        if vol > LOT_MAX + 1e-9:
            raise HTTPException(
                status_code=400,
                detail=f"Lot {vol} > plafond serveur {LOT_MAX}",
            )
        if vol <= 0:
            raise HTTPException(status_code=400, detail="Volume doit être > 0")

    _live_hits.append(now)
    _last_live_at = now


def mark_live_ok() -> None:
    """Hook réservé si on veut compter seulement les succès — déjà compté dans enforce."""
    return None
