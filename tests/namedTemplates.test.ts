// G1–G3 (plan 3-dic): plantillas con nombre y variables, y varias cuentas de Gmail.
import { assertEquals, assert } from 'jsr:@std/assert@1';
import { variablesDe, llenarVariables, buscarPlantillaPorNombre, preguntaPorFaltantes, valorUnicoDelMensaje } from '../base44/shared/namedTemplates.ts';
import { elegirCuenta, correoValido } from '../base44/shared/gmailTokens.ts';

const plantillas = [
  { nombre: 'dispatcher', asunto: '{{origen}} to {{destino}}', cuerpo: 'Hello Team, rate {{tarifa}} for {{origen}}.' },
  { nombre: 'Seguimiento semanal', asunto: '', cuerpo: 'Hi' },
];

Deno.test('variables de la plantilla, sin repetir', () => {
  assertEquals(variablesDe(plantillas[0].asunto, plantillas[0].cuerpo), ['origen', 'destino', 'tarifa']);
});

Deno.test('llena las variables conocidas y deja las demás', () => {
  assertEquals(llenarVariables('A {{origen}} B {{tarifa}}', { origen: 'Miami, FL' }), 'A Miami, FL B {{tarifa}}');
});

Deno.test('encuentra la plantilla por su nombre', () => {
  assertEquals(buscarPlantillaPorNombre(plantillas, 'mándame la plantilla dispatcher')?.nombre, 'dispatcher');
  assertEquals(buscarPlantillaPorNombre(plantillas, 'usa la plantilla seguimiento semanal')?.nombre, 'Seguimiento semanal');
  assertEquals(buscarPlantillaPorNombre(plantillas, 'cuánto paga un dispatcher en Miami'), null);
});

Deno.test('"pon el valor 300" sigue la plantilla que se estaba llenando', () => {
  const historial = [
    { role: 'user', content: 'mándame la plantilla dispatcher' },
    { role: 'assistant', content: preguntaPorFaltantes('dispatcher', ['tarifa'], 'es') },
    { role: 'user', content: 'pon el valor 300' },
  ];
  assertEquals(buscarPlantillaPorNombre(plantillas, 'pon el valor 300', historial)?.nombre, 'dispatcher');
  assertEquals(valorUnicoDelMensaje('pon el valor 300'), '300');
  assertEquals(valorUnicoDelMensaje('entre 300 y 400'), null);
  assert(!/\d/.test(preguntaPorFaltantes('dispatcher', ['tarifa', 'fecha_recogida'], 'es')));
});

Deno.test('G1: la cuenta principal, o la pedida', () => {
  const cuentas = [
    { gmail_email: 'a@gmail.com', principal: false, conectado_en: '2026-12-01' },
    { gmail_email: 'b@gmail.com', principal: true, conectado_en: '2026-12-02' },
  ];
  assertEquals(elegirCuenta(cuentas)?.gmail_email, 'b@gmail.com');
  assertEquals(elegirCuenta(cuentas, 'A@gmail.com')?.gmail_email, 'a@gmail.com');
  assertEquals(elegirCuenta(cuentas, 'c@gmail.com'), null);
  assertEquals(elegirCuenta([{ gmail_email: 'x@y.com', conectado_en: '2' }, { gmail_email: 'z@y.com', conectado_en: '1' }])?.gmail_email, 'z@y.com');
  assertEquals(correoValido('no es correo'), null);
});

Deno.test('G3: el chat usa la plantilla por nombre con bloqueo de cifras', async () => {
  const entry = await Deno.readTextFile(new URL('../base44/functions/marketChat/entry.ts', import.meta.url));
  assert(entry.includes('buscarPlantillaPorNombre(customTemplates, ultimoMsg, cappedMessages)'));
  assert(entry.includes('conFronteraVerificada(correoPlantilla, permitidasPlantilla)'));
});
