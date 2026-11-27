import {
  LoaderCircle,
  RefreshCw,
  Shield,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import LiveOrderGate from '../trade/LiveOrderGate'
import Panel from '../ui/Panel'
import { saveManageSettings } from '../../lib/manageSettings'

const KIND_META = {
  breakeven: { label: 'Breakeven', tone: 'badge-success' },
  trail: { label: 'Trailing', tone: 'badge-success' },
  adverse: { label: 'Adverse', tone: 'badge-error' },
  adverse_signal: { label: 'Signal flip', tone: 'badge-error' },
  tp_extend: { label: 'TP+', tone: 'badge-primary' },
  partial: { label: 'Partial 50%', tone: 'badge-warning' },
  hold: { label: 'Hold', tone: 'badge-ghost' },
}

export default function PositionManagerPanel({ manager }) {
  const { settings, busy, last, history, proposed, runManage } = manager

  const patch = (partial) => {
    saveManageSettings({ ...settings, ...partial })
  }

  return (
    <Panel title="Gestion auto SL / TP" icon={<Shield className="size-4 text-primary" />}>
      <p className="mb-3 text-xs text-base-content/55">
        Breakeven · trailing · adverse · TP+ · partial 50% TP (sécuriser une moitié).
        Scan auto en simulation ; Live = mdp + slide (ou auto Live dans Compte).
      </p>

      <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
        <label className="flex items-center gap-2 rounded-xl border border-base-300/60 bg-base-100/40 px-2.5 py-2">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-xs"
            checked={settings.autoScan}
            onChange={(e) => patch({ autoScan: e.target.checked })}
          />
          Scan auto
        </label>
        <label className="flex items-center gap-2 rounded-xl border border-base-300/60 bg-base-100/40 px-2.5 py-2">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-xs"
            checked={settings.applyAdverse}
            onChange={(e) => patch({ applyAdverse: e.target.checked })}
          />
          Adverse (perdre moins)
        </label>
        <label className="flex items-center gap-2 rounded-xl border border-base-300/60 bg-base-100/40 px-2.5 py-2">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-xs"
            checked={settings.applyTpExtend}
            onChange={(e) => patch({ applyTpExtend: e.target.checked })}
          />
          TP+ (gagner plus)
        </label>
        <label className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/5 px-2.5 py-2">
          <input
            type="checkbox"
            className="checkbox checkbox-warning checkbox-xs"
            checked={settings.applyPartial !== false}
            onChange={(e) => patch({ applyPartial: e.target.checked })}
          />
          Partial 50% TP
        </label>
        <label className="flex items-center gap-2 rounded-xl border border-base-300/60 bg-base-100/40 px-2.5 py-2 col-span-2">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-xs"
            checked={settings.useSignal}
            onChange={(e) => patch({ useSignal: e.target.checked })}
          />
          Suivre signal live (retournement)
        </label>
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-secondary btn-sm gap-1"
          disabled={busy}
          onClick={() => runManage({ live: false, toast: true })}
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
          Scanner (simu)
        </button>
        {last?.signal ? (
          <span className="badge badge-outline badge-sm gap-1 self-center">
            Signal {last.signal}
            {last.score != null ? ` · ${last.score > 0 ? '+' : ''}${last.score}` : ''}
          </span>
        ) : null}
      </div>

      {proposed.length === 0 ? (
        <p className="mb-3 text-xs text-base-content/45">
          {last?.note || 'Aucun ajustement proposé pour le moment.'}
        </p>
      ) : (
        <div className="mb-3 space-y-2">
          {proposed.map((a) => {
            const meta = KIND_META[a.kind] || KIND_META.hold
            return (
              <div
                key={`${a.ticket}-${a.kind}-${a.nouveau_sl}-${a.nouveau_tp}`}
                className="rounded-xl border border-base-300/60 bg-base-100/40 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`badge badge-sm ${meta.tone}`}>{meta.label}</span>
                    <span className="mono text-[11px] text-base-content/50">#{a.ticket}</span>
                    <span className="badge badge-ghost badge-xs">{a.type}</span>
                  </div>
                  <span
                    className={`mono text-[11px] font-medium ${
                      a.gain_pips >= 0 ? 'text-success' : 'text-error'
                    }`}
                  >
                    {a.gain_pips > 0 ? '+' : ''}
                    {a.gain_pips} p
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-base-content/65">{a.reason}</p>
                <div className="mt-1.5 flex flex-wrap gap-2 mono text-[10px] text-base-content/45">
                  {a.nouveau_sl != null ? (
                    <span className="inline-flex items-center gap-1 text-error/80">
                      <TrendingDown className="size-3" />
                      SL {a.sl_actuel ?? '—'} → {a.nouveau_sl}
                    </span>
                  ) : null}
                  {a.nouveau_tp != null ? (
                    <span className="inline-flex items-center gap-1 text-success/80">
                      <TrendingUp className="size-3" />
                      TP {a.tp_actuel ?? '—'} → {a.nouveau_tp}
                    </span>
                  ) : null}
                  {a.partial_volume != null ? (
                    <span className="inline-flex items-center gap-1 text-warning">
                      Partial {a.partial_volume} / {a.volume} lot
                      {a.tp_progress != null
                        ? ` · ${(a.tp_progress * 100).toFixed(0)}% TP`
                        : ''}
                    </span>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {proposed.length > 0 ? (
        <div className="mb-3">
          <LiveOrderGate
            busy={busy}
            onConfirmLive={(pwd) => runManage({ live: true, toast: true, password: pwd })}
          />
        </div>
      ) : null}

      {history.length > 0 ? (
        <div className="border-t border-base-300/60 pt-3">
          <p className="mb-2 flex items-center gap-1 text-[11px] font-semibold tracking-wide text-base-content/45 uppercase">
            <Sparkles className="size-3" />
            Historique session
          </p>
          <div className="max-h-40 space-y-1.5 overflow-y-auto">
            {history.slice(0, 8).map((h, i) => (
              <div
                key={`${h.at}-${i}`}
                className="rounded-lg border border-base-300/40 bg-base-100/30 px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`badge badge-xs ${h.live ? 'badge-error' : 'badge-warning'}`}>
                    {h.live ? 'LIVE' : 'Simu'}
                  </span>
                  <span className="mono text-[10px] text-base-content/40">
                    {h.at?.slice(11, 19)}
                  </span>
                </div>
                <p className="mono mt-0.5 text-[10px] text-base-content/60 leading-relaxed">
                  {h.note}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </Panel>
  )
}
