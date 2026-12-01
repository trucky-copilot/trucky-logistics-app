// PM-01: dictado por voz en el chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { voiceLang, joinDictation } from '../src/lib/voiceText.js';

test('idioma del dictado según la app', () => {
  assert.equal(voiceLang('es'), 'es-US');
  assert.equal(voiceLang('en'), 'en-US');
});

test('lo dictado se suma a lo que ya estaba escrito', () => {
  assert.equal(joinDictation('', 'Miami a Tampa ', ''), 'Miami a Tampa');
  assert.equal(joinDictation('Hola,', 'cuánto pagan ', 'de Miami'), 'Hola, cuánto pagan de Miami');
});

test('el chat tiene el botón de voz y sigue enviando por el mismo camino', () => {
  const src = readFileSync(new URL('../src/pages/MarketChat.jsx', import.meta.url), 'utf8');
  assert.match(src, /useVoiceInput\(\{ locale, onText: setInput \}\)/);
  assert.match(src, /voz\.supported &&/);
  assert.match(src, /if \(voz\.listening\) voz\.stop\(\);/);
});
