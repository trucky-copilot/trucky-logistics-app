// E5/E9/E10 (plan 3-dic): varias peticiones en un mensaje, y el bloqueo de cifras
// en todos los caminos nuevos.
import { assertEquals, assert } from 'jsr:@std/assert@1';
import { unirRespuestas, subPeticionesValidas } from '../base44/functions/marketChat/multiRequest.ts';

Deno.test('une las respuestas en orden y deja el semáforo en la primera con cálculo', () => {
  const out = unirRespuestas([
    { content: 'Detention es el cobro por espera.' },
    { content: 'Cotización Miami a Tampa', structuredData: { intent: 'rate_check', calculo: { piso: 1 } } },
    { content: '' },
  ]);
  assertEquals(out.content, 'Detention es el cobro por espera.\n\n---\n\nCotización Miami a Tampa');
  assertEquals(out.structuredData.intent, 'rate_check');
  assertEquals(out.contenidoAdicional, 'Detention es el cobro por espera.');
  assertEquals(out.partes.length, 2);
  assertEquals(out.partes[1].structuredData.intent, 'rate_check');
});

Deno.test('sin cálculo no hay semáforo', () => {
  const out = unirRespuestas([{ content: 'a' }, { content: 'b' }]);
  assertEquals(out.structuredData, undefined);
  assertEquals(out.content, 'a\n\n---\n\nb');
});

Deno.test('máximo 3 peticiones y sin vacías', () => {
  assertEquals(subPeticionesValidas(['x', ' ', 'y', 'z', 'w']), ['x', 'y', 'z']);
  assertEquals(subPeticionesValidas(null), []);
});

const entry = await Deno.readTextFile(new URL('../base44/functions/marketChat/entry.ts', import.meta.url));

Deno.test('cada petición se responde por el camino normal, sin dividir otra vez', () => {
  assert(entry.includes("await procesar([...historialPrevio, { role: 'user', content: sub }], false)"));
  // QA 7-dic: tampoco se divide una tarifa promedio que nombra estados (se responde de una vez).
  // QA 7-dic (2ª ronda): sí se divide si además pide otra cosa (una ruta y un promedio).
  assert(entry.includes('const subPeticiones = permitirDivision && (!promedioConEstados || mezclaConsultas) ? subsDeLaIA : [];'));
});

Deno.test('E9: el correo pasa por el bloqueo de cifras', () => {
  assert(entry.includes('respuesta = conFronteraVerificada(respuesta, permitidasCorreo);'));
});

Deno.test('E3: la instrucción ya no dice que toda ciudad es ruta', () => {
  assert(!entry.includes('Asume rate_check siempre que veas ciudades'));
  assert(entry.includes('esRutaExplicita(ultimoMsg, raw.origen, raw.destino) === false'));
});
