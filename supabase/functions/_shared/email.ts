// Envío de correos transaccionales con Resend y escape de los datos que se
// interpolan en el HTML (vienen de usuarios: motivo, nombre, detalle…).

/** Escapa &, < y > para insertar texto de usuario en el HTML del correo. */
export function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export interface Email {
  from: string
  to: string[]
  subject: string
  html: string
  /** Dirección a la que se responde (opcional). */
  replyTo?: string | null
}

export type SendResult = { ok: true } | { ok: false; status: number; body: string }

/** Envía el correo con la API de Resend. No lanza por errores HTTP: los devuelve. */
export async function sendWithResend(apiKey: string, email: Email): Promise<SendResult> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: email.from,
      to: email.to,
      subject: email.subject,
      html: email.html,
      ...(email.replyTo ? { reply_to: email.replyTo } : {}),
    }),
  })
  if (res.ok) return { ok: true }
  return { ok: false, status: res.status, body: await res.text() }
}
