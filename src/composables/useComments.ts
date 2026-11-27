import { reactive } from 'vue'
import type { QueryData } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/auth'

const COMMENT_COLUMNS =
  'id, content, created_at, user_id, author:profiles(id, username, display_name, avatar_url)'

const commentProbe = supabase.from('comments').select(COMMENT_COLUMNS)
export type Comment = QueryData<typeof commentProbe>[number]

// Comentarios por página. Se cargan los MÁS RECIENTES primero y se muestran en
// orden cronológico; "Ver comentarios anteriores" trae la página previa.
const PAGE_SIZE = 10

const counts = reactive(new Map<string, number>())
// Cada lista se guarda en orden cronológico ascendente (antiguo → nuevo).
const lists = reactive(new Map<string, Comment[]>())
const loaded = reactive(new Set<string>())
const hasOlder = reactive(new Map<string, boolean>())
const loadingOlder = reactive(new Set<string>())

type Hydratable = { id: string; comments?: { count: number }[] | null }

/** Siembra los contadores desde el agregado embebido del feed/perfil. */
function hydrateCounts(items: Hydratable[]) {
  for (const q of items) counts.set(q.id, q.comments?.[0]?.count ?? 0)
}

/**
 * Carga la primera página (los comentarios más recientes) al abrir el panel.
 * Pide también el total exacto en la misma consulta: así el contador es fiable
 * aunque la lista solo tenga una página.
 */
async function load(quoteId: string) {
  const { data, count, error } = await supabase
    .from('comments')
    .select(COMMENT_COLUMNS, { count: 'exact' })
    .eq('quote_id', quoteId)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)
  if (error) return

  const page = (data ?? []).reverse()
  const total = count ?? page.length
  lists.set(quoteId, page)
  counts.set(quoteId, total)
  hasOlder.set(quoteId, total > page.length)
  loaded.add(quoteId)
}

/**
 * Trae la página anterior (comentarios más antiguos que el primero visible).
 * Cursor por fecha: los comentarios nuevos se añaden al final y no lo alteran.
 */
async function loadOlder(quoteId: string) {
  const current = lists.get(quoteId) ?? []
  if (!current.length || loadingOlder.has(quoteId) || !hasOlder.get(quoteId)) return

  loadingOlder.add(quoteId)
  const { data, error } = await supabase
    .from('comments')
    .select(COMMENT_COLUMNS)
    .eq('quote_id', quoteId)
    .lt('created_at', current[0].created_at)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)

  if (!error && data) {
    // Releo la lista: mientras esperaba pudo cambiar (realtime, borrado propio).
    const latest = lists.get(quoteId) ?? []
    const existing = new Set(latest.map((c) => c.id))
    const older = data.reverse().filter((c) => !existing.has(c.id))
    lists.set(quoteId, [...older, ...latest])
    hasOlder.set(quoteId, data.length === PAGE_SIZE)
  }
  loadingOlder.delete(quoteId)
}

async function add(quoteId: string, content: string): Promise<{ error: string | null }> {
  const auth = useAuthStore()
  if (!auth.user) return { error: 'No hay ninguna sesión activa.' }

  const { data, error } = await supabase
    .from('comments')
    .insert({ quote_id: quoteId, user_id: auth.user.id, content: content.trim() })
    .select(COMMENT_COLUMNS)
    .single()
  if (error || !data) return { error: error?.message ?? 'No se pudo publicar el comentario.' }

  lists.set(quoteId, [...(lists.get(quoteId) ?? []), data])
  counts.set(quoteId, (counts.get(quoteId) ?? 0) + 1)
  return { error: null }
}

async function remove(quoteId: string, commentId: string) {
  const { error } = await supabase.from('comments').delete().eq('id', commentId)
  if (error) return
  lists.set(
    quoteId,
    (lists.get(quoteId) ?? []).filter((c) => c.id !== commentId),
  )
  counts.set(quoteId, Math.max(0, (counts.get(quoteId) ?? 1) - 1))
}

/**
 * Realtime: un comentario de OTRO usuario. Sube el contador y, si el panel ya
 * está cargado, trae solo ESE comentario (con su autor) y lo añade al final.
 * No recargamos la lista entera: perderíamos las páginas anteriores ya abiertas.
 */
async function applyRemoteInsert(quoteId: string, commentId: string) {
  counts.set(quoteId, (counts.get(quoteId) ?? 0) + 1)
  if (!loaded.has(quoteId)) return

  // maybeSingle: si la RLS lo oculta (p. ej. bloqueo), no hay nada que pintar.
  const { data } = await supabase
    .from('comments')
    .select(COMMENT_COLUMNS)
    .eq('id', commentId)
    .maybeSingle()
  if (!data) return

  const current = lists.get(quoteId) ?? []
  if (current.some((c) => c.id === data.id)) return
  lists.set(quoteId, [...current, data])
}

/** Realtime: OTRO usuario borró su comentario. Bajo el contador y lo quito de
 *  la lista si lo tenía cargado (si estaba en una página sin abrir, no hace falta). */
function applyRemoteDelete(quoteId: string, commentId: string) {
  counts.set(quoteId, Math.max(0, (counts.get(quoteId) ?? 1) - 1))
  const current = lists.get(quoteId)
  if (current) lists.set(quoteId, current.filter((c) => c.id !== commentId))
}

export function useComments() {
  return {
    hydrateCounts,
    load,
    loadOlder,
    add,
    remove,
    applyRemoteInsert,
    applyRemoteDelete,
    getCount: (quoteId: string) => counts.get(quoteId) ?? 0,
    getList: (quoteId: string) => lists.get(quoteId) ?? [],
    isLoaded: (quoteId: string) => loaded.has(quoteId),
    hasOlder: (quoteId: string) => hasOlder.get(quoteId) ?? false,
    isLoadingOlder: (quoteId: string) => loadingOlder.has(quoteId),
    /** Comentarios que existen pero aún no se han cargado (para el botón). */
    olderRemaining: (quoteId: string) =>
      Math.max(0, (counts.get(quoteId) ?? 0) - (lists.get(quoteId)?.length ?? 0)),
  }
}
