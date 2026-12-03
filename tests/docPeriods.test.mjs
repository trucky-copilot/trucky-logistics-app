// Historial del Verificador: semana nueva vacía, orden y meses del selector.
import test from 'node:test';
import assert from 'node:assert/strict';
import { docDate, docsInRange, docMonths } from '../src/lib/docPeriods.js';
import { weekRange } from '../src/lib/loadPeriods.js';

const hoy = new Date(2026, 11, 3, 10); // jueves 3 de diciembre
const iso = (y, m, d) => new Date(y, m, d, 9).toISOString();

test('un documento de la semana pasada no sale en esta semana', () => {
  const docs = [{ id: 'a', analyzed_at: iso(2026, 10, 25) }, { id: 'b', analyzed_at: iso(2026, 11, 2) }];
  assert.deepEqual(docsInRange(docs, weekRange(hoy, 0)).map((d) => d.id), ['b']);
  assert.deepEqual(docsInRange(docs, weekRange(hoy, -1)).map((d) => d.id), ['a']);
});

test('semana nueva sin documentos queda vacía', () => {
  const docs = [{ id: 'a', analyzed_at: iso(2026, 10, 20) }];
  assert.equal(docsInRange(docs, weekRange(hoy, 0)).length, 0);
});

test('la lista va del más nuevo al más viejo', () => {
  const docs = [{ id: 'viejo', analyzed_at: iso(2026, 11, 1) }, { id: 'nuevo', analyzed_at: iso(2026, 11, 3) }];
  assert.deepEqual(docsInRange(docs, weekRange(hoy, 0)).map((d) => d.id), ['nuevo', 'viejo']);
});

test('el mes actual siempre aparece y los meses van del más reciente al más viejo', () => {
  assert.deepEqual(docMonths([], hoy), [{ year: 2026, month: 11 }]);
  const docs = [{ analyzed_at: iso(2026, 9, 5) }, { created_date: iso(2026, 10, 5) }];
  assert.deepEqual(docMonths(docs, hoy), [{ year: 2026, month: 11 }, { year: 2026, month: 10 }, { year: 2026, month: 9 }]);
});

test('sin fecha válida no se cuenta', () => {
  assert.equal(docDate({}), null);
  assert.equal(docsInRange([{ id: 'x' }], weekRange(hoy, 0)).length, 0);
});
