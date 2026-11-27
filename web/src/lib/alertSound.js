/** Beep court via Web Audio (pas de fichier à héberger). */
let ctx

function getCtx() {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  if (!ctx) ctx = new AC()
  return ctx
}

export async function playAlertBeep({ frequency = 880, duration = 0.16, type = 'sine' } = {}) {
  try {
    const audio = getCtx()
    if (!audio) return
    if (audio.state === 'suspended') await audio.resume()
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = type
    osc.frequency.value = frequency
    gain.gain.value = 0.0001
    osc.connect(gain)
    gain.connect(audio.destination)
    const now = audio.currentTime
    gain.gain.exponentialRampToValueAtTime(0.18, now + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    osc.start(now)
    osc.stop(now + duration + 0.02)
  } catch {
    /* autoplay / permission */
  }
}

/** Son discret pour une nouvelle suggestion live. */
export async function playSuggestChime() {
  try {
    const audio = getCtx()
    if (!audio) return
    if (audio.state === 'suspended') await audio.resume()
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.type = 'sine'
    osc.frequency.value = 660
    gain.gain.value = 0.0001
    osc.connect(gain)
    gain.connect(audio.destination)
    const now = audio.currentTime
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.015)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11)
    osc.start(now)
    osc.stop(now + 0.13)
  } catch {
    /* autoplay / permission */
  }
}

/** Double bip montant — setup BUY/SELL confiant. */
export async function playConfidentChime() {
  try {
    const audio = getCtx()
    if (!audio) return
    if (audio.state === 'suspended') await audio.resume()
    const tones = [720, 960]
    for (let i = 0; i < tones.length; i += 1) {
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      osc.type = 'triangle'
      osc.frequency.value = tones[i]
      gain.gain.value = 0.0001
      osc.connect(gain)
      gain.connect(audio.destination)
      const now = audio.currentTime + i * 0.14
      gain.gain.exponentialRampToValueAtTime(0.12, now + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
      osc.start(now)
      osc.stop(now + 0.14)
    }
  } catch {
    /* autoplay / permission */
  }
}

export async function playProximityChord(kind = 'tp') {
  if (kind === 'sl') {
    await playAlertBeep({ frequency: 420, duration: 0.12 })
    await new Promise((r) => setTimeout(r, 80))
    await playAlertBeep({ frequency: 320, duration: 0.18 })
  } else {
    await playAlertBeep({ frequency: 740, duration: 0.1 })
    await new Promise((r) => setTimeout(r, 70))
    await playAlertBeep({ frequency: 990, duration: 0.14 })
  }
}

export async function ensureNotifyPermission() {
  if (typeof window === 'undefined' || !('Notification' in window)) return false
  if (Notification.permission === 'granted') return true
  if (Notification.permission === 'denied') return false
  try {
    const res = await Notification.requestPermission()
    return res === 'granted'
  } catch {
    return false
  }
}

export function pushNotify(title, body) {
  try {
    if (typeof window === 'undefined' || !('Notification' in window)) return
    if (Notification.permission !== 'granted') return
    new Notification(title, { body, silent: false })
  } catch {
    /* ignore */
  }
}
