// Autenticación de los Database Webhooks que disparan las Edge Functions.
// El webhook envía el secreto compartido (WEBHOOK_SECRET) en la cabecera
// `x-webhook-secret`. Sin esa comprobación la función sería un endpoint abierto.
// (Carpeta _shared: el CLI la empaqueta con cada función y no la publica sola.)

/** Comparación en tiempo constante: no filtra el secreto por timing. */
export function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const ab = enc.encode(a)
  const bb = enc.encode(b)
  if (ab.length !== bb.length) return false
  let diff = 0
  for (let i = 0; i < ab.length; i++) diff |= ab[i] ^ bb[i]
  return diff === 0
}

/** ¿La petición trae el secreto correcto? Falla cerrada si no hay secreto configurado. */
export function isAuthorizedWebhook(req: Request, secret: string): boolean {
  const provided = req.headers.get('x-webhook-secret') ?? ''
  return !!secret && timingSafeEqual(provided, secret)
}
