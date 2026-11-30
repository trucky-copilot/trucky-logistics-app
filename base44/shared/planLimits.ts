// Límites de cantidad por plan. La fuente es la tabla PlanLimit de Base44 (solo el
// administrador la edita); si una fila falta, vale el valor por defecto de aquí,
// que es el mismo que la app mostraba antes. null = ilimitado.
// Lo usan el servidor (para hacer cumplir el límite) y la app (para mostrarlo).
export const RECURSOS = ['FLEET', 'DRIVERS', 'BROKERS', 'LOADS', 'PROFILES', 'DOCUMENTS_PER_MONTH', 'CHAT_MESSAGES'] as const;
export type Recurso = typeof RECURSOS[number];
type Matriz = Record<string, Record<string, number | null>>;

export const DEFAULT_PLAN_LIMITS: Matriz = {
  demo: { FLEET: 3, DRIVERS: 3, BROKERS: 3, LOADS: 3, PROFILES: 3, DOCUMENTS_PER_MONTH: 3, CHAT_MESSAGES: 15 },
  plan_29: { FLEET: 5, DRIVERS: 5, BROKERS: 5, LOADS: 5, PROFILES: 4, DOCUMENTS_PER_MONTH: 50, CHAT_MESSAGES: 1000 },
  plan_99: { FLEET: 15, DRIVERS: 15, BROKERS: 15, LOADS: 15, PROFILES: 10, DOCUMENTS_PER_MONTH: null, CHAT_MESSAGES: 2000 },
  admin: { FLEET: null, DRIVERS: null, BROKERS: null, LOADS: null, PROFILES: 5, DOCUMENTS_PER_MONTH: null, CHAT_MESSAGES: null },
};

/** Filas de PlanLimit sobre los valores por defecto. Una fila con limite vacío = ilimitado. */
export function limitsFromRows(rows: any[] = []): Matriz {
  const out: Matriz = {};
  for (const [plan, v] of Object.entries(DEFAULT_PLAN_LIMITS)) out[plan] = { ...v };
  for (const r of rows || []) {
    if (!r || !out[r.plan] || !(RECURSOS as readonly string[]).includes(r.recurso)) continue;
    const n = r.limite;
    out[r.plan][r.recurso] = n === null || n === undefined || n === '' ? null : (Number.isFinite(Number(n)) && Number(n) >= 0 ? Math.floor(Number(n)) : out[r.plan][r.recurso]);
  }
  return out;
}

/** Límite de un recurso para un plan. Plan desconocido = el de la demo (lo más estricto). */
export function limitFor(matriz: Matriz, plan: string, recurso: Recurso): number | null {
  const fila = matriz[plan] || matriz.demo;
  return Object.hasOwn(fila, recurso) ? fila[recurso] : DEFAULT_PLAN_LIMITS.demo[recurso];
}

/** Lee la tabla (con la sesión de servicio). Si falla, los valores por defecto. */
export async function loadPlanLimits(db: any): Promise<Matriz> {
  try { return limitsFromRows(await db.PlanLimit.list()); } catch { return limitsFromRows([]); }
}
