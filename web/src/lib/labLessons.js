/**
 * Résumés pédagogiques pour une suggestion NON prise,
 * une fois qu’on sait si TP/SL aurait touché.
 */

export function buildMissedLesson(item, evaluation) {
  const currency = item?.currency || 'USD'
  const pnl = evaluation?.pnl_est
  const pips = evaluation?.pips
  const absPnl =
    pnl == null || Number.isNaN(Number(pnl))
      ? null
      : Math.abs(Number(pnl)).toFixed(2)
  const pipsTxt =
    pips == null ? '' : ` (${Number(pips) > 0 ? '+' : ''}${Number(pips)} pips)`

  if (!evaluation || evaluation.status === 'pending') {
    return {
      kind: 'pending',
      title: 'Pas encore de verdict',
      body: 'Laisse un peu de temps au marché, puis juge à nouveau.',
      tone: 'neutral',
      advice: null,
    }
  }

  if (evaluation.status === 'open') {
    return {
      kind: 'open',
      title: 'Toujours en cours (paper)',
      body:
        pnl != null
          ? `Si tu l’avais prise, elle flotterait autour de ${pnl >= 0 ? '+' : ''}${Number(pnl).toFixed(2)} ${currency}${pipsTxt}.`
          : 'Ni TP ni SL touchés pour l’instant.',
      tone: 'neutral',
      advice: 'Attends la clôture paper avant de tirer une leçon définitive.',
    }
  }

  // Suggestion ignorée + aurait GAGNÉ → occasion ratée
  if (evaluation.status === 'win') {
    return {
      kind: 'missed_win',
      title: 'Occasion ratée',
      body: `Tu n’as pas pris ce ${item.action}. Le TP aurait été touché — tu aurais gagné environ +${absPnl} ${currency}${pipsTxt}.`,
      tone: 'missed',
      advice:
        'Note pourquoi tu as passé : timing, spread, fatigue, doute score ? Ça sert à calibrer le modèle.',
    }
  }

  // Suggestion ignorée + aurait PERDU → bonne décision / chance
  if (evaluation.status === 'loss') {
    return {
      kind: 'dodged_loss',
      title: 'Bonne décision — tu as évité une perte',
      body: `Tu n’as pas pris ce ${item.action}. Le SL aurait sauté — tu aurais perdu environ −${absPnl} ${currency}${pipsTxt}.`,
      tone: 'lucky',
      advice:
        'Garde ce pattern : quand le feeling dit « non », le Labo confirme parfois que c’était juste.',
    }
  }

  return {
    kind: 'unknown',
    title: 'Résultat indéterminé',
    body: evaluation.note || 'Pas de conclusion claire.',
    tone: 'neutral',
    advice: null,
  }
}

export function computeLabStats(items = []) {
  const missed = items.filter((x) => x.status !== 'taken')
  const judged = missed.filter(
    (x) => x.evaluation?.status === 'win' || x.evaluation?.status === 'loss',
  )
  const wins = judged.filter((x) => x.evaluation.status === 'win').length
  const losses = judged.filter((x) => x.evaluation.status === 'loss').length
  const open = missed.filter((x) => x.evaluation?.status === 'open').length
  const unjudged = missed.filter(
    (x) =>
      !x.evaluation ||
      x.evaluation.status === 'pending' ||
      (x.status === 'missed' && !['win', 'loss'].includes(x.evaluation?.status)),
  ).length

  const winrate =
    judged.length === 0 ? null : Math.round((wins / judged.length) * 100)

  // « Chance » = pertes évitées ; « Ratées » = gains manqués
  const dodged = losses // ignored and would have lost
  const missedWins = wins

  let pnlSum = 0
  for (const x of judged) {
    const v = Number(x.evaluation?.pnl_est)
    if (!Number.isNaN(v)) pnlSum += v
  }

  return {
    total: missed.length,
    judged: judged.length,
    wins,
    losses,
    open,
    unjudged,
    winrate,
    dodged,
    missedWins,
    pnlSum: Math.round(pnlSum * 100) / 100,
  }
}
