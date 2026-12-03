// PM-02: modo conducción en el chat.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { textoParaLeer, vozIdioma } from '../src/lib/speakText.js';
import { DEFAULT_PREFS } from '../src/lib/userPreferences.js';

test('la voz no lee formato, enlaces ni emojis', () => {
  assert.equal(textoParaLeer('**Tarifa:** $2.50/mi 🚚 ver [mapa](https://x.com) https://y.com'), 'Tarifa: $2.50/mi ver mapa');
  assert.equal(textoParaLeer('## Ruta\n- Miami\n- Tampa'), 'Ruta - Miami - Tampa');
});

test('idioma de la voz según la app', () => {
  assert.equal(vozIdioma('es'), 'es-US');
  assert.equal(vozIdioma('en'), 'en-US');
});

test('el modo conducción viene apagado', () => {
  assert.equal(DEFAULT_PREFS.accesibilidad.modo_conduccion, false);
});

test('el chat lee solo con el modo activo y se calla al enviar o empezar otra consulta', () => {
  const src = readFileSync(new URL('../src/pages/MarketChat.jsx', import.meta.url), 'utf8');
  assert.match(src, /if \(conduccionRef\.current\) leer\(assistantMsgs\.map\(\(m\) => m\.content\)/);
  assert.match(src, /voz\.cancel\(\);[^\n]*\r?\n\s*callar\(\);/);
  assert.match(src, /const startNew = async \(\) => \{\r?\n\s*callar\(\);/);
});
