// Netlify Scheduled Function: mantiene despierto el proyecto de Supabase.
//
// Supabase pausa los proyectos del plan gratuito tras 1 semana sin actividad.
// Esta función hace una consulta mínima a la API REST dos veces por semana
// (hueco máximo de 4 días entre ejecuciones) para que nunca llegue a pausarse.
//
// Por qué aquí y no en GitHub Actions: el repo es público y GitHub desactiva los
// workflows programados tras 60 días sin commits, justo cuando más falta haría.
//
// - Solo se ejecuta en el deploy de producción y no tiene URL pública.
// - Para probarla: Netlify → Logs → Functions → keep-alive → "Run now".
// - Usa las mismas variables que el build y la Edge Function `og`
//   (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY, con alcance "Functions").

export default async () => {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL
  const key = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) {
    throw new Error('keep-alive: faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY en Netlify')
  }

  // `books` es legible por anónimos (catálogo público): una consulta real a
  // Postgres, de una sola fila, sin depender de ninguna sesión.
  const res = await fetch(`${url}/rest/v1/books?select=id&limit=1`, {
    headers: { apikey: key },
    signal: AbortSignal.timeout(15_000),
  })

  if (!res.ok) {
    // Lanzar hace que la ejecución figure como fallida en los logs de Netlify.
    throw new Error(`keep-alive: Supabase respondió ${res.status} ${await res.text()}`)
  }
  console.log(`keep-alive OK (${res.status}) ${new Date().toISOString()}`)
}

// Lunes y jueves a las 09:00 UTC.
export const config = {
  schedule: '0 9 * * 1,4',
}
