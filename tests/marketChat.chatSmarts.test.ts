// QA 4-dic (70 conversaciones): reglas generales del chat. Se prueban con frases
// DISTINTAS a las del banco de pruebas para comprobar que no son casos puntuales.
import { assert, assertEquals } from 'jsr:@std/assert';
import {
  normalizarNumerosK, verificarPasos, mencionaPagoAlCamion, rutaEntreEstados,
  millasNoCoinciden, traducirEtiqueta, detentionDeTabla,
} from '../base44/functions/marketChat/chatSmarts.ts';
import { resolveGenericQuote, resolveEquipment, buildRateCheckMarkdown } from '../base44/functions/marketChat/rateEngine.ts';

Deno.test('chat: "1k", "3.5k" y "44k lbs" se leen como miles', () => {
  assertEquals(normalizarNumerosK('orlando > houston 1k miles paying 2.2k'), 'orlando > houston 1000 miles paying 2200');
  assertEquals(normalizarNumerosK('if they offer 3.5K'), 'if they offer 3500');
  assertEquals(normalizarNumerosK('44k lbs'), '44000 lbs');
  assertEquals(normalizarNumerosK('kansas city'), 'kansas city');
});

Deno.test('chat: lo que paga el broker NO es pago al camión; lo que el usuario le paga al camión sí', () => {
  for (const t of ['they payin 275', 'broker paying 2200 all in', 'got miami to atl 1650', 'shipper pays 3 a mile']) {
    assertEquals(mencionaPagoAlCamion(t), false, t);
  }
  for (const t of ['I pay my driver 2.10 a mile', 'le pago al camión 1.90 por milla', 'we pay the carrier 2.25/mi', 'the owner op gets 2.40']) {
    assertEquals(mencionaPagoAlCamion(t), true, t);
  }
});

Deno.test('chat: las cuentas de la IA solo pasan si cada paso es correcto y usa datos conocidos', () => {
  // Combustible: 900 mi ÷ 6.5 mpg × $5.70
  const ok = verificarPasos([
    { a: 900, op: '/', b: 6.5, resultado: 138.46 },
    { a: 138.46, op: '*', b: 5.7, resultado: 789.23 },
  ], [5.7, 6.5, 900]);
  assert(ok.includes(789.23) && ok.includes(789));

  // Detention 5h20m con 2 h libres a $50/h: 20/60 → 5.33 − 2 → 3.33 × 50
  const det = verificarPasos([
    { a: 20, op: '/', b: 60, resultado: 0.333 },
    { a: 5, op: '+', b: 0.333, resultado: 5.333 },
    { a: 5.333, op: '-', b: 2, resultado: 3.333 },
    { a: 3.333, op: '*', b: 50, resultado: 166.67 },
  ], [2, 50, 5, 20]);
  assert(det.includes(166.67));

  // Resultado mal calculado → no se autoriza.
  assertEquals(verificarPasos([{ a: 1800, op: '/', b: 740, resultado: 2.6 }], [1800, 740]).length, 0);
  // Número que no dio nadie (una tarifa de mercado inventada) → no se autoriza.
  assertEquals(verificarPasos([{ a: 3.45, op: '*', b: 500, resultado: 1725 }], [500]).length, 0);
});

Deno.test('chat: ruta entre dos estados sin ciudades', () => {
  assertEquals(rutaEntreEstados('whats the avg rpm for dry van fl to tx this week'), ['FL', 'TX']);
  assertEquals(rutaEntreEstados('reefer rates georgia to florida'), ['GA', 'FL']);
  assertEquals(rutaEntreEstados('promedio de flatbed de FL a GA'), ['FL', 'GA']);
  // Con ciudad no es ruta entre estados.
  assertEquals(rutaEntreEstados('miami fl to tx'), null);
  assertEquals(rutaEntreEstados('miami, fl to dallas tx'), null);
  // "in", "or", "me" en minúsculas son palabras, no estados.
  assertEquals(rutaEntreEstados('send it to me or in a van'), null);
});

Deno.test('chat: una fila de tabla con millas muy distintas no describe el viaje', () => {
  assertEquals(millasNoCoinciden(238, 35), true); // Tampa→Lakeland vs. Miami→Lakeland
  assertEquals(millasNoCoinciden(660, 664), false);
  assertEquals(millasNoCoinciden(13, 25, { pct: 0.2, minMillas: 5 }), true); // el usuario dijo 25 mi
  assertEquals(millasNoCoinciden(13, 25), false); // con millas de mapa, 12 mi no es grave
});

Deno.test('chat: textos de tablas en español se muestran en inglés', () => {
  assertEquals(traducirEtiqueta("53' Dry Van (Promedio Nacional US)", 'en'), "53' Dry Van (US National Average)");
  assertEquals(traducirEtiqueta('2 días gratis incluidos · luego per diem', 'en'), '2 free days included · then per diem');
  assertEquals(traducirEtiqueta('Por contenedor · cotizar', 'en'), 'Per container · quote');
  assertEquals(traducirEtiqueta('$75 · por hora', 'en'), '$75 · per hour');
  assertEquals(traducirEtiqueta('$75 · por hora', 'es'), '$75 · por hora');
});

Deno.test('chat: el detention del chat sale de la tabla de cargos', () => {
  assertEquals(detentionDeTabla([{ concepto: 'Detention', monto: '$56 · por hora' }]), 56);
  assertEquals(detentionDeTabla([{ concepto: 'Hazmat', monto: '$100' }]), null);
});

Deno.test('tarjeta: muestra origen → destino, millas de mapa sin "dato del usuario", y no recomienda menos que el mercado', () => {
  const eq = resolveEquipment('dry_van');
  assert(eq.status === 'ok');
  const out = resolveGenericQuote({
    origenRaw: 'Jacksonville, FL', destinoRaw: 'Charlotte, NC', equipment: eq.equipment,
    millasIdaDeclaradas: 383, millasDelUsuario: false, pagoCamionRpm: null,
    tarifaOfrecida: null, costoPorMillaPropio: 1.75, tarifaObjetivaPropia: 3,
    stateMarketData: [{ state_code: 'US', dry_van: 3.64 }],
  });
  assert(out.kind === 'quote');
  out.calculo.rutaTexto = 'Jacksonville, FL → Charlotte, NC';
  const md = buildRateCheckMarkdown(out.calculo, 'en');
  assert(md.includes('Jacksonville, FL → Charlotte, NC'));
  assert(!md.includes('user-provided'));
  const objetivo = Math.round(out.calculo.objetivo);
  assert(md.includes(`$${objetivo.toLocaleString('en-US')}`));
  // "Apunta a mínimo" nunca es menor que el objetivo de mercado.
  const reco = md.split('\n').find((l) => l.startsWith('Aim for at least')) || '';
  const total = Number((reco.match(/\(\$([\d,]+) total\)/) || [])[1]?.replace(/,/g, ''));
  assert(total >= objetivo, reco);
});

Deno.test('tarjeta: la oferta también se muestra por milla', () => {
  const eq = resolveEquipment('dry_van');
  assert(eq.status === 'ok');
  const out = resolveGenericQuote({
    origenRaw: 'Lakeland, FL', destinoRaw: 'Savannah, GA', equipment: eq.equipment,
    millasIdaDeclaradas: 330, millasDelUsuario: false, pagoCamionRpm: null,
    tarifaOfrecida: 1800, costoPorMillaPropio: 1.75, tarifaObjetivaPropia: 3,
  });
  assert(out.kind === 'quote');
  assert(buildRateCheckMarkdown(out.calculo, 'en').includes('= $5.45/mi over 330 mi'));
});
