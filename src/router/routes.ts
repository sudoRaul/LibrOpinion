import type { RouteRecordRaw } from 'vue-router'

// Tabla de rutas. Vive aparte de index.ts (que crea el router con el historial
// del navegador) para poder usarla en los tests con un historial en memoria.
export const routes: RouteRecordRaw[] = [
  {
    // Landing pública. Si ya hay sesión, el guard redirige al dashboard (/app).
    path: '/',
    name: 'landing',
    component: () => import('../views/LandingView.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/app',
    name: 'feed',
    component: () => import('../views/FeedView.vue'),
    meta: { requiresAuth: true },
  },
  {
    path: '/u/:username',
    name: 'profile',
    component: () => import('../views/ProfileView.vue'),
    meta: { requiresAuth: true },
  },
  {
    // Permalink público: accesible sin sesión (RLS solo deja ver citas de
    // cuentas públicas). Los invitados ven una versión de solo lectura.
    path: '/q/:id',
    name: 'quote',
    component: () => import('../views/QuoteView.vue'),
    meta: { public: true },
  },
  {
    path: '/solicitudes',
    name: 'requests',
    component: () => import('../views/SolicitudesView.vue'),
    meta: { requiresAuth: true },
  },
  {
    path: '/admin',
    name: 'admin',
    component: () => import('../views/AdminView.vue'),
    meta: { requiresAuth: true, requiresAdmin: true },
  },
  {
    // Páginas legales: públicas (accesibles con o sin sesión).
    path: '/privacidad',
    name: 'privacy',
    component: () => import('../views/LegalView.vue'),
    props: { doc: 'privacy' },
    meta: { public: true },
  },
  {
    path: '/terminos',
    name: 'terms',
    component: () => import('../views/LegalView.vue'),
    props: { doc: 'terms' },
    meta: { public: true },
  },
  {
    path: '/aviso-legal',
    name: 'legal-notice',
    component: () => import('../views/LegalView.vue'),
    props: { doc: 'notice' },
    meta: { public: true },
  },
  {
    path: '/login',
    name: 'login',
    component: () => import('../views/LoginView.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/signup',
    name: 'signup',
    component: () => import('../views/SignupView.vue'),
    meta: { guestOnly: true },
  },
  {
    path: '/onboarding',
    name: 'onboarding',
    component: () => import('../views/OnboardingView.vue'),
    meta: { requiresAuth: true },
  },
]
