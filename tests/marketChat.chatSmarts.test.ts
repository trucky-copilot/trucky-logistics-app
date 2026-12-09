// QA 4-dic (70 conversaciones): reglas generales del chat. Se prueban con frases
// DISTINTAS a las del banco de pruebas para comprobar que no son casos puntuales.
import { assert, assertEquals } from 'jsr:@std/assert';
import {
  normalizarNumerosK, verificarPasos, mencionaPagoAlCamion, rutaEntreEstados,
  traducirEtiqueta, detentionDeTabla, difiereDemasiado, terminalesDelMensaje,
  millasConUnidad, montoUnicoSinUnidad, totalYTarifaPorMilla, preguntaSiSigueValiendo,
} from '../base44/functions/marketChat/chatSmarts.ts';
import { resolveGenericQuote, resolveDrayageQuote, resolveEquipment, buildRateCheckMarkdown } from '../base44/functions/marketChat/rateEngine.ts';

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

Deno.test('tarifas fijas: una ruta corta de la tabla del admin conserva su precio y sus millas', () => {
  const eq = resolveEquipment('dry_van');
  assert(eq.status === 'ok');
  // Aunque el usuario o Google Maps digan otras millas, manda la tabla de distancias cortas.
  for (const millas of [25, 13, 40]) {
    const out = resolveGenericQuote({
      origenRaw: 'Doral, FL', destinoRaw: 'Hialeah, FL', equipment: eq.equipment,
      millasIdaDeclaradas: millas, millasDelUsuario: true, pagoCamionRpm: null,
      tarifaOfrecida: 275, costoPorMillaPropio: 1.75, tarifaObjetivaPropia: 3,
    });
    assert(out.kind === 'quote');
    assertEquals(out.calculo.fuenteMillas, 'tabla', `millas ${millas}`);
  }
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

Deno.test('tarjeta: muestra origen → destino y las millas de mapa sin "dato del usuario"; la recomendación sigue siendo tu objetivo', () => {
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
  // "Apunta a mínimo" = tu tarifa objetivo × millas (lógica de siempre).
  assert(md.includes('Aim for at least **$3.00/mi ($1,149 total)**'));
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

Deno.test('millas: plan B del 85% (contra el número menor) cuando la fila de la tabla no es el viaje', () => {
  assertEquals(difiereDemasiado(238, 35), true);   // Tampa→Lakeland: la fila mide desde Miami
  assertEquals(difiereDemasiado(4, 27), true);     // FIT→Miami: la fila mide desde el puerto de Miami
  assertEquals(difiereDemasiado(246, 41), true);   // Port Tampa Bay→Palmetto
  assertEquals(difiereDemasiado(13, 10), false);   // Doral→Hialeah: diferencia normal
  assertEquals(difiereDemasiado(4, 9), false);     // POMTOC→Miami: menos de 10 mi de diferencia
  assertEquals(difiereDemasiado(45, 25), false);   // PET→33186: 80%, manda la tabla
  assertEquals(difiereDemasiado(238, 232), false);
  assertEquals(difiereDemasiado(null, 35), false);
});

Deno.test('terminales: el origen o destino lleva siempre el nombre fijo de la terminal', () => {
  assertEquals(terminalesDelMensaje('South Florida Contain a Fort Myers contenedor 20'), { origen: 'Miami SFCT, FL', destino: null });
  assertEquals(terminalesDelMensaje('FIT Terminal a Miami contenedor heavy').origen, 'Fort Lauderdale FIT, FL');
  assertEquals(terminalesDelMensaje('PET a 33186 Miami contenedor 20').origen, 'Fort Lauderdale PET, FL');
  assertEquals(terminalesDelMensaje('Port Tampa Bay M669 a Palmetto contenedor 20').origen, 'Tampa M669, FL');
  assertEquals(terminalesDelMensaje('NS Rossville a Stuttgart Arkanasas').origen, 'Rossville, TN');
  assertEquals(terminalesDelMensaje('from doral to POMTOC 40').destino, 'Miami POMTOC, FL');
  // "fit" y "pet" en minúscula son palabras comunes, no terminales.
  assertEquals(terminalesDelMensaje('will a 53 van fit 26 pallets to tampa'), { origen: null, destino: null });
  assertEquals(terminalesDelMensaje('Coppell a Irving contenedor 20'), { origen: null, destino: null });
});

Deno.test('contenedor: si la tabla del estado no tiene ese tamaño, solo se dice eso', () => {
  // Texas solo tiene 20' y 40' en la tabla del administrador.
  const tx45 = resolveDrayageQuote({ origenRaw: 'Coppell, TX', destinoRaw: 'Irving, TX', tamano: '45', millasIdaDeclaradas: 15, pagoCamionRpm: null, tarifaOfrecida: null });
  assertEquals(tx45.kind, 'tamano_no_disponible');
  const txHeavy = resolveDrayageQuote({ origenRaw: 'Coppell, TX', destinoRaw: 'Irving, TX', tamano: '20_heavy', millasIdaDeclaradas: 15, pagoCamionRpm: null, tarifaOfrecida: null });
  assertEquals(txHeavy.kind, 'tamano_no_disponible');
  // Texas 20' y 40', y Florida en sus cuatro tamaños, siguen cotizando con la tabla.
  assertEquals(resolveDrayageQuote({ origenRaw: 'Coppell, TX', destinoRaw: 'Irving, TX', tamano: '40', millasIdaDeclaradas: 15, pagoCamionRpm: null, tarifaOfrecida: null }).kind, 'quote');
  assertEquals(resolveDrayageQuote({ origenRaw: 'Doral, FL', destinoRaw: 'Fort Lauderdale, FL', tamano: '20_heavy', millasIdaDeclaradas: 25, pagoCamionRpm: null, tarifaOfrecida: null }).kind, 'quote');
});

Deno.test('drayage: Tampa→Lakeland usa las millas de Google Maps y la tarifa fija de esa distancia', () => {
  const out = resolveDrayageQuote({
    origenRaw: 'Tampa, FL', destinoRaw: 'Lakeland, FL', tamano: '20',
    millasIdaDeclaradas: 35, millasDelUsuario: false, pagoCamionRpm: null, tarifaOfrecida: null,
  });
  assert(out.kind === 'quote');
  assertEquals(out.calculo.millasIda, 35);
});

Deno.test('drayage: si Google Maps coincide con la tabla, manda la fila de la tabla (precio y millas)', () => {
  const out = resolveDrayageQuote({
    origenRaw: 'Miami, FL', destinoRaw: 'Lakeland, FL', tamano: '20',
    millasIdaDeclaradas: 232, millasDelUsuario: false, pagoCamionRpm: null, tarifaOfrecida: null,
  });
  assert(out.kind === 'quote');
  assertEquals(out.calculo.millasIda, 238);
  assertEquals(out.calculo.fuenteMillas, 'tabla');
});

Deno.test('oferta: con un total y una tarifa por milla en el mismo mensaje, Trucky pregunta en vez de adivinar', () => {
  const entry = Deno.readTextFileSync(new URL('../base44/functions/marketChat/entry.ts', import.meta.url)).replace(/\r\n/g, '\n');
  assert(/if \(totalEnMensaje && rpmEnMensaje != null\) \{\s*return preguntarTotalORpm\(/.test(entry));
  assert(/const preguntarTotalORpm = [\s\S]*?¿qué quieres saber\?[\s\S]*?return Response\.json/.test(entry));
});

Deno.test('puertos: "Port" a secas es el puerto principal del estado del otro punto', async () => {
  const { puertoSinNombre } = await import('../base44/functions/marketChat/chatSmarts.ts');
  assertEquals(puertoSinNombre('Port, FL', 'Sandersville, GA'), 'Garden City, GA');
  assertEquals(puertoSinNombre('Port, GA', 'Sandersville, GA'), 'Garden City, GA');
  assertEquals(puertoSinNombre('Puerto', 'Newton, AL'), 'Mobile, AL');
  assertEquals(puertoSinNombre('Port', 'Stuart, FL'), 'Fort Lauderdale PET, FL');
  assertEquals(puertoSinNombre('Port Everglades, FL', 'Stuart, FL'), null); // ya tiene nombre
  assertEquals(puertoSinNombre('Portland, OR', 'Seattle, WA'), null);
});

Deno.test('terminales: Google Maps mide desde la terminal que nombró el usuario', async () => {
  const { lugarParaMapa } = await import('../base44/functions/marketChat/chatSmarts.ts');
  assert(lugarParaMapa('Rossville, TN', 'NS Rossville a Stuttgart Arkanasas contenedor 20').includes('Rossville Intermodal'));
  assert(lugarParaMapa('Alliance, TX', 'BNSF - Alliance T926 a Norman Oklahoma contenedor 45').includes('BNSF Alliance'));
  assert(lugarParaMapa('El Paso, TX', 'BNSF - El Paso S390 a Artesia Nuevo Mexico').includes('El Paso Intermodal'));
  assert(lugarParaMapa('Mobile, AL', 'APM Terminals - Port Mobile a Newton Alabama').includes('APM Terminals'));
  assert(lugarParaMapa('New Orleans, LA', 'Port NOL a Rayne Luisiana contenedor 40').includes('Port of New Orleans'));
  // Ciudades normales no cambian, aunque se llamen igual que una terminal.
  assertEquals(lugarParaMapa('Mobile, AL', 'atlanta to mobile al dry van'), 'Mobile, AL');
  assertEquals(lugarParaMapa('Norman, OK', 'BNSF - Alliance T926 a Norman Oklahoma'), 'Norman, OK');
});

Deno.test('tarifa promedio: mandan los estados que el usuario nombró en su mensaje', async () => {
  const { estadosDelMensaje } = await import('../base44/functions/marketChat/chatSmarts.ts');
  assertEquals(estadosDelMensaje('tarifa promedio de AL'), ['AL']);
  assertEquals(estadosDelMensaje('tarifa promedio de AL dryvan'), ['AL']);
  assertEquals(estadosDelMensaje('Tarifa promedio de Florida y GA'), ['FL', 'GA']);
  assertEquals(estadosDelMensaje('average reefer rate in texas and new mexico'), ['TX', 'NM']);
  // "al", "la", "de", "va" en minúscula son palabras del español, no estados.
  assertEquals(estadosDelMensaje('dame la tarifa promedio al dia de hoy, va?'), []);
  // Ciudades con nombre de estado no son el estado.
  assertEquals(estadosDelMensaje('Florida City to Virginia Beach'), []);
});

Deno.test('equipo: herencia inteligente (decide la IA, el código solo revisa) y pregunta natural', () => {
  const entry = Deno.readTextFileSync(new URL('../base44/functions/marketChat/entry.ts', import.meta.url)).replace(/\r\n/g, '\n');
  // La IA decide según el contexto; nunca de las opciones de una pregunta de TruckyAI.
  assert(entry.includes('HERENCIA INTELIGENTE'));
  assert(entry.includes('NUNCA tomes el equipo de las preguntas u opciones que escribió TruckyAI'));
  // El código solo acepta un equipo heredado si lo escribió el usuario.
  assert(/m\.role === 'user' && extraerEquipoDeTexto\(String\(m\.content \|\| ''\)\.toLowerCase\(\)\) === raw\.equipo\);\s*if \(!dichoPorElUsuario\) raw\.equipo = 'unknown';/.test(entry));
  // En tarifas promedio no hay contenedor.
  assert(entry.includes("else if (esConsultaPromedio && raw.equipo === 'drayage') raw.equipo = 'unknown';"));
  // Ya no hay herencia fija por condiciones.
  assert(!entry.includes('function extraerEquipoDelHistorial'));
  // Pregunta natural con el lugar.
  assert(entry.includes('Disculpa, para darte la tarifa de **${lugares}** necesito el equipo. Tenemos: dry van, reefer y flatbed.'));
  assert(entry.includes('(!promedioConEstados || mezclaConsultas) ? subsDeLaIA : []'));
});

Deno.test('tarifa promedio: "y en flatbed?" sigue la consulta anterior (no es una ruta) y solo se muestran las tarifas', () => {
  const entry = Deno.readTextFileSync(new URL('../base44/functions/marketChat/entry.ts', import.meta.url)).replace(/\r\n/g, '\n');
  // Seguimiento corto de una tarifa de referencia: misma consulta, mismos lugares.
  assert(/const eraPromedio = \/tarifas\? de referencia\|reference rates\?\/i\.test\(respuestaAnterior\);/.test(entry));
  assert(entry.includes('estadosDelMensajeActual.length > 0 ? estadosDelMensajeActual : estadosDeLaRespuestaAnterior'));
  // Si el mensaje nombra un lugar ("de miami a tampa"), es una consulta nueva, no un seguimiento.
  assert(/&& estadosDelMensaje\(ultimoMsg\)\.length === 0 && !nombraUnLugar;/.test(entry));
  // Ya no se agrega la frase de plantilla después de las tarifas.
  assert(!entry.includes('¿Era eso lo que buscabas'));
  // En rutas la pregunta ofrece solo dry van, reefer y flatbed.
  assert(entry.includes('? Tenemos: dry van, reefer y flatbed.`'));
  assert(!entry.includes('step deck, drayage o power only.`'));
  // "reffer" se entiende como reefer.
  assert(entry.includes('reefer|refeer|reffer|refer|rifer'));
});

Deno.test('equipo: una ruta escrita sin equipo se pregunta; los seguimientos heredan', () => {
  const entry = Deno.readTextFileSync(new URL('../base44/functions/marketChat/entry.ts', import.meta.url)).replace(/\r\n/g, '\n');
  // "de miami a tampa" sin equipo: aunque la IA quiera heredar, se pregunta.
  assert(/else if \(!esConsultaPromedio && raw\.origen && raw\.destino[\s\S]*?if \(nombraLaRuta\) raw\.equipo = 'unknown';/.test(entry));
  // Si el mensaje trae el equipo ("¿y flatbed?"), manda ese equipo.
  assert(/if \(equipoEnUltimoMensaje\) \{\s*raw\.equipo = equipoEnUltimoMensaje;/.test(entry));
  // La pregunta de rutas ofrece dry van, reefer y flatbed.
  assert(entry.includes('? Tenemos: dry van, reefer y flatbed.`'));
});

Deno.test('pruebas de dispatchers 7-dic: reglas generales', async () => {
  const m = await import('../base44/functions/marketChat/chatSmarts.ts');
  // B6: la tarjeta de cargos solo muestra los que el usuario nombró.
  assertEquals(m.cargoMencionado('how much tonu should i ask', 'detention'), false);
  assertEquals(m.cargoMencionado('how much tonu should i ask', 'tonu'), true);
  assertEquals(m.cargoMencionado('dtn not mentioned on rc', 'detention'), true);
  // A8: equipos sin tarifas.
  assertEquals(m.equipoSinTarifas('doral to hialeah 25mi they payin 275 is that ok for a box truck'), 'box truck');
  assertEquals(m.equipoSinTarifas('miami to tampa dry van'), null);
  // D5 / H4: preguntas operativas con ruta.
  assertEquals(m.esConsultaOperativa("overweight 40' 47k lbs cargo, tri axle needed? miami to medley"), true);
  assertEquals(m.esConsultaOperativa('driver wants home time fri, can i fit miami-atl-miami by thurs'), true);
  assertEquals(m.esConsultaOperativa('miami to tampa reefer 1500 overweight'), false); // dato de una cotización
  assertEquals(m.esConsultaOperativa('miami to tampa dry van'), false);
  // J9: corrección de la misma carga.
  assertEquals(m.preguntaSiSigueValiendo('wait sorry its reefer not dry and pu is sat not tmrw, still worth it?'), true);
  assertEquals(m.preguntaSiSigueValiendo('miami to tampa dry van 1500'), false);
});

Deno.test('pruebas de dispatchers 7-dic: cambios en el chat', () => {
  const entry = Deno.readTextFileSync(new URL('../base44/functions/marketChat/entry.ts', import.meta.url)).replace(/\r\n/g, '\n');
  assert(entry.includes('conFronteraVerificada(pregunta, new Set([1, 2]))'));                    // A7
  assert(/Number\(raw\.millas_ida\) === Number\(raw\.tarifa_ofrecida\)\) \{\s*raw\.millas_ida = null;/.test(entry)); // A5
  assert(entry.includes('COMPARACIONES CON LOS COSTOS'));                                          // A3 / C3
  assert(entry.includes('GLOSARIO DE DRAYAGE'));                                                   // D2 / D6
  assert(entry.includes('PESOS LEGALES'));                                                         // E5
  assert(entry.includes('UNA SOLA IDEA'));                                                         // G6
  assert(entry.includes('const r = await respuestaGeneralDeRespaldo(cappedMessages);'));          // F1
  assert(entry.includes('Ese cargo no tiene un valor en dólares en la tabla de tarifas.'));       // D3
});

// ── QA 7-dic (2ª ronda de pruebas de dispatchers) ─────────────────────────────
Deno.test('2ª ronda: verificarPasos acepta pasos en desorden, % y semanas por mes', () => {
  // combustible: 900 / 6.5 = 138.46 gal; 138.46 × 3.80 = 526.15; 2400 − 526.15 = 1873.85 (en desorden)
  const r = verificarPasos([
    { a: 2400, op: '-', b: 526.15, resultado: 1873.85 },
    { a: 138.46, op: '×', b: 3.8, resultado: 526.15 },
    { a: 900, op: '/', b: 6.5, resultado: 138.46 },
  ], [2400, 900, 3.8, 6.5]);
  assert(r.some((n) => Math.abs(n - 1873.85) < 0.02));
  assert(verificarPasos([{ a: 3200, op: '*', b: 0.1, resultado: 320 }], [10, 3200]).includes(320));
  assert(verificarPasos([{ a: 5750, op: 'x', b: 4.33, resultado: 24897.5 }, { a: 2500, op: '*', b: 2.3, resultado: 5750 }], [2500, 2.3]).some((n) => Math.round(n) === 24898));
  // una tarifa inventada sigue sin pasar
  assertEquals(verificarPasos([{ a: 3.5, op: '*', b: 700, resultado: 2450 }], [700]), []);
});

Deno.test('2ª ronda: millas con unidad; un número suelto con la ruta es la oferta', () => {
  assertEquals(millasConUnidad('Dallas a Houston dry van 900', 900), false);
  assertEquals(millasConUnidad('Dallas a Houston 240 millas dry van 900', 240), true);
  assertEquals(millasConUnidad('son 650 mi', 650), true);
  assertEquals(millasConUnidad('$1,600 pero tengo 120 millas vacías hasta el pickup', 120), false);
  assertEquals(montoUnicoSinUnidad('Dallas a Houston dry van 900'), 900);
  assertEquals(montoUnicoSinUnidad('Atlanta GA a Orlando FL $1,350'), 1350);
  assertEquals(montoUnicoSinUnidad('Reefer Fresno CA a Seattle WA 4.2k'), 4200);
  assertEquals(montoUnicoSinUnidad('$1,800 por 650 millas'), 1800);
  assertEquals(montoUnicoSinUnidad('Miami a Tampa'), null);
});

Deno.test('2ª ronda: total y tarifa por milla sin millas → se pregunta', () => {
  assertEquals(totalYTarifaPorMilla('Me ofrecen 1800 y 2.46 por milla'), { total: 1800, rpm: 2.46 });
  assertEquals(totalYTarifaPorMilla('¿Cuánto debo cobrar por 420 millas a $2.46 la milla?'), null);
  assertEquals(totalYTarifaPorMilla('me pagan 2.40 la milla'), null);
});

Deno.test('2ª ronda: "¿sigue valiendo?" es seguir con la misma carga', () => {
  assert(preguntaSiSigueValiendo('¿sigue valiendo si son 2 stops?'));
});

// ── QA 9-dic (3ª ronda) ───────────────────────────────────────────────────────
Deno.test('3ª ronda: cargos nombrados que no están en la tabla', async () => {
  const { cargosFueraDeTabla } = await import('../base44/functions/marketChat/chatSmarts.ts');
  const conceptos = ['Hazmat', 'Extra Stop', 'Layover', 'Detention'];
  assertEquals(cargosFueraDeTabla('Me ofrecen 2000 de Dallas a Atlanta dry van y tiene liftgate', conceptos), ['liftgate']);
  assertEquals(cargosFueraDeTabla('Miami a Tampa reefer 1500 con hazmat', conceptos), []);
  assertEquals(cargosFueraDeTabla('flatbed con lonas y lumper', conceptos), ['lumper', 'tarp']);
});

Deno.test('3ª ronda: "2 stops" y "paradas extra" son el cargo de stop extra', async () => {
  const { cargoMencionado } = await import('../base44/functions/marketChat/chatSmarts.ts');
  assert(cargoMencionado('¿sigue valiendo si son 2 stops?', 'extra stop'));
  assert(cargoMencionado('tiene 3 paradas', 'extra stop'));
  assert(cargoMencionado('con dos paradas extra', 'extra stop'));
});

Deno.test('3ª ronda: sin lugares ni promedio no se pregunta el equipo; box truck con cualquier intención', () => {
  const entry = Deno.readTextFileSync(new URL('../base44/functions/marketChat/entry.ts', import.meta.url)).replace(/\r\n/g, '\n');
  assert(entry.includes("if (intent === 'rate_check' && !raw.origen && !raw.destino && !esConsultaPromedio && !esPreguntaNacional"));
  assert(entry.includes('const equipoNoSoportado = pidePrecio && !extraerEquipoDeTexto(ultimoMsg)'));
  assert(entry.includes('CONTENEDORES (referencia'));
  assert(entry.includes('PLANEACIÓN DE MILLAS'));
});

Deno.test('3ª ronda: con precio de la tabla, la recomendación es ese precio (no la meta por milla)', () => {
  const out = resolveDrayageQuote({
    origenRaw: 'Tampa, FL', destinoRaw: 'Lakeland, FL', tamano: '20',
    millasIdaDeclaradas: 35, millasDelUsuario: false, pagoCamionRpm: null, tarifaOfrecida: null,
    costoPorMillaPropio: 1.75, tarifaObjetivaPropia: 3,
  } as any);
  assert(out.kind === 'quote');
  const md = buildRateCheckMarkdown(out.calculo, 'es');
  if (out.calculo.targetSource === 'tabla' || out.calculo.targetSource === 'tramo_corto') {
    const precio = '$' + Math.round(out.calculo.objetivo).toLocaleString('en-US');
    assert(md.includes(`Apunta a mínimo **${precio}** (precio de tu tabla)`), md);
    assert(!md.includes('($105 total)'));
  }
});
