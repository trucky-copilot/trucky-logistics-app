// E5 (plan 3-dic): cuando el usuario pide varias cosas en un mensaje, cada petición
// se responde por el camino normal (con su bloqueo de cifras) y aquí se unen.
// Ajuste 3-dic: cada parte viaja en `partes` y la pantalla la muestra como un
// mensaje aparte (cada una con su propio semáforo si lo tiene). `content` lleva
// todo junto para el historial y las versiones anteriores de la pantalla.

export interface ParteRespuesta {
  content?: unknown;
  structuredData?: any;
}

const SEPARADOR = '\n\n---\n\n';

export function unirRespuestas(partes: ParteRespuesta[]): { content: string; partes: { content: string; structuredData?: any }[]; structuredData?: any; contenidoAdicional?: string } {
  const validas = (partes || []).filter((p) => p && typeof p.content === 'string' && p.content.trim() !== '');
  const content = validas.map((p) => String(p.content)).join(SEPARADOR);
  const lista = validas.map((p) => ({ content: String(p.content), ...(p.structuredData ? { structuredData: p.structuredData } : {}) }));
  const idx = validas.findIndex((p) => p.structuredData && p.structuredData.calculo);
  if (idx < 0) return { content, partes: lista };
  const resto = validas.filter((_, i) => i !== idx).map((p) => String(p.content)).join(SEPARADOR);
  return { content, partes: lista, structuredData: validas[idx].structuredData, ...(resto ? { contenidoAdicional: resto } : {}) };
}

export function subPeticionesValidas(valor: unknown, maximo = 3): string[] {
  if (!Array.isArray(valor)) return [];
  return valor.map((x) => String(x ?? '').trim()).filter((x) => x.length > 0).slice(0, maximo);
}
