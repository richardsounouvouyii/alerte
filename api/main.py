"""
API locale pour le dashboard React (plus besoin de n8n pour voir l'état).

Lance :
  .\\.venv\\Scripts\\python.exe -m uvicorn api.main:app --reload --host 127.0.0.1 --port 8000
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
from typing import Any

import MetaTrader5 as mt5
from fastapi import Depends, FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from api.security import (
    auth_status,
    change_app_password,
    enforce_live_guards,
    ensure_secrets,
    issue_token,
    live_password_is_default,
    require_auth,
    set_live_password,
    setup_passwords,
    verify_app_password,
    verify_live_password,
)
from market_intel import run_full_analysis
from market_intel.audit import list_audit, log_trade_audit
from market_intel.execution import close_position, execute_trade, modify_position, preview_trade
from market_intel.backtest import run_backtest
from market_intel.calibration import calibrate_from_journal, weights_status
from market_intel.journal import evaluate_pending, get_stats, log_signal, maybe_auto_evaluate
from market_intel.model_feedback import build_model_feedback
from market_intel.cot_sentiment import fetch_euro_fx_cot
from market_intel.news_filter import analyze_news_window
from market_intel.reliability import reliability_gate
from market_intel.suggestions import build_suggestion, evaluate_suggestion
from market_intel.pending_limits import audit_pending_limits
from market_intel.trailing import simulate_or_apply_trailing
from market_intel.whatsapp_brief import build_directional_points

SYMBOL_CANDIDATES = ("EURUSDm", "EURUSD")

app = FastAPI(title="Alerte Forex API", version="1.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ensure_secrets()


class TradeRequest(BaseModel):
    """dry_run=True par défaut — aucun ordre réel tant que non forcé."""

    dry_run: bool = True
    confirm: bool = False
    live_password: str | None = None
    volume: float | None = Field(default=None, gt=0, le=1)
    sl: float | None = None
    tp: float | None = None
    price: float | None = None


class CloseRequest(BaseModel):
    ticket: int = Field(..., gt=0)
    dry_run: bool = True
    confirm: bool = False
    live_password: str | None = None
    volume: float | None = Field(default=None, gt=0, le=200)


class ModifyRequest(BaseModel):
    ticket: int = Field(..., gt=0)
    sl: float | None = None
    tp: float | None = None
    dry_run: bool = True
    confirm: bool = False
    live_password: str | None = None


class ManageRequest(BaseModel):
    """Trailing / BE / adverse / TP+ / partial sur les positions ouvertes."""

    dry_run: bool = True
    confirm: bool = False
    live_password: str | None = None
    apply_adverse: bool = True
    apply_tp_extend: bool = True
    apply_partial: bool = True
    use_signal: bool = True
    signal: str | None = None
    score: float | None = None
    # Défaut OFF : ne jamais annuler tes LIMIT sans action explicite
    cancel_stale_limits: bool = False


class PendingLimitsRequest(BaseModel):
    dry_run: bool = True
    confirm: bool = False
    live_password: str | None = None
    signal: str | None = None


class ModelFeedbackRequest(BaseModel):
    """Stats Bilan (front) pour croiser avec le journal serveur."""

    judged: int | None = None
    missedWins: int | None = None
    dodged: int | None = None
    unjudged: int | None = None


class SemiAutoRequest(BaseModel):
    """Prise de position auto (Limits only) — exige fiabilité journal."""

    live_password: str
    max_lot: float = Field(default=0.03, gt=0, le=0.05)
    min_score: int = Field(default=14, ge=8, le=30)


class EvaluateSuggestRequest(BaseModel):
    side: str
    entry: float
    sl: float
    tp: float
    opened_at: str
    volume: float = Field(default=0.01, gt=0, le=1)
    symbol: str | None = None


class LoginRequest(BaseModel):
    email: str = "trader@alerte.local"
    password: str


class SetupRequest(BaseModel):
    password: str
    live_password: str | None = None
    email: str = "trader@alerte.local"


class ChangePasswordRequest(BaseModel):
    current: str
    new_password: str


class LivePasswordRequest(BaseModel):
    live_password: str


class VerifyLiveRequest(BaseModel):
    live_password: str


def _ensure_mt5() -> None:
    if not mt5.initialize():
        raise HTTPException(status_code=503, detail=f"MT5 indisponible: {mt5.last_error()}")


def _resolve_symbol() -> str:
    for name in SYMBOL_CANDIDATES:
        info = mt5.symbol_info(name)
        if info is None:
            continue
        if not info.visible:
            mt5.symbol_select(name, True)
        return name
    raise HTTPException(status_code=404, detail="Symbole EURUSD introuvable")


def _json_safe(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {k: _json_safe(v) for k, v in obj.items() if k != "_df"}
    if isinstance(obj, list):
        return [_json_safe(x) for x in obj]
    if isinstance(obj, (datetime,)):
        return obj.isoformat()
    if hasattr(obj, "item"):
        try:
            return obj.item()
        except Exception:
            return str(obj)
    return obj


def _account_payload() -> dict:
    acc = mt5.account_info()
    term = mt5.terminal_info()
    if acc is None:
        raise HTTPException(status_code=503, detail="Compte MT5 illisible")
    return {
        "login": acc.login,
        "server": acc.server,
        "balance": acc.balance,
        "equity": acc.equity,
        "margin_free": acc.margin_free,
        "currency": acc.currency,
        "trade_allowed": acc.trade_allowed,
        "terminal": term.name if term else None,
    }


def _positions_payload() -> dict:
    symbol = _resolve_symbol()
    tick = mt5.symbol_info_tick(symbol)
    rows = []
    for p in mt5.positions_get(symbol=symbol) or []:
        is_buy = p.type == mt5.POSITION_TYPE_BUY
        open_px = float(p.price_open)
        cur_px = float(p.price_current)
        sl = float(p.sl) if p.sl else 0.0
        tp = float(p.tp) if p.tp else 0.0
        move = (cur_px - open_px) if is_buy else (open_px - cur_px)
        pips = move * 10000
        sl_pips = abs(cur_px - sl) * 10000 if sl else None
        tp_pips = abs(tp - cur_px) * 10000 if tp else None
        risk_pips = abs(open_px - sl) * 10000 if sl else None
        reward_pips = abs(tp - open_px) * 10000 if tp else None
        rr = (
            round(reward_pips / risk_pips, 2)
            if risk_pips and reward_pips and risk_pips > 0
            else None
        )
        rows.append(
            {
                "ticket": p.ticket,
                "symbol": p.symbol,
                "type": "BUY" if is_buy else "SELL",
                "volume": float(p.volume),
                "price_open": open_px,
                "sl": sl or None,
                "tp": tp or None,
                "profit": float(p.profit),
                "swap": float(getattr(p, "swap", 0) or 0),
                "price_current": cur_px,
                "comment": p.comment,
                "magic": int(getattr(p, "magic", 0) or 0),
                "identifier": int(getattr(p, "identifier", 0) or 0),
                "reason": int(getattr(p, "reason", 0) or 0),
                "time": datetime.fromtimestamp(int(p.time)).isoformat(),
                "time_update": datetime.fromtimestamp(
                    int(getattr(p, "time_update", p.time))
                ).isoformat(),
                "pips": round(pips, 1),
                "sl_pips": round(sl_pips, 1) if sl_pips is not None else None,
                "tp_pips": round(tp_pips, 1) if tp_pips is not None else None,
                "risk_pips": round(risk_pips, 1) if risk_pips is not None else None,
                "reward_pips": round(reward_pips, 1) if reward_pips is not None else None,
                "risk_reward": rr,
                "bid": tick.bid if tick else None,
                "ask": tick.ask if tick else None,
            }
        )
    return {
        "symbol": symbol,
        "bid": tick.bid if tick else None,
        "ask": tick.ask if tick else None,
        "positions": rows,
        "count": len(rows),
    }


# ---------------------------------------------------------------------------
# Auth (public)
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health() -> dict:
    ok = mt5.initialize()
    if ok:
        mt5.shutdown()
    return {"ok": True, "mt5": bool(ok)}


@app.get("/api/auth/status")
def api_auth_status() -> dict:
    return auth_status()


@app.post("/api/auth/setup")
def api_auth_setup(body: SetupRequest) -> dict:
    setup_passwords(body.password, body.live_password)
    email = (body.email or "trader@alerte.local").strip() or "trader@alerte.local"
    tok = issue_token(email)
    return {"ok": True, **tok, "name": email.split("@")[0] or "Trader"}


@app.post("/api/auth/login")
def api_auth_login(body: LoginRequest) -> dict:
    if not verify_app_password(body.password):
        raise HTTPException(status_code=403, detail="Mot de passe incorrect")
    email = (body.email or "trader@alerte.local").strip() or "trader@alerte.local"
    tok = issue_token(email)
    return {"ok": True, **tok, "name": email.split("@")[0] or "Trader"}


@app.post("/api/auth/password")
def api_auth_password(
    body: ChangePasswordRequest,
    user: dict = Depends(require_auth),
) -> dict:
    change_app_password(body.current, body.new_password)
    return {"ok": True, "email": user.get("email")}


@app.post("/api/auth/live-password")
def api_auth_live_password(
    body: LivePasswordRequest,
    user: dict = Depends(require_auth),
) -> dict:
    set_live_password(body.live_password)
    return {"ok": True, "email": user.get("email")}


@app.get("/api/auth/me")
def api_auth_me(user: dict = Depends(require_auth)) -> dict:
    return {
        "ok": True,
        "email": user.get("email"),
        "exp": user.get("exp"),
        "live_is_default": live_password_is_default(),
        "live_password_set": True,
        "token_ttl_sec": auth_status().get("token_ttl_sec"),
    }


@app.post("/api/auth/refresh")
def api_auth_refresh(user: dict = Depends(require_auth)) -> dict:
    email = (user.get("email") or "trader@alerte.local").strip()
    tok = issue_token(email)
    return {"ok": True, **tok, "name": email.split("@")[0] or "Trader"}


@app.post("/api/auth/verify-live")
def api_auth_verify_live(
    body: VerifyLiveRequest,
    user: dict = Depends(require_auth),
) -> dict:
    verify_live_password(body.live_password)
    return {
        "ok": True,
        "email": user.get("email"),
        "live_is_default": live_password_is_default(),
    }


@app.get("/api/audit")
def api_audit(
    limit: int = 40,
    action: str | None = None,
    dry_run: bool | None = None,
    ok: bool | None = None,
    user: dict = Depends(require_auth),
) -> dict:
    return {
        "ok": True,
        "rows": list_audit(limit=limit, action=action, dry_run=dry_run, ok=ok),
        "email": user.get("email"),
    }


@app.get("/api/model/weights")
def api_model_weights(user: dict = Depends(require_auth)) -> dict:
    return _json_safe({**weights_status(), "email": user.get("email")})


@app.post("/api/model/calibrate")
def api_model_calibrate(user: dict = Depends(require_auth)) -> dict:
    # Évalue d'abord les PENDING pour enrichir TP/SL si MT5 dispo
    try:
        _ensure_mt5()
        try:
            symbol = _resolve_symbol()
            evaluate_pending(symbol)
        finally:
            mt5.shutdown()
    except Exception:
        pass
    out = calibrate_from_journal()
    return _json_safe({**out, "email": user.get("email")})


@app.get("/api/model/feedback")
def api_model_feedback_get(user: dict = Depends(require_auth)) -> dict:
    return _json_safe({**build_model_feedback(None), "email": user.get("email")})


@app.post("/api/model/feedback")
def api_model_feedback_post(
    body: ModelFeedbackRequest = ModelFeedbackRequest(),
    user: dict = Depends(require_auth),
) -> dict:
    lab = {
        "judged": body.judged,
        "missedWins": body.missedWins,
        "dodged": body.dodged,
        "unjudged": body.unjudged,
    }
    return _json_safe({**build_model_feedback(lab), "email": user.get("email")})


@app.get("/api/news")
def api_news(user: dict = Depends(require_auth)) -> dict:
    return _json_safe({**analyze_news_window(), "email": user.get("email")})


@app.get("/api/cot")
def api_cot(user: dict = Depends(require_auth)) -> dict:
    """COT Euro FX (CFTC) — biais specs + proxy retail, sans clé API."""
    return _json_safe({**fetch_euro_fx_cot(), "email": user.get("email")})


@app.get("/api/model/reliability")
def api_model_reliability(user: dict = Depends(require_auth)) -> dict:
    """Semi-auto déverrouillé seulement si les seuils journal sont atteints."""
    return _json_safe({**reliability_gate(), "email": user.get("email")})


@app.get("/api/backtest")
def api_backtest(
    days: int = 14,
    step: int = 6,
    min_score: int = 11,
    realistic: int = 1,
    user: dict = Depends(require_auth),
) -> dict:
    """Backtest paper lecture seule — ne touche PAS aux positions / ordres MT5."""
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        out = run_backtest(
            symbol,
            days=max(3, min(60, int(days))),
            step_m5=max(1, min(24, int(step))),
            min_score=max(8, min(20, int(min_score))),
            realistic=bool(int(realistic)),
        )
        return _json_safe({**out, "email": user.get("email")})
    finally:
        mt5.shutdown()


# ---------------------------------------------------------------------------
# Market (auth requis)
# ---------------------------------------------------------------------------


@app.get("/api/account")
def account(user: dict = Depends(require_auth)) -> dict:
    _ensure_mt5()
    try:
        return _account_payload()
    finally:
        mt5.shutdown()


@app.get("/api/positions")
def positions(user: dict = Depends(require_auth)) -> dict:
    _ensure_mt5()
    try:
        return _positions_payload()
    finally:
        mt5.shutdown()


@app.get("/api/analysis")
def analysis(user: dict = Depends(require_auth)) -> dict:
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        result = run_full_analysis(symbol, dry_run=True)
        brief = build_directional_points(result)
        journal_id = log_signal(result, dry_run=True)
        payload = {
            **result,
            "symbole": result["symbole"],
            "action": result["signal"],
            "score": result["score"],
            "prix": result["prix"],
            "stop_loss": result["stop_loss"],
            "take_profit": result["take_profit"],
            "summary": result["summary"],
            "plan_trade": brief["plan_trade"],
            "action_ligne": brief["action_ligne"],
            "points_haussiers": brief.get("points_haussiers"),
            "points_baissiers": brief.get("points_baissiers"),
            "points_neutres": brief.get("points_neutres"),
            "journal_id": journal_id,
            "dry_run": True,
        }
        return _json_safe(payload)
    finally:
        mt5.shutdown()


@app.get("/api/journal")
def journal(user: dict = Depends(require_auth)) -> dict:
    return _json_safe(get_stats())


@app.post("/api/journal/evaluate")
def journal_evaluate(
    max_age_hours: int | None = None,
    user: dict = Depends(require_auth),
) -> dict:
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        kwargs = {}
        if max_age_hours is not None:
            kwargs["max_age_hours"] = max(6, min(168, int(max_age_hours)))
        updated = evaluate_pending(symbol, **kwargs)
        return {"ok": True, "count": len(updated), "updated": _json_safe(updated)}
    finally:
        mt5.shutdown()


@app.get("/api/candles")
def candles(tf: str = "M5", count: int = 80, user: dict = Depends(require_auth)) -> dict:
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        mapping = {
            "M1": mt5.TIMEFRAME_M1,
            "M5": mt5.TIMEFRAME_M5,
            "M15": mt5.TIMEFRAME_M15,
            "M30": mt5.TIMEFRAME_M30,
            "H1": mt5.TIMEFRAME_H1,
            "H4": mt5.TIMEFRAME_H4,
            "D1": mt5.TIMEFRAME_D1,
        }
        timeframe = mapping.get(tf.upper(), mt5.TIMEFRAME_M5)
        count = max(20, min(300, int(count)))
        rates = mt5.copy_rates_from_pos(symbol, timeframe, 0, count)
        if rates is None:
            raise HTTPException(status_code=503, detail="Chandeliers illisibles")
        rows = []
        for r in rates:
            rows.append(
                {
                    "time": datetime.fromtimestamp(int(r["time"])).isoformat(),
                    "open": float(r["open"]),
                    "high": float(r["high"]),
                    "low": float(r["low"]),
                    "close": float(r["close"]),
                    "tick_volume": int(r["tick_volume"]),
                }
            )
        return {"symbol": symbol, "tf": tf.upper(), "candles": rows}
    finally:
        mt5.shutdown()


@app.get("/api/history")
def history(user: dict = Depends(require_auth)) -> dict:
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        from_date = datetime.now() - timedelta(days=7)
        deals = mt5.history_deals_get(from_date, datetime.now())
        rows = []
        for d in deals or []:
            if d.symbol != symbol:
                continue
            rows.append(
                {
                    "ticket": d.ticket,
                    "order": d.order,
                    "position_id": d.position_id,
                    "volume": float(d.volume),
                    "price": float(d.price),
                    "profit": float(d.profit),
                    "swap": float(getattr(d, "swap", 0) or 0),
                    "commission": float(getattr(d, "commission", 0) or 0),
                    "fee": float(getattr(d, "fee", 0) or 0),
                    "type": int(d.type),
                    "type_label": "BUY" if d.type == 0 else "SELL" if d.type == 1 else str(d.type),
                    "entry": int(getattr(d, "entry", 0) or 0),
                    "entry_label": (
                        "in"
                        if int(getattr(d, "entry", 0) or 0) == 0
                        else "out"
                        if int(getattr(d, "entry", 0) or 0) == 1
                        else str(getattr(d, "entry", ""))
                    ),
                    "magic": int(getattr(d, "magic", 0) or 0),
                    "reason": int(getattr(d, "reason", 0) or 0),
                    "comment": d.comment or "",
                    "symbol": d.symbol,
                    "time": datetime.fromtimestamp(d.time).isoformat(),
                }
            )
        rows.reverse()
        return {"symbol": symbol, "deals": rows[:40]}
    finally:
        mt5.shutdown()


@app.get("/api/suggest")
def suggest(user: dict = Depends(require_auth)) -> dict:
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        # Auto-évalue les PENDING (throttle 15 min) pour faire avancer la fiabilité
        auto_eval = {"ok": True, "skipped": True, "count": 0}
        try:
            auto_eval = maybe_auto_evaluate(symbol)
        except Exception:
            pass
        result = run_full_analysis(symbol, dry_run=True)
        try:
            log_signal(result, dry_run=True)
        except Exception:
            pass
        payload = build_suggestion(result)
        payload["journal_auto_eval"] = {
            "count": auto_eval.get("count", 0),
            "skipped": auto_eval.get("skipped", True),
            "reason": auto_eval.get("reason"),
        }
        brief = build_directional_points(result)
        payload["analysis"] = {
            "symbole": result["symbole"],
            "action": result["signal"],
            "score": result["score"],
            "prix": result["prix"],
            "stop_loss": result["stop_loss"],
            "take_profit": result["take_profit"],
            "summary": result["summary"],
            "plan_trade": brief["plan_trade"],
            "action_ligne": brief["action_ligne"],
            "timestamp_utc": result.get("timestamp_utc"),
            "dry_run": True,
        }
        return _json_safe(payload)
    finally:
        mt5.shutdown()


@app.post("/api/suggest/evaluate")
def suggest_evaluate(
    body: EvaluateSuggestRequest,
    user: dict = Depends(require_auth),
) -> dict:
    _ensure_mt5()
    try:
        opened = body.opened_at
        if isinstance(opened, str):
            try:
                opened = datetime.fromisoformat(opened.replace("Z", "+00:00"))
            except ValueError:
                opened = datetime.utcnow()
            if opened.tzinfo is not None:
                opened = opened.replace(tzinfo=None)
        return _json_safe(
            evaluate_suggestion(
                side=body.side,
                entry=body.entry,
                sl=body.sl,
                tp=body.tp,
                opened_at=opened,
                volume=body.volume,
                symbol=body.symbol,
            )
        )
    finally:
        mt5.shutdown()


# ---------------------------------------------------------------------------
# Trade
# ---------------------------------------------------------------------------


@app.post("/api/trade/preview")
def trade_preview(
    body: TradeRequest = TradeRequest(),
    user: dict = Depends(require_auth),
) -> dict:
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        result = run_full_analysis(symbol, dry_run=True)
        return _json_safe(
            preview_trade(
                result,
                volume=body.volume,
                sl=body.sl,
                tp=body.tp,
                price=body.price,
            )
        )
    finally:
        mt5.shutdown()


@app.post("/api/trade/semi-auto")
def trade_semi_auto(body: SemiAutoRequest, user: dict = Depends(require_auth)) -> dict:
    """
    Place un LIMIT Live sans slide UI — seulement si reliability_gate.ready.
    N'envoie JAMAIS de MARKET. Ne touche pas aux positions déjà ouvertes.
    """
    gate = reliability_gate()
    if not gate.get("ready"):
        raise HTTPException(
            status_code=403,
            detail=gate.get("summary")
            or "Semi-auto verrouillé — fiabilité insuffisante",
        )

    email = user.get("email")

    def _skip(reason: str, note: str, **extra):
        log_trade_audit(
            action="semi_auto_skip",
            dry_run=False,
            ok=True,
            note=note,
            email=email,
            payload={"reason": reason, **extra},
        )
        return _json_safe(
            {
                "ok": True,
                "sent": False,
                "skipped": True,
                "reason": reason,
                "note": note,
                **extra,
            }
        )

    enforce_live_guards(
        dry_run=False,
        confirm=True,
        live_password=body.live_password,
        volume=body.max_lot,
    )
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        # Déjà un LIMIT Alerte en attente → ne pas empiler
        from market_intel.pending_limits import audit_pending_limits

        pending = audit_pending_limits(symbol, dry_run=True)
        if int(pending.get("count") or 0) > 0:
            return _skip(
                "limit_already_pending",
                f"Semi-auto skip — {pending.get('count')} LIMIT déjà en attente",
                pending_limits=pending,
            )

        result = run_full_analysis(symbol, dry_run=True)
        score = abs(float(result.get("score") or 0))
        signal = result.get("signal")
        if signal not in ("BUY", "SELL") or score < int(body.min_score):
            return _skip(
                "score_or_signal",
                f"Semi-auto skip — signal={signal} |score|={score} (min {body.min_score})",
                score=result.get("score"),
                signal=signal,
            )

        brief = build_directional_points(result)
        plan = brief.get("plan_trade") or {}
        ordre_type = plan.get("ordre_type") or ""
        if "LIMIT" not in str(ordre_type).upper():
            return _skip(
                "not_limit",
                f"Semi-auto skip — type {ordre_type} (Limits only)",
                ordre_type=ordre_type,
            )

        if result.get("news", {}).get("blocking"):
            note = result["news"].get("note") or "News blocking"
            log_trade_audit(
                action="semi_auto_skip",
                dry_run=False,
                ok=False,
                note=note,
                email=email,
                payload={"reason": "news"},
            )
            return _json_safe(
                {
                    "ok": False,
                    "sent": False,
                    "skipped": True,
                    "reason": "news",
                    "note": note,
                }
            )

        vol = min(float(plan.get("lot") or body.max_lot), float(body.max_lot))
        out = execute_trade(
            result,
            dry_run=False,
            volume=vol,
            sl=plan.get("ordre_sl"),
            tp=plan.get("ordre_tp"),
            price=plan.get("ordre_prix"),
        )
        if out.get("ok") and out.get("sent"):
            log_signal(result, dry_run=False)
        log_trade_audit(
            action="semi_auto",
            dry_run=False,
            ok=bool(out.get("ok")),
            volume=vol,
            note=out.get("note"),
            email=email,
            payload={"sent": out.get("sent"), "ordre_type": ordre_type, "score": score},
        )
        return _json_safe({**out, "semi_auto": True, "reliability": gate})
    finally:
        mt5.shutdown()


@app.post("/api/trade/execute")
def trade_execute(body: TradeRequest, user: dict = Depends(require_auth)) -> dict:
    enforce_live_guards(
        dry_run=body.dry_run,
        confirm=body.confirm,
        live_password=body.live_password,
        volume=body.volume,
    )
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        result = run_full_analysis(symbol, dry_run=True)
        out = execute_trade(
            result,
            dry_run=body.dry_run,
            volume=body.volume,
            sl=body.sl,
            tp=body.tp,
            price=body.price,
        )
        if out.get("ok") and not body.dry_run and out.get("sent"):
            log_signal(result, dry_run=False)
        log_trade_audit(
            action="execute",
            dry_run=body.dry_run,
            ok=bool(out.get("ok")),
            volume=body.volume or (out.get("order") or {}).get("volume"),
            note=out.get("note"),
            email=user.get("email"),
            payload={"sent": out.get("sent"), "dry_run": out.get("dry_run")},
        )
        return _json_safe(out)
    finally:
        mt5.shutdown()


@app.post("/api/trade/close")
def trade_close(body: CloseRequest, user: dict = Depends(require_auth)) -> dict:
    enforce_live_guards(
        dry_run=body.dry_run,
        confirm=body.confirm,
        live_password=body.live_password,
        volume=body.volume,
    )
    _ensure_mt5()
    try:
        out = close_position(body.ticket, dry_run=body.dry_run, volume=body.volume)
        log_trade_audit(
            action="close_partial" if out.get("partial") else "close",
            dry_run=body.dry_run,
            ok=bool(out.get("ok")),
            ticket=body.ticket,
            volume=out.get("volume") or body.volume,
            note=out.get("note"),
            email=user.get("email"),
            payload=out,
        )
        return _json_safe(out)
    finally:
        mt5.shutdown()


@app.post("/api/trade/modify")
def trade_modify(body: ModifyRequest, user: dict = Depends(require_auth)) -> dict:
    if body.sl is None and body.tp is None:
        raise HTTPException(status_code=400, detail="Fournir sl et/ou tp")
    enforce_live_guards(
        dry_run=body.dry_run,
        confirm=body.confirm,
        live_password=body.live_password,
    )
    _ensure_mt5()
    try:
        out = modify_position(
            body.ticket,
            sl=body.sl,
            tp=body.tp,
            dry_run=body.dry_run,
        )
        log_trade_audit(
            action="modify",
            dry_run=body.dry_run,
            ok=bool(out.get("ok")),
            ticket=body.ticket,
            note=out.get("note"),
            email=user.get("email"),
            payload={"sl": body.sl, "tp": body.tp},
        )
        return _json_safe(out)
    finally:
        mt5.shutdown()


@app.post("/api/trade/pending-limits")
def trade_pending_limits(
    body: PendingLimitsRequest = PendingLimitsRequest(),
    user: dict = Depends(require_auth),
) -> dict:
    """Audit / annulation des LIMIT Alerte périmés."""
    enforce_live_guards(
        dry_run=body.dry_run,
        confirm=body.confirm,
        live_password=body.live_password,
    )
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        out = audit_pending_limits(
            symbol,
            dry_run=body.dry_run,
            signal=body.signal,
        )
        if not body.dry_run:
            log_trade_audit(
                action="cancel_limits",
                dry_run=False,
                ok=bool(out.get("ok")),
                note=out.get("note"),
                email=user.get("email"),
                payload={"cancelled": out.get("cancelled"), "stale": out.get("stale")},
            )
        return _json_safe(out)
    finally:
        mt5.shutdown()


@app.post("/api/trade/manage")
def trade_manage(body: ManageRequest, user: dict = Depends(require_auth)) -> dict:
    enforce_live_guards(
        dry_run=body.dry_run,
        confirm=body.confirm,
        live_password=body.live_password,
    )
    _ensure_mt5()
    try:
        symbol = _resolve_symbol()
        signal = body.signal
        score = body.score
        if body.use_signal and signal is None:
            try:
                result = run_full_analysis(symbol, dry_run=True)
                signal = result.get("signal")
                score = result.get("score")
            except Exception:
                signal = None
                score = None
        out = simulate_or_apply_trailing(
            symbol,
            dry_run=body.dry_run,
            signal=signal if body.use_signal else None,
            score=score if body.use_signal else None,
            apply_adverse=body.apply_adverse,
            apply_tp_extend=body.apply_tp_extend,
            apply_partial=body.apply_partial,
        )
        if body.cancel_stale_limits:
            limits = audit_pending_limits(
                symbol,
                dry_run=body.dry_run,
                signal=signal if body.use_signal else None,
            )
            out["pending_limits"] = limits
            if limits.get("cancelled"):
                log_trade_audit(
                    action="cancel_limits",
                    dry_run=body.dry_run,
                    ok=True,
                    note=limits.get("note"),
                    email=user.get("email"),
                    payload=limits,
                )
        out["signal"] = signal if body.use_signal else None
        out["score"] = score if body.use_signal else None
        out["symbol"] = symbol
        log_trade_audit(
            action="manage",
            dry_run=body.dry_run,
            ok=True,
            note=out.get("note"),
            email=user.get("email"),
            payload={"updates": out.get("updates"), "count": out.get("count")},
        )
        return _json_safe(out)
    finally:
        mt5.shutdown()


# ---------------------------------------------------------------------------
# WebSocket push (compte + positions)
# ---------------------------------------------------------------------------


@app.websocket("/api/ws/live")
async def ws_live(websocket: WebSocket, token: str | None = None) -> None:
    from api.security import decode_token

    await websocket.accept()
    try:
        if not token:
            await websocket.send_json({"ok": False, "error": "token requis (?token=)"})
            await websocket.close(code=4401)
            return
        decode_token(token)
    except HTTPException as exc:
        await websocket.send_json({"ok": False, "error": exc.detail})
        await websocket.close(code=4401)
        return

    try:
        while True:
            payload: dict[str, Any] = {"ok": True, "ts": datetime.utcnow().isoformat()}
            if not mt5.initialize():
                payload.update({"ok": False, "error": f"MT5: {mt5.last_error()}"})
            else:
                try:
                    payload["account"] = _account_payload()
                    payload["positions"] = _positions_payload()
                except Exception as exc:  # noqa: BLE001
                    payload.update({"ok": False, "error": str(exc)})
                finally:
                    mt5.shutdown()
            await websocket.send_json(_json_safe(payload))
            await asyncio.sleep(5)
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await websocket.close()
        except Exception:
            pass
