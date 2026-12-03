// G2/G3 (plan 3-dic): plantillas con nombre y variables {{...}}.
// El usuario dice "mándame la plantilla dispatcher" y luego "pon el valor 300":
// el chat busca la plantilla por su nombre, llena las variables con lo que se
// sabe y pregunta solo las que falten. Funciones puras (se prueban sin Base44).

export const VARIABLES = [
  'origen', 'destino', 'fecha_recogida', 'equipo', 'tarifa', 'millas',
  'broker', 'numero_carga', 'mi_nombre', 'mc', 'telefono',
] as const;

const normalizar = (s: unknown) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Variables {{x}} que usa un texto, en orden y sin repetir. */
export function variablesDe(...textos: unknown[]): string[] {
  const vistas: string[] = [];
  for (const t of textos) {
    for (const m of String(t ?? '').matchAll(/\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi)) {
      const v = m[1].toLowerCase();
      if (!vistas.includes(v)) vistas.push(v);
    }
  }
  return vistas;
}

export function llenarVariables(texto: unknown, valores: Record<string, unknown>): string {
  return String(texto ?? '').replace(/\{\{\s*([a-z_][a-z0-9_]*)\s*\}\}/gi, (todo, v) => {
    const val = valores[String(v).toLowerCase()];
    return val === undefined || val === null || String(val).trim() === '' ? todo : String(val).trim();
  });
}

const MARCA = (nombre: string) => `«${nombre}»`;

/**
 * Plantilla pedida por nombre: en el último mensaje del usuario, o (si el usuario
 * está respondiendo una pregunta) en la última pregunta del asistente, que lleva el
 * nombre entre «».
 */
export function buscarPlantillaPorNombre<T extends { nombre?: string }>(plantillas: T[], ultimoMsg: string, historial: { role: string; content: string }[] = []): T | null {
  const conNombre = (plantillas || []).filter((p) => normalizar(p?.nombre).length >= 2)
    .sort((a, b) => normalizar(b.nombre).length - normalizar(a.nombre).length);
  const enTexto = (texto: string, exigirMarca: boolean) => {
    const t = normalizar(texto);
    return conNombre.find((p) => {
      const n = normalizar(p.nombre);
      if (exigirMarca) return t.includes(normalizar(MARCA(p.nombre as string)));
      return new RegExp(`(^|[^a-z0-9])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`).test(t);
    }) || null;
  };
  const directa = enTexto(ultimoMsg, false);
  if (directa && /plantilla|template/.test(normalizar(ultimoMsg))) return directa;
  const previos = historial.slice(0, -1);
  const ultimaDelAsistente = [...previos].reverse().find((m) => m.role === 'assistant');
  if (ultimaDelAsistente && /plantilla|template/.test(normalizar(ultimaDelAsistente.content))) {
    const pendiente = enTexto(ultimaDelAsistente.content, true);
    if (pendiente) return pendiente;
  }
  return directa && /\b(manda|mandame|envia|enviame|usa|send|use)\b/.test(normalizar(ultimoMsg)) ? directa : null;
}

const ETIQUETAS: Record<string, [string, string]> = {
  origen: ['el origen', 'the origin'], destino: ['el destino', 'the destination'],
  fecha_recogida: ['la fecha de recogida', 'the pickup date'], equipo: ['el equipo', 'the equipment'],
  tarifa: ['la tarifa', 'the rate'], millas: ['las millas', 'the miles'], broker: ['el broker', 'the broker'],
  numero_carga: ['el número de carga', 'the load number'], mi_nombre: ['tu nombre', 'your name'],
  mc: ['el MC', 'the MC'], telefono: ['el teléfono', 'the phone'],
};
export const etiquetaVariable = (v: string, locale: string) =>
  (ETIQUETAS[v] || [v.replace(/_/g, ' '), v.replace(/_/g, ' ')])[locale === 'en' ? 1 : 0];

/** Pregunta natural por las variables que faltan (sin cifras). */
export function preguntaPorFaltantes(nombre: string, faltan: string[], locale: string): string {
  const lista = faltan.map((v) => etiquetaVariable(v, locale));
  const unir = (xs: string[], y: string) => xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${y} ${xs[xs.length - 1]}`;
  return locale === 'en'
    ? `I'll use your template ${MARCA(nombre)}. What should I put for ${unir(lista, 'and')}?`
    : `Voy a usar tu plantilla ${MARCA(nombre)}. ¿Qué le pongo en ${unir(lista, 'y')}?`;
}

/** Si falta una sola variable y el usuario escribió un solo número ("pon el valor 300"), ese es el valor. */
export function valorUnicoDelMensaje(texto: string): string | null {
  const nums = String(texto || '').match(/\$?\s?\d[\d,]*(?:\.\d+)?/g) || [];
  return nums.length === 1 ? nums[0].replace(/\s/g, '') : null;
}
