// F1/F4 (pruebas de seguridad 30-nov): creación de registros con el tope del plan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ENTIDADES, limpiarDatos, empresaPermitida, dentroDelLimite } from '../base44/shared/recordLimits.ts';
import { limitsFromRows, limitFor } from '../base44/shared/planLimits.ts';
import { readFileSync } from 'node:fs';

test('solo estas tablas se crean por el servidor, cada una con su límite', () => {
  assert.deepEqual(ENTIDADES, { Truck: 'FLEET', Driver: 'DRIVERS', Broker: 'BROKERS', Load: 'LOADS', Profile: 'PROFILES' });
});

test('el navegador no puede elegir empresa, perfil, dueño ni id', () => {
  const d = limpiarDatos({ placa: 'ABC', organization_id: 'otra', profile_id: '9', owner_email: 'x@y', id: 'z', created_by_id: 'u', $set: 1 });
  assert.deepEqual(d, { placa: 'ABC' });
  for (const v of [null, 'texto', [1], undefined]) assert.equal(limpiarDatos(v), null);
  assert.equal(limpiarDatos({ notas: 'x'.repeat(60_000) }), null);
});

test('solo empresas donde el usuario es miembro activo', () => {
  const m = [{ organization_id: 'org_a', active: true }, { organization_id: 'org_b', active: false }];
  assert.equal(empresaPermitida(m, 'org_a'), 'org_a');
  assert.equal(empresaPermitida(m, 'org_b'), null);
  assert.equal(empresaPermitida(m, 'org_x'), null);
  assert.equal(empresaPermitida(m, undefined), 'org_a');
  assert.equal(empresaPermitida([...m, { organization_id: 'org_c', active: true }], undefined), null); // varias: debe decir cuál
});

test('tope por plan: demo 3 camiones, $29 5, $99 15, admin ilimitado', () => {
  const m = limitsFromRows([]);
  assert.equal(dentroDelLimite(2, limitFor(m, 'demo', 'FLEET')), true);
  assert.equal(dentroDelLimite(3, limitFor(m, 'demo', 'FLEET')), false);
  assert.equal(dentroDelLimite(4, limitFor(m, 'plan_29', 'FLEET')), true);
  assert.equal(dentroDelLimite(5, limitFor(m, 'plan_29', 'FLEET')), false);
  assert.equal(dentroDelLimite(15, limitFor(m, 'plan_99', 'FLEET')), false);
  assert.equal(dentroDelLimite(999, limitFor(m, 'admin', 'FLEET')), true);
});

test('las tablas ya no dejan crear desde el navegador; el dueño sigue viendo lo suyo', () => {
  for (const e of ['Truck', 'Driver', 'Broker', 'Load']) {
    const s = JSON.parse(readFileSync(`base44/entities/${e}.jsonc`, 'utf8'));
    assert.deepEqual(s.rls.create, { user_condition: { role: 'admin' } }, e);
    for (const k of ['read', 'update', 'delete']) assert.ok(s.rls[k].$or.some((r) => r['data.owner_email'] === '{{user.email}}'), `${e}.${k}`);
    for (const k of ['read', 'update', 'delete']) assert.ok(s.rls[k].$or.some((r) => r.created_by_id === '{{user.id}}'), `${e}.${k} registros viejos`);
  }
  const p = JSON.parse(readFileSync('base44/entities/Profile.jsonc', 'utf8'));
  assert.deepEqual(p.rls.create, { user_condition: { role: 'admin' } });
});
