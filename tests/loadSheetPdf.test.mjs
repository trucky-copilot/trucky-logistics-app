// La ficha en PDF solo se ofrece para cargas entregadas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { puedeGenerarFicha, downloadLoadSheetPdf } from '../src/lib/loadSheetPdf.js';

test('solo Entregado muestra el PDF', () => {
  assert.equal(puedeGenerarFicha({ estado: 'entregado' }), true);
  for (const estado of ['pendiente', 'en_transito', 'cancelado', undefined]) {
    assert.equal(puedeGenerarFicha({ estado }), false);
  }
  assert.equal(puedeGenerarFicha(null), false);
});

test('no genera PDF de una carga pendiente', async () => {
  await assert.rejects(() => downloadLoadSheetPdf({ estado: 'pendiente' }), /entregadas/);
});
