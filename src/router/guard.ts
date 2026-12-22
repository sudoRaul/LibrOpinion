import type { RouteLocationRaw, RouteMeta, RouteRecordNameGeneric } from 'vue-router'

/** Lo que el guard necesita saber de la sesión (se lo pasa useAuthStore). */
export interface GuardAuth {
  isAuthenticated: boolean
  needsOnboarding: boolean
  profile: { is_admin?: boolean | null } | null
}

/**
 * Decide qué hacer con una navegación: `true` para dejarla pasar o la ruta a la
 * que redirigir. Es una función pura (sin router ni store) para poder testearla.
 */
export function resolveNavigation(
  // Solo usa el nombre y el meta: vale tanto la ruta del beforeEach como la de router.resolve().
  to: { name?: RouteRecordNameGeneric | null; meta: RouteMeta },
  auth: GuardAuth,
): true | RouteLocationRaw {
  // Sin sesión intentando entrar a una ruta protegida → login.
  if (to.meta.requiresAuth && !auth.isAuthenticated) {
    return { name: 'login' }
  }

  // Con sesión intentando ver una página de invitado (landing, login, signup) → al feed.
  if (to.meta.guestOnly && auth.isAuthenticated) {
    return { name: 'feed' }
  }

  // Panel de admin: solo para admins. (La seguridad real está en la BD; esto es UX.)
  if (to.meta.requiresAdmin && auth.profile?.is_admin !== true) {
    return { name: 'feed' }
  }

  // Con sesión pero sin username → forzar onboarding (salvo que ya esté allí, o
  // que sea una ruta pública como las legales o el permalink de una cita).
  if (auth.isAuthenticated && auth.needsOnboarding && to.name !== 'onboarding' && !to.meta.public) {
    return { name: 'onboarding' }
  }

  // Ya tiene username pero intenta ir al onboarding → al feed.
  if (auth.isAuthenticated && !auth.needsOnboarding && to.name === 'onboarding') {
    return { name: 'feed' }
  }

  return true
}
