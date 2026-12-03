// E3/E4 (plan 3-dic): dos lugares solo forman una RUTA si el usuario escribió un
// conector entre ellos ("Miami a Tampa", "de Miami a Tampa", "Miami to Tampa",
// "from Miami to Tampa", "Miami - Tampa", "Miami → Tampa"). Sin conector
// ("promedio de Florida y Arizona") son lugares sueltos: se responde la tarifa de
// referencia de cada uno. Lo decide el código, no la IA.

const normalizar = (s: unknown): string =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "Miami, FL" → "miami"; "Fort Lauderdale FIT, FL" → "fort lauderdale fit"
export function nombreDelLugar(lugar: unknown): string {
  return normalizar(lugar).split(',')[0].replace(/\s+/g, ' ').trim();
}

// Posición del lugar en el texto (palabra completa) o -1. Prueba también sin el
// último token (terminal o zip: "miami pev" → "miami").
function ubicar(texto: string, lugar: unknown): { inicio: number; fin: number } | null {
  const nombre = nombreDelLugar(lugar);
  if (!nombre) return null;
  const candidatos = [nombre];
  const partes = nombre.split(' ');
  if (partes.length > 1) candidatos.push(partes.slice(0, -1).join(' '));
  for (const c of candidatos) {
    const m = new RegExp(`(^|[^a-z0-9])(${escapar(c)})(?=[^a-z0-9]|$)`).exec(texto);
    if (m) {
      const inicio = m.index + m[1].length;
      return { inicio, fin: inicio + m[2].length };
    }
  }
  return null;
}

const CONECTOR = /(^|[^a-z0-9])(a|al|hasta|hacia|para|rumbo a|to|towards|into)(?=[^a-z0-9]|$)|->|→|=>|>|\s[-–—]\s/;

/**
 * true  → hay conector entre los dos lugares: es una ruta.
 * false → los dos lugares están en el mensaje y NO hay conector: lugares sueltos.
 * null  → no se puede decidir (algún lugar no aparece en el texto, ej. se heredó
 *         del historial): se deja el comportamiento de siempre.
 */
export function esRutaExplicita(texto: unknown, origen: unknown, destino: unknown): boolean | null {
  const t = normalizar(texto);
  const a = ubicar(t, origen);
  const b = ubicar(t, destino);
  if (!a || !b) return null;
  if (a.inicio === b.inicio) return null;
  const [primero, segundo] = a.inicio < b.inicio ? [a, b] : [b, a];
  const entre = t.slice(primero.fin, segundo.inicio);
  return CONECTOR.test(entre);
}

export const pideNacional = (texto: unknown): boolean =>
  /\b(nacional|national|nationwide|eeuu|estados unidos)\b/.test(normalizar(texto));
