// Utilidades para mostrar a un usuario (perfil, autor de una cita o de un
// comentario, actor de una notificación…). Antes estaban copiadas en cada componente.

/** Lo mínimo para nombrar a alguien: cualquier fila de profiles o un embed suyo. */
export interface NamedUser {
  display_name?: string | null
  username?: string | null
}

/** Nombre visible; si no hay, el @usuario; si tampoco, el texto de respaldo. */
export function displayNameOf(user: NamedUser | null | undefined, fallback: string): string {
  return user?.display_name || user?.username || fallback
}

/** Iniciales para el avatar sin foto: primera letra de las dos primeras palabras. */
export function initialsOf(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}
