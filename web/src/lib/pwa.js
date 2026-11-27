export function isStandalonePwa() {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  )
}

/** L’enregistrement SW est géré par vite-plugin-pwa (injectRegister). */
export function setupPwa() {
  // no-op — évite l’import "virtual:pwa-register" qui plante si le plugin n’est pas chargé
}
