// NUEVO-05: la Automatización manda al Verificador solo la rate confirmation en PDF.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { esAdjuntoPdf } from '../src/lib/dispatchAutomation.js';

const emails = readFileSync(new URL('../src/pages/Emails.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const inicio = emails.indexOf('const handleRunDispatcherAutomation');
const fin = emails.indexOf('sessionStorage.setItem(AUTOMATION_EMAIL_TO_CHECKER_KEY', inicio);
const flujo = emails.slice(inicio, fin);

test('solo un PDF cuenta como documento', () => {
  assert.equal(esAdjuntoPdf({ mimeType: 'application/pdf', filename: 'rc' }), true);
  assert.equal(esAdjuntoPdf({ mimeType: 'application/octet-stream', filename: 'RateCon.PDF' }), true);
  assert.equal(esAdjuntoPdf({ mimeType: 'image/jpeg', filename: 'ratecon.jpg' }), false);
  assert.equal(esAdjuntoPdf({ mimeType: 'text/plain', filename: 'nota.txt' }), false);
  assert.equal(esAdjuntoPdf(null), false);
});

test('sin PDF el botón se detiene y no manda nada', () => {
  assert.ok(inicio > 0 && fin > inicio);
  assert.match(flujo, /if \(!targetAttachment\) \{[\s\S]*?return;/);
  assert.match(flujo, /if \(!extractedDocText\) \{[\s\S]*?return;/);
  assert.doesNotMatch(flujo, /adjuntos\[0\]|extracted\[0\]/, 'ya no toma el primer adjunto que no sea PDF');
});

test('al Verificador va solo el texto del PDF, sin el hilo pegado', () => {
  assert.match(flujo, /const finalDocumentText = extractedDocText;/);
  assert.doesNotMatch(flujo, /HILO DE CORREO ASOCIADO|EMAIL THREAD \(summary\)/);
});
