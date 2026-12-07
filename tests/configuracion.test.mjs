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
  assert.match(css, /html \.tarjeta-revelar\.tarjeta-visible/);
  assert.match(leer('../src/lib/useCardReveal.js'), /IntersectionObserver/);
  assert.match(leer('../src/lib/ThemeContext.jsx'), /flushSync/);
  assert.match(leer('../src/theme/trucky-tokens.css'), /border-width: 1\.5px;/);
});

test('ajuste 3-dic: luna/sol en la esquina, sin sección Tema y sin depender de Windows', () => {
  assert.match(leer('../src/components/Layout.jsx'), /<ThemeToggle \/>/);
  assert.doesNotMatch(leer('../src/pages/settings/settingsSections.js'), /id: 'tema'/);
  assert.doesNotMatch(leer('../src/index.css'), /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(leer('../src/main.jsx'), /reducedMotion=\{reducir \? 'always' : 'never'\}/);
  assert.doesNotMatch(leer('../src/pages/settings/sections/AccessibilitySection.jsx'), /ticker/);
});

test('G1/G2: correos conectados y plantillas con nombre, cuenta y variables', () => {
  assert.match(leer('../src/pages/settings/settingsSections.js'), /id: 'correos'/);
  const t = leer('../src/pages/settings/sections/TemplatesSection.jsx');
  assert.match(t, /Nombre de la plantilla/);
  assert.match(t, /cuenta_envio/);
  assert.match(t, /\{\{\$\{v\.id\}\}\}/);
  const chat = leer('../src/pages/MarketChat.jsx');
  assert.match(chat, /\^From:/);
  assert.match(chat, /cuenta: cuentaPlantilla/);
});

test('ajuste 3-dic: cada petición sale como mensaje aparte', () => {
  assert.match(leer('../src/pages/MarketChat.jsx'), /\.\.\.newMessages, \.\.\.assistantMsgs/);
});

test('ajuste 3-dic (2): Quitar animaciones, módulos con movimiento y chat quieto', () => {
  const acc = leer('../src/pages/settings/sections/AccessibilitySection.jsx');
  assert.match(acc, /'Quitar animaciones'/);
  assert.match(acc, /'Quita el movimiento de las tarjetas\.'/);
  const layout = leer('../src/components/Layout.jsx');
  assert.match(layout, /key=\{location\.pathname\}/);
  assert.match(layout, /'data-sin-animacion': ''/);
  assert.match(leer('../src/pages/settings/Settings.jsx'), /key=\{current\.id\} data-pagina/);
  assert.match(leer('../src/lib/useCardReveal.js'), /closest\('\[data-sin-animacion\]'\)/);
});

test('QA 7-dic: Emails anima al aparecer pero no con el cursor; el chat queda quieto', () => {
  const layout = leer('../src/components/Layout.jsx');
  assert.match(layout, /isChat \? \{ 'data-sin-animacion': '' \}/);
  assert.match(layout, /isEmails \? \{ 'data-sin-hover': '' \}/);
  assert.match(leer('../src/index.css'), /\[data-sin-hover\] \.tarjeta-revelar\.tarjeta-visible:hover \{\s*transform: none;/);
});

test('QA 7-dic: efecto de vidrio solo en el Dashboard, con luces de fondo', () => {
  const css = leer('../src/index.css');
  assert.match(css, /html\.dark \[data-dashboard\] :is\(\.t-surface, \.t-surface-card\) \{[\s\S]*?backdrop-filter: blur\(20px\)/);
  assert.match(css, /html\.dark \[data-dashboard\] \{\s*background-image:/);
  // Fuera del Dashboard no hay vidrio.
  assert.doesNotMatch(css, /html\.dark \.t-surface,/);
  assert.match(leer('../src/components/Layout.jsx'), /isDashboard \? \{ 'data-dashboard': '' \}/);
});

test('QA 7-dic: botón Cambiar cuenta con texto fijo y confirmación "Sí, confirmar"', () => {
  const emails = leer('../src/pages/Emails.jsx');
  assert.doesNotMatch(emails, /Cambiando…/);
  assert.match(emails, /confirmText=\{isEs \? 'Sí, confirmar' : 'Yes, confirm'\}/);
});

test('QA 7-dic: Emails deja cambiar la cuenta de Gmail (quita la actual y conecta otra)', () => {
  const emails = leer('../src/pages/Emails.jsx');
  assert.match(emails, /'Cambiar cuenta'/);
  // Primero se conecta la nueva y después se quita la anterior.
  assert.match(emails, /await conectarGmail\(activeProfileId, ''\)[\s\S]*?await hacerPrincipalGmail\(activeProfileId, nueva\.email\)[\s\S]*?await desconectarGmail\(activeProfileId, anterior\)/);
  assert.doesNotMatch(emails, /cuentasGmail/);
});

test('QA 2-dic: Gmail vencido muestra Reconectar', () => {
  assert.match(leer('../src/pages/Emails.jsx'), /Reconectar Gmail/);
  assert.match(leer('../src/pages/MarketChat.jsx'), /'Reconectar Gmail'/);
  assert.match(leer('../src/lib/googleAuthHelper.js'), /export async function gmailVencido/);
});
