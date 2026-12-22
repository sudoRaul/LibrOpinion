import { describe, it, expect } from 'vitest'
import { createMemoryHistory, createRouter, type RouteLocationRaw } from 'vue-router'
import { routes } from './routes'
import { resolveNavigation, type GuardAuth } from './guard'

// Tabla de rutas REAL con historial en memoria: resolve() da el nombre y el meta
// de cada ruta sin navegar, así que no se carga ninguna vista.
const router = createRouter({ history: createMemoryHistory(), routes })

const guest: GuardAuth = { isAuthenticated: false, needsOnboarding: false, profile: null }
const pendingOnboarding: GuardAuth = { isAuthenticated: true, needsOnboarding: true, profile: null }
const reader: GuardAuth = { isAuthenticated: true, needsOnboarding: false, profile: { is_admin: false } }
const admin: GuardAuth = { isAuthenticated: true, needsOnboarding: false, profile: { is_admin: true } }

/** Sigue las redirecciones del guard, como haría el router, hasta donde se queda. */
function destination(path: string, auth: GuardAuth): string {
  let target: RouteLocationRaw = path
  for (let hops = 0; hops < 5; hops++) {
    const to = router.resolve(target)
    const result = resolveNavigation(to, auth)
    if (result === true) return String(to.name)
    target = result
  }
  throw new Error(`Bucle de redirecciones desde ${path}`)
}

describe('guard del router', () => {
  describe('sin sesión', () => {
    it.each(['/app', '/u/ana', '/solicitudes', '/admin', '/onboarding'])(
      'manda %s al login',
      (path) => expect(destination(path, guest)).toBe('login'),
    )

    it.each([
      ['/', 'landing'],
      ['/login', 'login'],
      ['/signup', 'signup'],
      ['/q/123', 'quote'],
      ['/privacidad', 'privacy'],
      ['/terminos', 'terms'],
      ['/aviso-legal', 'legal-notice'],
    ])('deja entrar a la página pública %s', (path, name) => {
      expect(destination(path, guest)).toBe(name)
    })
  })

  describe('con sesión y username', () => {
    it.each(['/', '/login', '/signup'])('saca de %s (solo invitados) al feed', (path) => {
      expect(destination(path, reader)).toBe('feed')
    })

    it('no deja volver al onboarding', () => {
      expect(destination('/onboarding', reader)).toBe('feed')
    })

    it.each([
      ['/app', 'feed'],
      ['/u/ana', 'profile'],
      ['/solicitudes', 'requests'],
      ['/q/123', 'quote'],
    ])('deja entrar a %s', (path, name) => {
      expect(destination(path, reader)).toBe(name)
    })
  })

  describe('con sesión pero sin username', () => {
    it.each(['/app', '/u/ana', '/solicitudes', '/'])('lleva %s al onboarding', (path) => {
      expect(destination(path, pendingOnboarding)).toBe('onboarding')
    })

    it.each([
      ['/onboarding', 'onboarding'],
      ['/privacidad', 'privacy'],
      ['/q/123', 'quote'],
    ])('no fuerza el onboarding en %s (ruta pública o el propio onboarding)', (path, name) => {
      expect(destination(path, pendingOnboarding)).toBe(name)
    })
  })

  describe('panel de admin', () => {
    it('manda al feed a quien no es admin', () => {
      expect(destination('/admin', reader)).toBe('feed')
    })

    it('deja entrar al admin', () => {
      expect(destination('/admin', admin)).toBe('admin')
    })
  })
})
