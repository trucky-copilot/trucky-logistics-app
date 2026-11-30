// F2/F3 (pruebas de seguridad 30-nov): límites por plan desde la tabla PlanLimit y
// contadores en el servidor para documentos del mes y mensajes de la demo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { limitsFromRows, limitFor, DEFAULT_PLAN_LIMITS } from '../base44/shared/planLimits.ts';
import { consumeUsage, docsKey, demoChatKey, monthKey } from '../base44/shared/usageCounter.ts';

// Redis de mentira con la misma lógica que el script Lua (INCR, tope, DECR).
function fakeRedis() {
  const m = new Map();
  return async (cmd) => {
    if (cmd[0] === 'EVAL') { const [, , , key, limit] = cmd; const n = (m.get(key) || 0) + 1; if (n > Number(limit)) return -1; m.set(key, n); return n; }
    if (cmd[0] === 'DECR') { m.set(cmd[1], (m.get(cmd[1]) || 0) - 1); return m.get(cmd[1]); }
    throw Error('cmd');
  };
}

test('sin filas en PlanLimit valen los límites de siempre', () => {
  const m = limitsFromRows([]);
  assert.deepEqual(m, DEFAULT_PLAN_LIMITS);
  assert.equal(limitFor(m, 'demo', 'DOCUMENTS_PER_MONTH'), 3);
  assert.equal(limitFor(m, 'plan_29', 'DOCUMENTS_PER_MONTH'), 50);
  assert.equal(limitFor(m, 'plan_99', 'DOCUMENTS_PER_MONTH'), null);
  assert.equal(limitFor(m, 'demo', 'CHAT_MESSAGES'), 15);
});

test('las filas de la tabla mandan; vacío = ilimitado; basura se ignora', () => {
  const m = limitsFromRows([
    { plan: 'plan_29', recurso: 'FLEET', limite: 8 },
    { plan: 'demo', recurso: 'CHAT_MESSAGES', limite: null },
    { plan: 'plan_29', recurso: 'LOADS', limite: -4 },
    { plan: 'gratis', recurso: 'FLEET', limite: 999 },
    { plan: 'demo', recurso: 'HACK', limite: 999 },
  ]);
  assert.equal(limitFor(m, 'plan_29', 'FLEET'), 8);
  assert.equal(limitFor(m, 'demo', 'CHAT_MESSAGES'), null);
  assert.equal(limitFor(m, 'plan_29', 'LOADS'), 5);
  assert.equal(m.gratis, undefined);
  assert.equal(limitFor(m, 'desconocido', 'FLEET'), 3); // plan desconocido = demo
});

test('documentos del mes: corta al llegar al tope y devuelve el cupo si falla', async () => {
  const redis = fakeRedis(); const key = docsKey('QA@Trucky.com', new Date(Date.UTC(2026, 10, 30)));
  assert.equal(key, 'trucky:usage:v1:docs:qa@trucky.com:2026-11');
  const usos = [];
  for (let i = 0; i < 3; i++) usos.push(await consumeUsage(redis, key, 3, 60));
  assert.ok(usos.every(u => u.allowed));
  assert.equal((await consumeUsage(redis, key, 3, 60)).allowed, false);
  await usos[2].release(); await usos[2].release(); // devolver dos veces cuenta una sola
  assert.equal((await consumeUsage(redis, key, 3, 60)).allowed, true);
  assert.equal((await consumeUsage(redis, key, 3, 60)).allowed, false);
});

test('ilimitado no cuenta; Redis caído deja pasar sin romper el servicio', async () => {
  assert.equal((await consumeUsage(async () => { throw Error('x'); }, 'k', null, 60)).allowed, true);
  assert.equal((await consumeUsage(async () => { throw Error('REDIS_UNAVAILABLE'); }, 'k', 3, 60)).allowed, true);
});

test('el contador del chat de la demo es por cuenta y no cambia de mes', () => {
  assert.equal(demoChatKey(' Demo@X.com '), 'trucky:usage:v1:demochat:demo@x.com');
  assert.equal(monthKey(new Date(Date.UTC(2026, 0, 5))), '2026-01');
});
