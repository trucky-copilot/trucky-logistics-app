// F1 (pruebas de seguridad 30-nov): qué se puede crear y cómo, con el tope del plan.
// Reglas puras: las usan la función crearRegistro y las pruebas.
export const ENTIDADES: Record<string, string> = { Truck: 'FLEET', Driver: 'DRIVERS', Broker: 'BROKERS', Load: 'LOADS', Profile: 'PROFILES' };
// Campos que nunca se aceptan del navegador: los pone el servidor.
const PROHIBIDOS = new Set(['id', 'created_by', 'created_by_id', 'created_date', 'updated_date', 'organization_id', 'profile_id', 'owner_email', 'usuario', 'is_sample']);

export function limpiarDatos(datos: unknown): Record<string, unknown> | null {
  if (!datos || typeof datos !== 'object' || Array.isArray(datos)) return null;
  if (JSON.stringify(datos).length > 50_000) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(datos as Record<string, unknown>)) if (!PROHIBIDOS.has(k) && !k.startsWith('$')) out[k] = v;
  return out;
}

/** Empresa en la que se crea: la pedida si el usuario es miembro; si no pide, la única que tenga. */
export function empresaPermitida(miembros: any[], pedida: unknown): string | null {
  const ids = [...new Set((miembros || []).filter((m) => m?.active === true && typeof m.organization_id === 'string').map((m) => m.organization_id))];
  if (typeof pedida === 'string' && pedida) return ids.includes(pedida) ? pedida : null;
  return ids.length === 1 ? ids[0] : null;
}

/** ¿Se puede crear uno más? limite null = ilimitado. */
export const dentroDelLimite = (existentes: number, limite: number | null) => limite === null || existentes < limite;
