import { ref } from 'vue'
import type { QueryData } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../stores/auth'
import { useLikes } from './useLikes'
import { useComments } from './useComments'

// Columnas del feed: la cita + libro + autor + recuentos de likes/comentarios.
// Se declara como literal para que el cliente tipado infiera la forma anidada.
// `author:profiles!quotes_user_id_fkey` desambigua el embed: al tener likes y
// comments FKs a quotes y a profiles, PostgREST ve varias relaciones posibles.
export const QUOTE_COLUMNS =
  'id, content, page, note, created_at, user_id, is_private, book:books(id, title, author, cover_url), author:profiles!quotes_user_id_fkey(id, username, display_name, avatar_url), likes(count), comments(count)'

const feedQueryProbe = supabase.from('quotes').select(QUOTE_COLUMNS)
export type FeedQuote = QueryData<typeof feedQueryProbe>[number]

const PAGE_SIZE = 20

// Estado singleton a nivel de módulo: la vista del feed y el compositor lo comparten.
const quotes = ref<FeedQuote[]>([])
const loading = ref(false)
const error = ref<string | null>(null)
const loaded = ref(false)
// Paginación por cursor de fecha (robusta ante prepends del realtime).
const hasMore = ref(true)
const loadingMore = ref(false)
// Autores cuyo contenido entra en mi feed (yo + a quién sigo). Lo usa Realtime.
const followedAuthors = ref<Set<string>>(new Set())

// "Descubre la comunidad": citas recientes de gente a la que NO sigo (ni yo mismo).
// Sirve de fallback cuando el feed está vacío y de continuación cuando ya lo has agotado.
const communityQuotes = ref<FeedQuote[]>([])
const communityLoading = ref(false)
const communityLoaded = ref(false)
const communityHasMore = ref(false)
const communityLoadingMore = ref(false)

async function loadFeed() {
  const auth = useAuthStore()
  if (!auth.user) return

  loading.value = true
  error.value = null

  // A quién sigo (el "feed" es un filtro de consulta, no una regla de RLS).
  const { data: follows, error: followErr } = await supabase
    .from('follows')
    .select('following_id')
    .eq('follower_id', auth.user.id)

  if (followErr) {
    error.value = 'No se pudo cargar tu feed.'
    loading.value = false
    return
  }

  const authorIds = [auth.user.id, ...follows.map((f) => f.following_id)]
  followedAuthors.value = new Set(authorIds)

  const { data, error: quotesErr } = await supabase
    .from('quotes')
    .select(QUOTE_COLUMNS)
    .in('user_id', authorIds)
    // Mis citas privadas son un guardado personal: viven en mi perfil, no en el feed.
    .eq('is_private', false)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)

  if (quotesErr) {
    error.value = 'No se pudo cargar tu feed.'
  } else {
    quotes.value = data ?? []
    hasMore.value = (data?.length ?? 0) === PAGE_SIZE
    loaded.value = true
    useComments().hydrateCounts(quotes.value)
    await useLikes().hydrate(quotes.value)
  }
  loading.value = false
}

/** Carga la siguiente página del feed (citas anteriores a la última visible). */
async function loadMore() {
  const auth = useAuthStore()
  if (!auth.user || loadingMore.value || !hasMore.value || !quotes.value.length) return

  loadingMore.value = true
  const authorIds = [...followedAuthors.value]
  const last = quotes.value[quotes.value.length - 1]

  const { data, error: moreErr } = await supabase
    .from('quotes')
    .select(QUOTE_COLUMNS)
    .in('user_id', authorIds)
    // Mis citas privadas son un guardado personal: viven en mi perfil, no en el feed.
    .eq('is_private', false)
    .lt('created_at', last.created_at)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)

  if (!moreErr && data) {
    const existing = new Set(quotes.value.map((q) => q.id))
    const fresh = data.filter((q) => !existing.has(q.id))
    quotes.value = [...quotes.value, ...fresh]
    hasMore.value = data.length === PAGE_SIZE
    useComments().hydrateCounts(fresh)
    await useLikes().hydrate(fresh)
  }
  loadingMore.value = false
}

/** Filtro PostgREST `(id1,id2,…)` con los autores a excluir de "Descubrir". */
function communityExcludeList(myId: string): string {
  // Excluir siempre a uno mismo, más a todos los autores que ya entran en mi feed.
  const exclude = new Set<string>([myId, ...followedAuthors.value])
  return `(${[...exclude].join(',')})`
}

/**
 * Carga citas recientes de la comunidad para "Descubrir": excluye mis propias
 * citas y las de quien ya sigo (para que sea descubrimiento real, no duplicar el
 * feed). Se apoya en `followedAuthors`, que rellena `loadFeed`; por eso conviene
 * llamarla después de `loadFeed`.
 */
async function loadCommunity() {
  const auth = useAuthStore()
  if (!auth.user) return

  communityLoading.value = true

  const { data } = await supabase
    .from('quotes')
    .select(QUOTE_COLUMNS)
    .not('user_id', 'in', communityExcludeList(auth.user.id))
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)

  communityQuotes.value = data ?? []
  communityHasMore.value = (data?.length ?? 0) === PAGE_SIZE
  communityLoaded.value = true
  useComments().hydrateCounts(communityQuotes.value)
  await useLikes().hydrate(communityQuotes.value)
  communityLoading.value = false
}

/**
 * Siguiente página de "Descubrir" (citas anteriores a la última visible).
 * La exclusión se recalcula en cada página: si entretanto he seguido a alguien,
 * sus citas ya no deben aparecer como comunidad.
 */
async function loadMoreCommunity() {
  const auth = useAuthStore()
  if (
    !auth.user ||
    communityLoadingMore.value ||
    !communityHasMore.value ||
    !communityQuotes.value.length
  ) {
    return
  }

  communityLoadingMore.value = true
  const last = communityQuotes.value[communityQuotes.value.length - 1]

  const { data, error: moreErr } = await supabase
    .from('quotes')
    .select(QUOTE_COLUMNS)
    .not('user_id', 'in', communityExcludeList(auth.user.id))
    .lt('created_at', last.created_at)
    .order('created_at', { ascending: false })
    .limit(PAGE_SIZE)

  if (!moreErr && data) {
    const existing = new Set(communityQuotes.value.map((q) => q.id))
    const fresh = data.filter((q) => !existing.has(q.id))
    communityQuotes.value = [...communityQuotes.value, ...fresh]
    communityHasMore.value = data.length === PAGE_SIZE
    useComments().hydrateCounts(fresh)
    await useLikes().hydrate(fresh)
  }
  communityLoadingMore.value = false
}

/** Inserta una cita recién publicada al principio del feed (sin recargar). */
function prependQuote(quote: FeedQuote) {
  quotes.value = [quote, ...quotes.value]
  useComments().hydrateCounts([quote])
  void useLikes().hydrate([quote])
}

/** ¿El autor entra en mi feed? (yo o alguien a quien sigo). */
function isFollowed(userId: string): boolean {
  return followedAuthors.value.has(userId)
}

/** Realtime: trae una cita entrante por id (con embeds) y la añade al feed. */
async function addQuoteById(quoteId: string) {
  if (quotes.value.some((q) => q.id === quoteId)) return // evita duplicados
  const { data } = await supabase.from('quotes').select(QUOTE_COLUMNS).eq('id', quoteId).single()
  if (data) prependQuote(data)
}

/** Realtime: refresca una cita ya visible (tras editarla otro usuario). */
async function refreshQuoteById(quoteId: string) {
  if (!quotes.value.some((q) => q.id === quoteId)) return
  // maybeSingle: si la cita dejó de ser visible (la hicieron privada), la RLS
  // devuelve 0 filas ⇒ la retiramos del feed en vez de dejarla obsoleta.
  const { data } = await supabase.from('quotes').select(QUOTE_COLUMNS).eq('id', quoteId).maybeSingle()
  if (data) quotes.value = quotes.value.map((q) => (q.id === quoteId ? data : q))
  else quotes.value = quotes.value.filter((q) => q.id !== quoteId)
}

/** Realtime: quita del feed una cita borrada. */
function removeQuoteById(quoteId: string) {
  quotes.value = quotes.value.filter((q) => q.id !== quoteId)
}

/** Al bloquear a alguien: quito sus citas del feed y de la comunidad al instante. */
function removeAuthorQuotes(userId: string) {
  quotes.value = quotes.value.filter((q) => q.user_id !== userId)
  communityQuotes.value = communityQuotes.value.filter((q) => q.user_id !== userId)
  followedAuthors.value = new Set([...followedAuthors.value].filter((id) => id !== userId))
}

/**
 * Acabo de seguir a alguien (p. ej. desde "A quién seguir"): sus citas dejan de
 * ser "comunidad", pasan a entrar en mi feed vía Realtime, y traigo aquí y ahora
 * sus citas para que el feed refleje el follow al instante.
 *
 * Solo encajo las que no rompen la paginación: el cursor de loadMore es la cita
 * más antigua cargada, así que meter citas suyas más antiguas que ella haría que
 * la siguiente página se saltara las de los demás autores en ese hueco.
 */
async function onFollowedAuthor(userId: string) {
  followedAuthors.value = new Set([...followedAuthors.value, userId])
  communityQuotes.value = communityQuotes.value.filter((q) => q.user_id !== userId)

  const authorQuotes = () => supabase.from('quotes').select(QUOTE_COLUMNS).eq('user_id', userId)
  const last = quotes.value[quotes.value.length - 1]
  const incoming: FeedQuote[] = []

  // 1) Sus citas dentro del tramo ya cargado: encajan sin mover el cursor. Las
  //    más antiguas llegarán con loadMore, que ya incluye a este autor.
  if (last) {
    const { data } = await authorQuotes()
      .gte('created_at', last.created_at)
      .order('created_at', { ascending: false })
    if (data) incoming.push(...data)
  }

  // 2) Si el feed estaba vacío o agotado, no queda nada más que cargar salvo sus
  //    citas antiguas: traigo una página y su cita más antigua pasa a ser el cursor.
  if (!last || !hasMore.value) {
    const older = last ? authorQuotes().lt('created_at', last.created_at) : authorQuotes()
    const { data } = await older.order('created_at', { ascending: false }).limit(PAGE_SIZE)
    if (data) {
      incoming.push(...data)
      hasMore.value = data.length === PAGE_SIZE
    }
  }

  const existing = new Set(quotes.value.map((q) => q.id))
  const fresh = incoming.filter((q) => !existing.has(q.id))
  if (!fresh.length) return

  quotes.value = [...quotes.value, ...fresh].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  )
  useComments().hydrateCounts(fresh)
  await useLikes().hydrate(fresh)
}

export function useFeed() {
  return {
    quotes,
    loading,
    error,
    loaded,
    hasMore,
    loadingMore,
    communityQuotes,
    communityLoading,
    communityLoaded,
    communityHasMore,
    communityLoadingMore,
    loadFeed,
    loadMore,
    loadCommunity,
    loadMoreCommunity,
    prependQuote,
    isFollowed,
    addQuoteById,
    refreshQuoteById,
    removeQuoteById,
    removeAuthorQuotes,
    onFollowedAuthor,
  }
}
