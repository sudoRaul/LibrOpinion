import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '../stores/auth'
import { routes } from './routes'
import { resolveNavigation } from './guard'

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  // Al navegar a una ruta nueva, subir arriba del todo. Se respeta la posición
  // previa al usar atrás/adelante del navegador, y las anclas #id si las hay.
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    if (_to.hash) return { el: _to.hash, behavior: 'smooth' }
    return { top: 0 }
  },
  routes,
})

// Guards. El store ya está inicializado (init() se llama antes de montar la app),
// así que aquí la sesión y el profile ya están resueltos.
router.beforeEach((to) => resolveNavigation(to, useAuthStore()))

export default router
