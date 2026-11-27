import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  Beaker,
  CheckCircle2,
  Inbox,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import MiniStat from '../components/ui/MiniStat'
import Panel from '../components/ui/Panel'
import { postJson } from '../lib/api'
import { buildMissedLesson, computeLabStats } from '../lib/labLessons'
import {
  clearSuggestions,
  listSuggestions,
  saveEvaluation,
} from '../lib/suggestionsStore'
import { useToast } from '../context/ToastContext'

const FILTERS = [
  { id: 'ALL', label: 'Tous' },
  { id: 'unjudged', label: 'À juger' },
  { id: 'lucky', label: 'Évités' },
  { id: 'missed', label: 'Ratés' },
]

export default function BilanPage() {
  const { showToast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const [items, setItems] = useState(() => listSuggestions())
  const [busyId, setBusyId] = useState(null)
  const paramFilter = searchParams.get('filter')
  const initialFilter = FILTERS.some((f) => f.id === paramFilter) ? paramFilter : 'ALL'
  const [filter, setFilter] = useState(initialFilter)
  const [autoBusy, setAutoBusy] = useState(false)
  const [feedback, setFeedback] = useState(null)
  const [calibBusy, setCalibBusy] = useState(false)

  const reload = useCallback(() => setItems(listSuggestions()), [])

  useEffect(() => {
    reload()
  }, [reload])

  const refreshFeedback = useCallback(async (lab) => {
    try {
      const data = await postJson('/api/model/feedback', {
        judged: lab.judged,
        missedWins: lab.missedWins,
        dodged: lab.dodged,
        unjudged: lab.unjudged,
      })
      setFeedback(data)
    } catch {
      setFeedback(null)
    }
  }, [])

  useEffect(() => {
    const lab = computeLabStats(items)
    refreshFeedback(lab)
  }, [items, refreshFeedback])

  // sync URL → filtre (ex. appui long top bar → ?filter=unjudged)
  useEffect(() => {
    const f = searchParams.get('filter')
    if (FILTERS.some((x) => x.id === f)) setFilter(f)
  }, [searchParams])

  const setFilterAndUrl = (id) => {
    setFilter(id)
    if (id === 'ALL') {
      setSearchParams({}, { replace: true })
    } else {
      setSearchParams({ filter: id }, { replace: true })
    }
  }

  const stats = useMemo(() => computeLabStats(items), [items])

  const evaluateOne = async (item, { silent = false } = {}) => {
    setBusyId(item.id)
    const prevStatus = item.evaluation?.status
    try {
      const data = await postJson('/api/suggest/evaluate', {
        side: item.action,
        entry: Number(item.price),
        sl: Number(item.sl),
        tp: Number(item.tp),
        opened_at: item.createdAt,
        volume: Number(item.volume || 0.01),
        symbol: item.symbole,
      })
      const next = saveEvaluation(item.id, data)
      setItems(next)
      const updated = next.find((x) => x.id === item.id)
      const lesson = updated?.lesson || buildMissedLesson(item, data)
      const resolved =
        (lesson.kind === 'missed_win' || lesson.kind === 'dodged_loss') &&
        prevStatus !== 'win' &&
        prevStatus !== 'loss'
      // Toast manuel toujours ; en silencieux seulement si nouveau verdict Raté/Évité
      if (!silent || resolved) {
        const prefix =
          lesson.kind === 'missed_win'
            ? 'Bilan · Raté — '
            : lesson.kind === 'dodged_loss'
              ? 'Bilan · Évité — '
              : ''
        showToast(`${prefix}${lesson.title}`, {
          tone:
            lesson.kind === 'dodged_loss'
              ? 'success'
              : lesson.kind === 'missed_win'
                ? 'error'
                : 'info',
          duration: resolved ? 5200 : 4200,
          haptic: resolved,
        })
      }
      return { lesson, resolved }
    } catch (e) {
      if (!silent) showToast(e.message || 'Évaluation impossible', { tone: 'error' })
      return null
    } finally {
      setBusyId(null)
    }
  }

  const evaluateAll = async () => {
    setAutoBusy(true)
    const pending = items.filter((x) => x.status !== 'taken')
    let newly = 0
    for (const item of pending) {
      // eslint-disable-next-line no-await-in-loop
      const out = await evaluateOne(item, { silent: true })
      if (out?.resolved) newly += 1
    }
    setAutoBusy(false)
    if (newly === 0) {
      showToast('Bilan à jour — aucun nouveau verdict Raté/Évité', { tone: 'info' })
    }
    reload()
  }

  // Auto-juger les non jugés à l’ouverture
  useEffect(() => {
    const pending = listSuggestions().filter(
      (x) =>
        x.status !== 'taken' &&
        (!x.evaluation || x.evaluation.status === 'pending' || x.evaluation.status === 'open'),
    )
    if (!pending.length) return undefined
    let cancelled = false
    ;(async () => {
      setAutoBusy(true)
      for (const item of pending.slice(0, 8)) {
        if (cancelled) break
        // eslint-disable-next-line no-await-in-loop
        await evaluateOne(item, { silent: true })
      }
      if (!cancelled) {
        setAutoBusy(false)
        reload()
      }
    })()
    return () => {
      cancelled = true
    }
    // une fois au mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const filtered = useMemo(() => {
    return items.filter((item) => {
      if (item.status === 'taken') return filter === 'ALL'
      const lesson = item.lesson || buildMissedLesson(item, item.evaluation)
      if (filter === 'ALL') return true
      if (filter === 'unjudged') {
        return !item.evaluation || !['win', 'loss'].includes(item.evaluation.status)
      }
      if (filter === 'lucky') return lesson.kind === 'dodged_loss'
      if (filter === 'missed') return lesson.kind === 'missed_win'
      return true
    })
  }, [items, filter])

  const headline =
    stats.judged === 0
      ? 'En attente de verdicts paper'
      : stats.dodged > stats.missedWins
        ? 'Tu évites souvent les mauvaises'
        : stats.missedWins > stats.dodged
          ? 'Plusieurs occasions ratées'
          : 'Bilan paper équilibré'

  return (
    <section className="animate-rise space-y-3 pb-6">
      <div className="-mx-4 border-y border-base-300/70 bg-base-200/90 px-4 py-4">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs tracking-wide text-base-content/45 uppercase">Bilan</p>
            <p className="mt-1 text-2xl font-bold tracking-tight">Juger · Évités · Ratés</p>
            <p className="mt-1 text-sm text-base-content/55">{headline}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] text-base-content/40">Winrate paper</p>
            <p className="mono text-2xl font-semibold leading-none text-primary">
              {stats.winrate != null ? `${stats.winrate}%` : '—'}
            </p>
            <p className="mt-1 text-[10px] text-base-content/40">
              {stats.judged} jugé{stats.judged > 1 ? 's' : ''}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <MiniStat label="À juger" value={stats.unjudged} accent />
          <MiniStat label="Évités" value={stats.dodged} />
          <MiniStat label="Ratés" value={stats.missedWins} />
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-primary btn-sm gap-1"
            onClick={evaluateAll}
            disabled={autoBusy || !items.length}
          >
            {autoBusy ? <LoaderCircle className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
            Réévaluer
          </button>
          <button
            type="button"
            className="btn btn-outline btn-sm gap-1"
            disabled={calibBusy}
            onClick={async () => {
              setCalibBusy(true)
              try {
                const data = await postJson('/api/model/calibrate', {})
                showToast(
                  data.calibrated
                    ? `Poids calibrés (${data.method}) · ${data.samples} trades`
                    : data.reason || 'Calibration partielle',
                  { tone: data.calibrated ? 'success' : 'info', duration: 4800 },
                )
                await refreshFeedback(stats)
              } catch (e) {
                showToast(e.message || 'Calibration impossible', { tone: 'error' })
              } finally {
                setCalibBusy(false)
              }
            }}
          >
            {calibBusy ? <LoaderCircle className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
            Calibrer le modèle
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm gap-1"
            onClick={() => {
              clearSuggestions()
              reload()
            }}
          >
            <Trash2 className="size-4" />
            Vider
          </button>
          <Link to="/trade" className="btn btn-ghost btn-sm gap-1">
            Trade
            <ArrowRight className="size-4" />
          </Link>
        </div>
      </div>

      {feedback ? (
        <div
          className={`rounded-2xl border px-4 py-3 ${
            feedback.severity === 'error'
              ? 'border-error/40 bg-error/10'
              : feedback.severity === 'warning'
                ? 'border-warning/40 bg-warning/10'
                : feedback.severity === 'success'
                  ? 'border-success/40 bg-success/10'
                  : 'border-base-300/70 bg-base-200/60'
          }`}
        >
          <p className="text-xs font-semibold tracking-wide text-base-content/45 uppercase">
            Feedback modèle
          </p>
          <p className="mt-1 text-sm text-base-content/80">{feedback.summary}</p>
          {Array.isArray(feedback.tips) && feedback.tips.length > 1 ? (
            <ul className="mt-2 space-y-1">
              {feedback.tips.slice(1, 4).map((t) => (
                <li key={t.text} className="text-[11px] text-base-content/55">
                  · {t.text}
                </li>
              ))}
            </ul>
          ) : null}
          {feedback.journal ? (
            <p className="mono mt-2 text-[10px] text-base-content/40">
              Journal · wr {feedback.journal.winrate_pct ?? '—'}% ·{' '}
              {feedback.journal.wins}/{feedback.journal.decided} tranchés · pending{' '}
              {feedback.journal.pending}
            </p>
          ) : null}
        </div>
      ) : null}

      {stats.judged > 0 ? (
        <div className="rounded-2xl border border-base-300/70 bg-base-200/60 px-4 py-3">
          <p className="text-xs font-semibold tracking-wide text-base-content/45 uppercase">
            Résumé coach
          </p>
          <p className="mt-1 text-sm text-base-content/75">
            {stats.dodged > 0 ? (
              <>
                <span className="text-success font-medium">{stats.dodged} fois</span> tu as eu de la
                chance / bien refusé : ça aurait perdu.
              </>
            ) : (
              'Pas encore de perte évitée enregistrée.'
            )}{' '}
            {stats.missedWins > 0 ? (
              <>
                <span className="text-error font-medium">{stats.missedWins} fois</span> occasion
                ratée : le TP serait passé.
              </>
            ) : (
              'Aucune occasion gagnante manquée pour l’instant.'
            )}
          </p>
          {stats.pnlSum !== 0 ? (
            <p className="mono mt-2 text-xs text-base-content/50">
              Somme paper des setups ignorés (si pris) : {stats.pnlSum > 0 ? '+' : ''}
              {stats.pnlSum}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`btn btn-xs ${filter === f.id ? 'btn-primary' : 'btn-ghost border border-base-300'}`}
            onClick={() => setFilterAndUrl(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-base-300 px-4 py-10 text-center">
          <Inbox className="mx-auto mb-2 size-8 text-base-content/30" />
          <p className="text-sm text-base-content/55">
            {items.length === 0
              ? 'Rien ici — sur Labo ou Trade, refuse une suggestion (« Plus tard ») pour l’entraîner.'
              : 'Aucun élément pour ce filtre'}
          </p>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Link to="/labo" className="btn btn-primary btn-sm gap-1">
              <Sparkles className="size-4" />
              Suggestion live
            </Link>
            <Link to="/trade" className="btn btn-ghost btn-sm gap-1">
              Trade
              <ArrowRight className="size-4" />
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <LabCard
              key={item.id}
              item={item}
              busy={busyId === item.id}
              onJudge={() => evaluateOne(item)}
            />
          ))}
        </div>
      )}

      <Panel title="Comment lire le Bilan" icon={<Beaker className="size-4 text-primary" />}>
        <ul className="space-y-2 text-sm text-base-content/65">
          <li className="flex gap-2">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
            <span>
              <strong className="text-base-content/80">Évité</strong> — tu n’as pas pris, et le SL
              aurait sauté : bonne décision / chance.
            </span>
          </li>
          <li className="flex gap-2">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-error" />
            <span>
              <strong className="text-base-content/80">Raté</strong> — tu n’as pas pris, et le TP
              serait passé : occasion manquée à analyser.
            </span>
          </li>
          <li className="text-[11px] text-base-content/45">
            Jugement sur les <strong className="text-base-content/60">bougies M5 réelles</strong>{' '}
            MT5 — pas inventé. Pas de timer 3 min : on attend que SL ou TP soit touché.
          </li>
        </ul>
      </Panel>
    </section>
  )
}

function LabCard({ item, busy, onJudge }) {
  const lesson = item.lesson || buildMissedLesson(item, item.evaluation)
  const ev = item.evaluation

  const shell =
    lesson.kind === 'dodged_loss'
      ? 'border-success/45 bg-success/10'
      : lesson.kind === 'missed_win'
        ? 'border-error/45 bg-error/10'
        : 'border-base-300/80 bg-base-200/80'

  const LessonIcon =
    lesson.kind === 'dodged_loss'
      ? ShieldCheck
      : lesson.kind === 'missed_win'
        ? TriangleAlert
        : lesson.kind === 'open'
          ? Beaker
          : CheckCircle2

  return (
    <article className={`rounded-2xl border p-4 ${shell}`}>
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`badge badge-sm ${item.action === 'BUY' ? 'badge-success' : 'badge-error'}`}
            >
              {item.action}
            </span>
            <span className="text-sm font-semibold">{item.symbole || 'EURUSDm'}</span>
            {lesson.kind === 'dodged_loss' ? (
              <span className="badge badge-success badge-outline badge-sm">Évité</span>
            ) : null}
            {lesson.kind === 'missed_win' ? (
              <span className="badge badge-error badge-outline badge-sm">Raté</span>
            ) : null}
          </div>
          <p className="mono mt-1 text-[10px] text-base-content/40">
            {item.createdAt?.replace('T', ' ')?.slice(0, 19)}
            {item.score != null ? ` · score ${item.score > 0 ? `+${item.score}` : item.score}` : ''}
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-xs gap-1"
          disabled={busy}
          onClick={onJudge}
        >
          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          Juger
        </button>
      </div>

      <div className="mb-3 grid grid-cols-3 gap-2">
        <Meta label="Entrée" value={fmt5(item.price)} />
        <Meta label="SL" value={fmt5(item.sl)} tone="text-error" />
        <Meta label="TP" value={fmt5(item.tp)} tone="text-success" />
      </div>

      <p className="mono text-[11px] text-base-content/55">
        {item.ordre_type} · {item.volume} lot
        {item.risk_amount != null
          ? ` · risque ≈ ${item.risk_amount} ${item.currency || ''}`
          : ''}
      </p>

      <div className="mt-3 rounded-2xl border border-base-300/50 bg-base-100/50 px-3 py-3">
        <div className="mb-1 flex items-center gap-2">
          <LessonIcon
            className={`size-4 ${
              lesson.kind === 'dodged_loss'
                ? 'text-success'
                : lesson.kind === 'missed_win'
                  ? 'text-error'
                  : 'text-base-content/45'
            }`}
          />
          <p className="text-sm font-semibold">{lesson.title}</p>
        </div>
        <p className="text-sm leading-relaxed text-base-content/70">{lesson.body}</p>
        {lesson.advice ? (
          <p className="mt-2 text-[11px] text-base-content/45">{lesson.advice}</p>
        ) : null}
        {ev?.pnl_est != null && (ev.status === 'win' || ev.status === 'loss') ? (
          <p
            className={`mono mt-2 text-base font-semibold ${
              lesson.kind === 'dodged_loss' ? 'text-success' : 'text-error'
            }`}
          >
            {lesson.kind === 'dodged_loss' ? 'Perte évitée ' : 'Gain manqué '}
            {Math.abs(Number(ev.pnl_est)).toFixed(2)} {item.currency || 'USD'}
          </p>
        ) : null}
      </div>
    </article>
  )
}

function Meta({ label, value, tone = '' }) {
  return (
    <div className="rounded-xl border border-base-300/60 bg-base-100/35 px-2 py-1.5">
      <p className="text-[9px] tracking-wide text-base-content/40 uppercase">{label}</p>
      <p className={`mono mt-0.5 text-[11px] font-medium ${tone}`}>{value}</p>
    </div>
  )
}

function fmt5(n) {
  if (n == null || Number.isNaN(Number(n))) return '—'
  return Number(n).toFixed(5)
}
