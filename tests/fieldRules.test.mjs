// Campos de solo números y solo texto (pruebas Demo 30-nov).
import test from 'node:test';
import assert from 'node:assert/strict';
import { soloDigitos, soloTelefono, soloNombre, soloHora } from '../src/lib/fieldRules.js';

test('MC solo acepta números', () => {
  assert.equal(soloDigitos('MC-12ab34'), '1234');
  assert.equal(soloDigitos('123456789012'), '12345678');
});

test('teléfono acepta números y signos, no letras', () => {
  assert.equal(soloTelefono('+1 (305) 555-12ab34'), '+1 (305) 555-1234');
});

test('nombres aceptan letras con tilde, no números', () => {
  assert.equal(soloNombre('José Peña2 O\'Neil-Ruiz 99'), "José Peña O'Neil-Ruiz ");
});

test('horas aceptan números y dos puntos, no letras', () => {
  assert.equal(soloHora('08:00am'), '08:00');
  assert.equal(soloHora('08:00 - 10:00'), '08:00 - 10:00');
});
