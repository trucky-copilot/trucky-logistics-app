// Plan 3-dic, bloque de configuración y accesibilidad (C1–C8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describirEquipo } from '../src/lib/deviceInfo.js';
import { validarFoto, FOTO_MAX_BYTES } from '../src/lib/profilePhoto.js';
import { TEXT_SIZES } from '../src/lib/userPreferences.js';

const leer = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('C4: el tamaño de texto es un factor, no el tamaño de toda la app', () => {
  assert.deepEqual(TEXT_SIZES, { normal: 1, grande: 1.125, muy_grande: 1.25 });
  assert.match(leer('../src/lib/userPreferences.js'), /setProperty\('--trucky-text-scale'/);
  assert.match(leer('../tailwind.config.js'), /calc\(0\.875rem \* var\(--trucky-text-scale, 1\)\)/);
});

test('C2: el selector de idioma ya no está en la barra lateral', () => {
  assert.doesNotMatch(leer('../src/components/Layout.jsx'), /ToggleGroupItem value="es"/);
});

test('C7: no existe la sección Mis costos y cargos', () => {
  const s = leer('../src/pages/settings/settingsSections.js');
  assert.doesNotMatch(s, /id: 'costos'/);
  assert.doesNotMatch(leer('../src/pages/settings/Settings.jsx'), /CostsSection/);
});

test('C8: dispositivos y seguridad en vista previa', () => {
  const s = leer('../src/pages/settings/settingsSections.js');
  assert.match(s, /icon: MonitorSmartphone, status: 'preview'/);
  assert.match(s, /icon: KeyRound, status: 'preview'/);
  assert.equal(describirEquipo('Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537 Edg/120').texto, 'Edge en Windows');
  assert.equal(describirEquipo('Mozilla/5.0 (iPhone; CPU iPhone OS 17) Version/17 Mobile Safari/604', 'en').texto, 'Safari on iPhone');
});

test('C6: foto de perfil válida', () => {
  assert.equal(validarFoto({ type: 'image/png', size: 1000 }), null);
  assert.equal(validarFoto({ type: 'application/pdf', size: 1000 }), 'tipo');
  assert.equal(validarFoto({ type: 'image/jpeg', size: FOTO_MAX_BYTES + 1 }), 'tamano');
});

test('C1/C3/C5: tema en círculo, tarjetas animadas y contraste de 2 px', () => {
  assert.match(leer('../src/lib/ThemeContext.jsx'), /startViewTransition/);
  const css = leer('../src/index.css');
  assert.match(css, /@keyframes trucky-card-in/);
  assert.match(leer('../src/theme/trucky-tokens.css'), /html\.high-contrast \.border \{ border-width: 2px; \}/);
});
