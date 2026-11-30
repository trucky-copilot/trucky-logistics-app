// QA TestSprite 27-nov: el Dashboard debe usar la misma semana que Cargas y la
// misma configuración de costos que la Calculadora.
import test from 'node:test';
import assert from 'node:assert/strict';
import { weekRange, inRange, periodTotals } from '../src/lib/loadPeriods.js';
import { costConfigForProfile } from '../src/lib/costConfigProfile.js';

test('meta $/milla: la configuración del perfil activo, no la primera', () => {
  const configs = [{ profile_id: '2', tarifa_objetivo: 5 }, { profile_id: '1', tarifa_objetivo: 3 }];
  assert.equal(costConfigForProfile(configs, '1').tarifa_objetivo, 3);
  assert.equal(costConfigForProfile(configs, '2').tarifa_objetivo, 5);
  assert.equal(costConfigForProfile([{ tarifa_objetivo: 4 }], '1').tarifa_objetivo, 4); // sin profile_id = perfil 1
  assert.equal(costConfigForProfile(configs, '3'), null);
  assert.equal(costConfigForProfile(null, '1'), null);
});

test('semana: cuenta por fecha de la carga, no por fecha de creación', () => {
  const hoy = new Date(2026, 10, 27); // viernes 27 nov 2026
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const loads = [
    { fecha_carga: '2026-11-24', created_date: '2026-11-10T10:00:00Z', tarifa_negociada: 1000 }, // de esta semana, creada antes
    { fecha_carga: '2026-12-02', created_date: '2026-11-26T10:00:00Z', tarifa_negociada: 900 },  // semana futura: no cuenta
    { fecha_carga: '2026-11-20', created_date: '2026-11-25T10:00:00Z', tarifa_negociada: 700 },  // semana anterior
  ];
  const semana = loads.filter(l => inRange(l, weekRange(hoy)));
  assert.equal(semana.length, 1);
  assert.equal(iso(weekRange(hoy).start), '2026-11-23');
  assert.equal(loads.filter(l => inRange(l, weekRange(hoy, -1))).length, 1);
  assert.equal(periodTotals(semana).count, 1);
});
