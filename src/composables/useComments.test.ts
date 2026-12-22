import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Comment } from './useComments'

// --- Supabase falso -----------------------------------------------------------
// Cada supabase.from() devuelve un constructor de consultas que acepta cualquier
// cadena (.select().eq().order()…), apunta las llamadas y, al hacerle await,
// resuelve con la siguiente respuesta de la cola.
type Response = { data: unknown; error: { message: string } | null; count?: number | null }
type Call = [method: string, args: unknown[]]

const responses: Response[] = []
const queries: Call[][] = []

function fakeQuery(): unknown {
  const calls: Call[] = []
  queries.push(calls)
  const builder: unknown = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop === 'then') {
          const res = responses.shift() ?? { data: null, error: { message: 'sin respuesta en la cola' } }
          return (ok: (r: Response) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(res).then(ok, ko)
        }
        return (...args: unknown[]) => {
          calls.push([String(prop), args])
          return builder
        }
      },
    },
  )
  return builder
}

vi.mock('../lib/supabase', () => ({ supabase: { from: () => fakeQuery() } }))
vi.mock('../stores/auth', () => ({ useAuthStore: () => ({ user: { id: 'me' } }) }))

const { useComments } = await import('./useComments')

// --- Datos --------------------------------------------------------------------
let seq = 0
/** Comentario con fecha creciente: c(1) es más antiguo que c(2). */
function c(n: number): Comment {
  return {
    id: `c${n}`,
    content: `comentario ${n}`,
    created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString(),
    user_id: 'u',
    author: { id: 'u', username: 'lector', display_name: null, avatar_url: null },
  }
}
/** n..m en orden descendente, como los devuelve la consulta (más reciente primero). */
const desc = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => c(from - i))
const ids = (list: Comment[]) => list.map((x) => x.id)
/** Métodos llamados en la última consulta, con sus argumentos. */
const lastQuery = () => queries[queries.length - 1]

beforeEach(() => {
  responses.length = 0
  queries.length = 0
})

// El estado del composable es un singleton: cada test usa su propia cita.
const newQuote = () => `q${++seq}`

describe('useComments: paginación', () => {
  it('carga los 10 más recientes, los muestra en orden cronológico y usa el total exacto', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: desc(25, 16), count: 25, error: null })

    await comments.load(q)

    expect(ids(comments.getList(q))).toEqual(ids(desc(25, 16).reverse()))
    expect(comments.getCount(q)).toBe(25)
    expect(comments.hasOlder(q)).toBe(true)
    expect(comments.olderRemaining(q)).toBe(15)
    expect(lastQuery()).toContainEqual(['select', [expect.any(String), { count: 'exact' }]])
    expect(lastQuery()).toContainEqual(['order', ['created_at', { ascending: false }]])
    expect(lastQuery()).toContainEqual(['limit', [10]])
  })

  it('no ofrece anteriores si todos caben en la primera página', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: desc(3, 1), count: 3, error: null })

    await comments.load(q)

    expect(comments.hasOlder(q)).toBe(false)
    expect(comments.olderRemaining(q)).toBe(0)
  })

  it('"ver anteriores" pide los previos al primero visible y los antepone sin duplicar', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: desc(25, 16), count: 25, error: null })
    await comments.load(q)

    // La página anterior se solapa con c16 (ya visible): no debe duplicarse.
    responses.push({ data: desc(16, 7), error: null })
    await comments.loadOlder(q)

    expect(lastQuery()).toContainEqual(['lt', ['created_at', c(16).created_at]])
    expect(ids(comments.getList(q))).toEqual(ids(desc(25, 7).reverse()))
    expect(comments.hasOlder(q)).toBe(true) // la página vino llena (10)

    responses.push({ data: desc(6, 1), error: null })
    await comments.loadOlder(q)

    expect(ids(comments.getList(q))).toEqual(ids(desc(25, 1).reverse()))
    expect(comments.hasOlder(q)).toBe(false) // página incompleta: no quedan más
  })

  it('si la carga falla no toca el estado', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: null, error: { message: 'boom' } })

    await comments.load(q)

    expect(comments.isLoaded(q)).toBe(false)
    expect(comments.getList(q)).toEqual([])
  })
})

describe('useComments: realtime', () => {
  it('un comentario nuevo de otro sube el contador y se añade al final con su autor', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: desc(25, 16), count: 25, error: null })
    await comments.load(q)

    responses.push({ data: c(26), error: null })
    await comments.applyRemoteInsert(q, 'c26')

    expect(lastQuery()).toContainEqual(['eq', ['id', 'c26']])
    expect(comments.getCount(q)).toBe(26)
    expect(ids(comments.getList(q)).at(-1)).toBe('c26')
    // No recarga la lista: las páginas anteriores ya abiertas se conservan.
    expect(comments.getList(q)).toHaveLength(11)
  })

  it('no duplica un comentario que ya estaba en la lista', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: desc(3, 1), count: 3, error: null })
    await comments.load(q)

    responses.push({ data: c(3), error: null })
    await comments.applyRemoteInsert(q, 'c3')

    expect(ids(comments.getList(q))).toEqual(['c1', 'c2', 'c3'])
  })

  it('con el panel cerrado solo sube el contador, sin consultar', async () => {
    const comments = useComments()
    const q = newQuote()
    comments.hydrateCounts([{ id: q, comments: [{ count: 4 }] }])

    await comments.applyRemoteInsert(q, 'cX')

    expect(comments.getCount(q)).toBe(5)
    expect(queries).toHaveLength(0)
  })

  it('un borrado de otro baja el contador y quita el comentario, sin bajar de 0', async () => {
    const comments = useComments()
    const q = newQuote()
    responses.push({ data: desc(2, 1), count: 2, error: null })
    await comments.load(q)

    comments.applyRemoteDelete(q, 'c1')
    expect(ids(comments.getList(q))).toEqual(['c2'])
    expect(comments.getCount(q)).toBe(1)

    comments.applyRemoteDelete(q, 'c2')
    comments.applyRemoteDelete(q, 'c-inexistente')
    expect(comments.getCount(q)).toBe(0)
  })
})
