// Empresa por perfil (dispatcher): registro inicial, Configuración y verificador.
import test from 'node:test';
import assert from 'node:assert/strict';
import { carrierForProfile, normalizeCompany, validateCompany, onboardingProfiles, esCarrier } from '../src/lib/profileCompany.js';
import { carrierForProfile as carrierServidor, safeProfileKey } from '../base44/shared/profileCarrier.ts';

const carriers = [
  { id: 'c0', company_name: 'Carrier sin perfil' },
  { id: 'c1', profile_key: '1', company_name: 'ABC Trucking LLC', mc_number: '123456' },
  { id: 'c2', profile_key: '1764000000001', company_name: 'XYZ Freight Inc', mc_number: '654321' },
];

test('cada perfil usa SU empresa (app y servidor con la misma regla)', () => {
  assert.equal(carrierForProfile(carriers, '1').company_name, 'ABC Trucking LLC');
  assert.equal(carrierForProfile(carriers, '1764000000001').company_name, 'XYZ Freight Inc');
  assert.equal(carrierForProfile(carriers, '9'), null);
  assert.equal(carrierForProfile(carriers, ''), null);
  assert.equal(carrierServidor(carriers, '1764000000001').id, 'c2');
  assert.equal(carrierServidor(carriers, null), null);
});

test('el id de perfil que llega del navegador se valida', () => {
  assert.equal(safeProfileKey('1'), '1');
  assert.equal(safeProfileKey(1764000000001), '1764000000001');
  for (const v of [undefined, null, '', '../x', 'a b', { k: 1 }, 'x'.repeat(65)]) assert.equal(safeProfileKey(v), null);
});

test('nombre, MC y DOT de la empresa: limpieza y validación', () => {
  const d = normalizeCompany({ company_name: '  ABC   Trucking ', mc_number: 'MC-123456', dot_number: 'DOT 1234567' });
  assert.deepEqual(d, { company_name: 'ABC Trucking', mc_number: '123456', dot_number: '1234567' });
  assert.deepEqual(validateCompany(d), {});
  const e = validateCompany(normalizeCompany({ company_name: 'A', mc_number: '12', dot_number: '123' }));
  assert.deepEqual(Object.keys(e).sort(), ['company_name', 'dot_number', 'mc_number']);
});

test('registro inicial: una empresa por perfil, el primero es el perfil 1 y respeta el tope del plan', () => {
  const filas = onboardingProfiles([
    { nombre: 'ABC Trucking LLC', mc: 'MC-123456' },
    { nombre: '  ' },
    { nombre: 'XYZ Freight Inc' },
    { nombre: 'Tercera LLC' },
  ], 2, (i) => `k${i}`);
  assert.deepEqual(filas, [
    { key: '1', company_name: 'ABC Trucking LLC', mc_number: '123456', dot_number: '' },
    { key: 'k1', company_name: 'XYZ Freight Inc', mc_number: '', dot_number: '' },
  ]);
});

test('solo el carrier deja de usar la empresa por perfil', () => {
  assert.equal(esCarrier('carrier'), true);
  assert.equal(esCarrier('dispatcher'), false);
  assert.equal(esCarrier('ambos'), false);
  assert.equal(esCarrier(undefined), false);
});
