// QA 7-dic: ventanas emergentes a pantalla completa y avisos que se limpian al borrar.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getOperationalAlerts } from '../src/lib/operationalAlerts.js';

const leer = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('la animación de entrada no se queda puesta (las ventanas cubren toda la pantalla)', () => {
  assert.match(leer('../src/index.css'), /\.pagina-entrar \{ animation: trucky-pagina-entrar [^;]*backwards; \}/);
  // Sin pedirle el estilo al navegador antes de animar (eso apagaba las animaciones).
  const reveal = leer('../src/lib/useCardReveal.js');
  assert.match(reveal, /if \(el\.closest\('\.fixed'\)\) return;/);
  assert.doesNotMatch(reveal, /getComputedStyle/);
});

test('al borrar en cualquier módulo se limpian sus avisos y se actualizan las notificaciones', () => {
  for (const [pagina, entidad] of [['Loads', 'Load'], ['Fleet', 'Truck'], ['Drivers', 'Driver'], ['Brokers', 'Broker']]) {
    assert.match(leer(`../src/pages/${pagina}.jsx`), new RegExp(`limpiarAvisosDe\\('${entidad}'`), pagina);
  }
  assert.match(leer('../src/lib/notificationCleanup.js'), /new CustomEvent\('notifications-updated'\)/);
  assert.match(leer('../src/pages/Notifications.jsx'), /addEventListener\('notifications-updated', recargar\)/);
});

test('un aviso de una carga que ya no existe no se muestra', () => {
  const prefs = undefined;
  const aviso = { id: 'n1', titulo: 'Carga atrasada', mensaje: 'x', tipo: 'general', prioridad: 'alta', referencia_tipo: 'Load', referencia_id: 'L1' };
  const conCarga = getOperationalAlerts({ loads: [{ id: 'L1', estado: 'entregado' }], notifications: [aviso], prefs });
  const sinCarga = getOperationalAlerts({ loads: [], notifications: [aviso], prefs });
  assert.ok(conCarga.some((a) => a.id.includes('n1')));
  assert.ok(!sinCarga.some((a) => a.id.includes('n1')));
});
