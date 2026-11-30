// Contadores de uso en el servidor (Redis), que el usuario no puede ver ni borrar.
// F2: documentos verificados por mes · F3: mensajes de chat de la demo.
// Reserva atómica: si pasa el tope, se deshace y responde "sin cupo".
const CONSUME = `local n=redis.call('INCR',KEYS[1])
if n==1 then redis.call('EXPIRE',KEYS[1],tonumber(ARGV[2])) end
if n>tonumber(ARGV[1]) then redis.call('DECR',KEYS[1]) return -1 end
return n`;

export type Redis = (command: unknown[]) => Promise<unknown>;
export interface Usage { allowed: boolean; used?: number; limit: number | null; release: () => Promise<void>; }
const nada = async () => {};

/**
 * Reserva una unidad. limit null = ilimitado (no cuenta). Si Redis no responde,
 * deja pasar (no se corta el servicio a quien paga) y lo deja en el registro.
 */
export async function consumeUsage(redis: Redis, key: string, limit: number | null, ttlSeconds: number): Promise<Usage> {
  if (limit === null) return { allowed: true, limit, release: nada };
  let r: unknown;
  try { r = await redis(['EVAL', CONSUME, '1', key, String(limit), String(ttlSeconds)]); }
  catch { console.warn('[usage] USAGE_COUNTER_UNAVAILABLE'); return { allowed: true, limit, release: nada }; }
  const n = Number(r);
  if (!Number.isFinite(n)) return { allowed: true, limit, release: nada };
  if (n < 0) return { allowed: false, used: limit, limit, release: nada };
  let devuelto = false;
  return { allowed: true, used: n, limit, release: async () => {
    if (devuelto) return; devuelto = true;
    try { await redis(['DECR', key]); } catch { /* expira solo */ }
  } };
}

const email = (e: string) => String(e || '').trim().toLowerCase();
export const monthKey = (now = new Date()) => `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
export const docsKey = (userEmail: string, now = new Date()) => `trucky:usage:v1:docs:${email(userEmail)}:${monthKey(now)}`;
export const demoChatKey = (userEmail: string) => `trucky:usage:v1:demochat:${email(userEmail)}`;
export const DOCS_TTL = 40 * 86400;      // el contador del mes vence solo
export const DEMO_CHAT_TTL = 120 * 86400; // dura más que cualquier demo
