// E5 (plan 3-dic): cuando el usuario pide varias cosas en un mensaje, cada petición
// se responde por el camino normal (con su bloqueo de cifras) y aquí se unen.
// El semáforo es uno solo: la primera parte con cálculo lo lleva y el resto del
// texto viaja en `contenidoAdicional` para que la pantalla lo muestre debajo.

export interface ParteRespuesta {
  content?: unknown;
  structuredData?: any;
}

const SEPARADOR = '\n\n---\n\n';

export function unirRespuestas(partes: ParteRespuesta[]): { content: string; structuredData?: any; contenidoAdicional?: string } {
  const validas = (partes || []).filter((p) => p && typeof p.content === 'string' && p.content.trim() !== '');
  const content = validas.map((p) => String(p.content)).join(SEPARADOR);
  const idx = validas.findIndex((p) => p.structuredData && p.structuredData.calculo);
  if (idx < 0) return { content };
  const resto = validas.filter((_, i) => i !== idx).map((p) => String(p.content)).join(SEPARADOR);
  return { content, structuredData: validas[idx].structuredData, ...(resto ? { contenidoAdicional: resto } : {}) };
}

export function subPeticionesValidas(valor: unknown, maximo = 3): string[] {
  if (!Array.isArray(valor)) return [];
  return valor.map((x) => String(x ?? '').trim()).filter((x) => x.length > 0).slice(0, maximo);
}
