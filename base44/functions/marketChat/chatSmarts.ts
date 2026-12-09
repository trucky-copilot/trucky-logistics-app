// ─────────────────────────────────────────────────────────────────────────────
// QA 4-dic (70 conversaciones): reglas GENERALES para que el chat razone como un
// dispatcher y no dependa de frases exactas. Todo es puro (sin red ni base) para
// poder probarlo con `deno test`.
// ─────────────────────────────────────────────────────────────────────────────

/** "1k" → 1000, "3.5k" → 3500, "44k lbs" → 44000. El resto del texto no cambia. */
export function normalizarNumerosK(texto: unknown): string {
  if (typeof texto !== 'string') return '';
  return texto.replace(/(\d+(?:\.\d+)?)\s?k\b/gi, (_m, n) => String(Math.round(Number(n) * 1000)));
}

// Constantes que una persona usa al hacer cuentas de transporte: minutos por hora,
// horas por día, días por semana, ida y vuelta, porcentajes y miles.
// QA 7-dic (2ª ronda): también semanas por mes y por año, meses por año y días por mes.
const CONSTANTES_DE_CUENTA = [1, 2, 4, 4.33, 4.3, 7, 12, 24, 30, 52, 60, 100, 1000];

export interface PasoCalculo { a: number; op: string; b: number; resultado: number }

const parecido = (x: number, y: number) => Math.abs(x - y) <= Math.max(0.011, Math.abs(y) * 0.005);

/**
 * Verifica las cuentas que la IA dice haber hecho. Cada paso debe usar números
 * conocidos (los del usuario, su Calculadora, la conversación, constantes como 60
 * minutos, o resultados de pasos ya verificados) y el resultado debe ser correcto.
 * Devuelve solo los resultados verificados: esas son las cifras nuevas que la
 * respuesta puede mostrar. Una tarifa de mercado inventada no pasa porque no sale
 * de ninguna cuenta con datos conocidos.
 */
export function verificarPasos(pasos: unknown, conocidos: number[]): number[] {
  if (!Array.isArray(pasos)) return [];
  const base = [...conocidos.filter((n) => Number.isFinite(n)), ...CONSTANTES_DE_CUENTA];
  const verificados: number[] = [];
  // Un porcentaje se puede usar como 10 o como 0.10.
  const esConocido = (n: number) => [...base, ...verificados].some((k) => parecido(n, k) || parecido(k, n) || parecido(n * 100, k));
  const operar = (a: number, op: unknown, b: number) => {
    const o = String(op || '').trim().toLowerCase();
    if (['+', 'mas', 'más', 'plus'].includes(o)) return a + b;
    if (['-', '−', '–', 'menos', 'minus'].includes(o)) return a - b;
    if (['*', 'x', '×', '·', 'por', 'times'].includes(o)) return a * b;
    if (['/', '÷', 'entre', ':'].includes(o)) return b !== 0 ? a / b : NaN;
    if (o === '%') return a * b / 100;
    return NaN;
  };
  // QA 7-dic (2ª ronda): la IA no siempre lista los pasos en orden; se repasan hasta
  // que ya no se pueda verificar ninguno más.
  const pendientes = (pasos.slice(0, 12) as PasoCalculo[]).filter((p) => [p?.a, p?.b, p?.resultado].every((v) => Number.isFinite(Number(v))));
  let avanzo = true;
  while (avanzo && pendientes.length) {
    avanzo = false;
    for (let i = 0; i < pendientes.length; i++) {
      const p = pendientes[i];
      const a = Number(p.a), b = Number(p.b), r = Number(p.resultado);
      if (!esConocido(a) || !esConocido(b)) continue;
      const real = operar(a, p.op, b);
      pendientes.splice(i--, 1);
      if (!Number.isFinite(real) || !parecido(r, real)) continue;
      verificados.push(real);
      if (r !== real) verificados.push(r); // la cifra tal como la escribió (ya verificada)
      avanzo = true;
    }
  }
  // La respuesta puede mostrar el resultado redondeado (entero, 1 o 2 decimales).
  const salida: number[] = [];
  for (const v of verificados) salida.push(v, Math.abs(v), Math.round(v * 100) / 100, Math.round(v * 10) / 10, Math.round(v));
  return salida;
}

/**
 * El "pago al camión" solo cuenta si el usuario dice claramente que es lo que LE PAGA
 * al camión / conductor / carrier. "They payin 275" es lo que paga el broker por la
 * carga, no el pago al camión.
 */
export function mencionaPagoAlCamion(texto: unknown): boolean {
  if (typeof texto !== 'string') return false;
  const t = texto.toLowerCase();
  const pago = '(pay|paying|pays|paid|pago|pagamos|pagar|pagando|le doy|i give|we give)';
  const quien = '(truck|camion|camión|driver|conductor|chofer|carrier|owner[\\s-]?op|o\\/o)';
  return new RegExp(`\\b${pago}\\b[^.?!\\n]{0,30}\\b(the |my |our |al |a mi |a la |el )?${quien}`).test(t)
    || new RegExp(`\\b${quien}\\b[^.?!\\n]{0,20}\\b(pay|pago|gets|recibe|cobra)\\b`).test(t);
}

const ESTADOS: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming',
};

/** "fl" / "FL" / "florida" → "FL"; cualquier otra cosa → null. */
export function codigoDeEstado(palabra: unknown): string | null {
  if (typeof palabra !== 'string') return null;
  const t = palabra.trim().toLowerCase().replace(/\.$/, '');
  if (!t) return null;
  const porCodigo = Object.keys(ESTADOS).find((c) => c.toLowerCase() === t);
  if (porCodigo) return porCodigo;
  return Object.keys(ESTADOS).find((c) => ESTADOS[c].toLowerCase() === t) || null;
}

/**
 * Si el mensaje habla de una ruta entre DOS ESTADOS sin ciudades ("fl to tx",
 * "florida a texas"), devuelve los dos códigos. Así no se inventa una ciudad
 * ("Florida City") para calcular millas que nadie pidió.
 */
// Códigos que también son palabras comunes ("in", "or", "me", "ok"...): solo cuentan
// como estado si el usuario los escribió en mayúsculas.
const CODIGOS_AMBIGUOS = new Set(['IN', 'OR', 'ME', 'OK', 'HI', 'LA', 'PA', 'DE', 'MI', 'CO', 'MA', 'AL', 'ID', 'OH', 'MO', 'MS', 'MD', 'VA', 'WA', 'SD', 'ND', 'NE']);
// Palabras que pueden ir justo antes del primer estado. Si antes hay una ciudad
// ("miami fl to tx", "miami, fl to tx"), no es una ruta entre estados.
const ANTES_PERMITIDO = /(?:^|\b(?:from|de|desde|for|para|rate|rates|rpm|avg|average|promedio|van|reefer|flatbed|lane|lanes|the|el|la|of|in|en|out|run|runs|load|loads|carga|cargas|week|semana|rn|now|hoy|today)\s*)$/;

export function rutaEntreEstados(texto: unknown): [string, string] | null {
  if (typeof texto !== 'string') return null;
  const nombres = [...Object.values(ESTADOS), ...Object.keys(ESTADOS)].map((s) => s.toLowerCase().replace(/ /g, '\\s+'));
  const lugar = `(${nombres.join('|')})`;
  const re = new RegExp(`(?<![a-z])${lugar}\\s*(?:to|a|hacia|->|>|-|–)\\s*${lugar}(?![a-z])`, 'gi');
  for (const m of texto.matchAll(re)) {
    const antes = texto.slice(0, m.index).toLowerCase().trimEnd();
    if (!ANTES_PERMITIDO.test(antes)) continue;
    const valido = (crudo: string) => {
      const c = codigoDeEstado(crudo.replace(/\s+/g, ' '));
      if (!c) return null;
      if (crudo.length === 2 && CODIGOS_AMBIGUOS.has(c) && crudo !== crudo.toUpperCase()) return null;
      return c;
    };
    const a = valido(m[1]);
    const b = valido(m[2]);
    if (a && b && a !== b) return [a, b];
  }
  return null;
}

/**
 * QA 7-dic: estados que el usuario nombró en su mensaje, en orden y sin repetir
 * ("tarifa promedio de AL dryvan" → ['AL']; "Florida y GA" → ['FL', 'GA']).
 * Nombres completos en cualquier forma; códigos de 2 letras que también son palabras
 * comunes ("al", "la", "de", "va", "in", "ok"…) solo cuentan en mayúsculas.
 * "Florida City" o "Virginia Beach" son ciudades, no estados.
 */
export function estadosDelMensaje(texto: unknown): string[] {
  if (typeof texto !== 'string') return [];
  const nombres = [...Object.values(ESTADOS), ...Object.keys(ESTADOS)].map((n) => n.toLowerCase().replace(/ /g, '\\s+'));
  const re = new RegExp(`(?<![a-záéíóúñ])(${nombres.join('|')})(?![a-záéíóúñ])(?!\\s+(?:city|beach|springs|falls)\\b)`, 'gi');
  const salida: string[] = [];
  for (const m of texto.matchAll(re)) {
    const crudo = m[1];
    const c = codigoDeEstado(crudo.replace(/\s+/g, ' '));
    if (!c) continue;
    if (crudo.length === 2 && CODIGOS_AMBIGUOS.has(c) && crudo !== crudo.toUpperCase()) continue;
    if (!salida.includes(c)) salida.push(c);
  }
  return salida;
}

export function nombreDeEstado(codigo: string): string {
  return ESTADOS[codigo] || codigo;
}

/**
 * Plan B por si la distancia de la tabla no corresponde al viaje (QA 7-dic). Solo se
 * usa cuando la ciudad SÍ está en la tabla del administrador: si sus millas y las de
 * Google Maps difieren más del 85% del número MENOR (y más de 10 mi), la fila no es
 * este viaje y se usan las millas de Google Maps con la tarifa fija de la tabla para
 * esa distancia. Ej.: FIT→Miami, tabla 4 mi (medida desde otro puerto) vs. Google 27.
 * Diferencias normales (Doral→Hialeah 13 vs. 10, POMTOC→Miami 4 vs. 9) no cambian nada.
 */
export function difiereDemasiado(millasTabla: number | null | undefined, millasGoogle: number | null | undefined): boolean {
  if (!millasTabla || !millasGoogle || millasTabla <= 0 || millasGoogle <= 0) return false;
  const dif = Math.abs(millasTabla - millasGoogle);
  return dif > 10 && dif / Math.min(millasTabla, millasGoogle) > 0.85;
}

// ─────────────────────────────────────────────────────────────────────────────
// TERMINALES Y PUERTOS (QA 4-dic, Backlog): la IA convierte "NS Rossville" o
// "BNSF Alliance T926" en una ciudad ("Rossville, TN"), y Google Maps medía desde el
// centro de la ciudad, no desde la terminal. Aquí el CÓDIGO reconoce la terminal en
// el mensaje del usuario y le pasa a Google Maps su dirección exacta.
// ─────────────────────────────────────────────────────────────────────────────
interface Terminal { nombre: RegExp; ciudades: string[]; mapa: string }

const TERMINALES: Terminal[] = [
  { nombre: /\bns\s*rossville\b|\bnorfolk\s+southern\b[^,.]{0,20}\brossville\b/i, ciudades: ['rossville'], mapa: 'Norfolk Southern - Rossville Intermodal Facility, 2515 Highway 72, Rossville, TN' },
  { nombre: /\bbnsf\b[^,.]{0,15}\balliance\b|\bt926\b/i, ciudades: ['alliance', 'haslet', 'fort worth'], mapa: 'BNSF Alliance Intermodal Facility, Haslet, TX 76052' },
  { nombre: /\bbnsf\b[^,.]{0,15}\bel\s+paso\b|\bs390\b/i, ciudades: ['el paso'], mapa: 'BNSF Railway El Paso Intermodal Facility, El Paso, TX' },
  { nombre: /\bapm\b[^,.]{0,30}\bmobile\b|\bport\s+(of\s+)?mobile\b/i, ciudades: ['mobile'], mapa: 'APM Terminals Mobile, 901 Ezra Trice Blvd, Mobile, AL 36603' },
  { nombre: /\bport\s+nol\b|\bport\s+(of\s+)?new\s+orleans\b|\bnola\s+port\b/i, ciudades: ['new orleans'], mapa: 'Port of New Orleans, 1350 Port of New Orleans Pl, New Orleans, LA 70130' },
  { nombre: /\bgarden\s+city\b|\bmega\s+rail\b|\bport\s+(of\s+)?savannah\b|\bsavannah\s+port\b/i, ciudades: ['garden city', 'savannah'], mapa: 'Georgia Ports Authority - Garden City Terminal, Savannah, GA' },
  { nombre: /\bm669\b|\bport\s+tampa\s+bay\b/i, ciudades: ['tampa'], mapa: 'Port Tampa Bay, 2999 Guy N Verger Blvd, Tampa, FL 33605' },
];

// Nombre fijo de cada terminal, el mismo que piden las reglas del chat. Así el origen
// o destino no depende de cómo lo interprete la IA ("South Florida Contain" → SFCT,
// no Garden City). FIT y PET solo en mayúsculas: "fit" y "pet" son palabras comunes.
const NOMBRE_TERMINAL: Array<[RegExp, string]> = [
  [/\bSFCT\b|\bsouth\s+florida\s+contain/i, 'Miami SFCT, FL'],
  [/\bPOMTOC\b/i, 'Miami POMTOC, FL'],
  [/\bFIT\b|\bfit\s+terminal\b|\bflorida\s+international\s+terminal\b/, 'Fort Lauderdale FIT, FL'],
  [/\bPET\b|\bPEV\b|\bport\s+everglades\b/, 'Fort Lauderdale PET, FL'],
  [/\bport\s+everglades\b/i, 'Fort Lauderdale PET, FL'],
  [/\bm669\b|\bport\s+tampa\s+bay\b/i, 'Tampa M669, FL'],
  [/\bns\s*rossville\b/i, 'Rossville, TN'],
  [/\bbnsf\b[^,.]{0,15}\balliance\b|\bt926\b/i, 'Alliance, TX'],
  [/\bbnsf\b[^,.]{0,15}\bel\s+paso\b|\bs390\b/i, 'El Paso, TX'],
  [/\bapm\b[^,.]{0,30}\bmobile\b|\bport\s+(of\s+)?mobile\b/i, 'Mobile, AL'],
  [/\bport\s+nol\b|\bport\s+(of\s+)?new\s+orleans\b/i, 'New Orleans, LA'],
  [/\bgarden\s+city\b|\bmega\s+rail\b|\bport\s+(of\s+)?savannah\b/i, 'Garden City, GA'],
];
// Palabras que separan el origen del destino: "X a Y", "X to Y", "de X hacia Y".
const CONECTOR = /\s(?:a|to|hacia|hasta|->|→|>)\s/i;

/**
 * Terminales que el usuario nombró, del lado en que las escribió: antes del conector es
 * el origen y después el destino. Devuelve el nombre fijo de cada una (o null).
 */
export function terminalesDelMensaje(mensaje: unknown): { origen: string | null; destino: string | null } {
  const msg = typeof mensaje === 'string' ? mensaje : '';
  const corte = msg.search(CONECTOR);
  const buscar = (texto: string) => {
    let mejor: { i: number; nombre: string } | null = null;
    for (const [re, nombre] of NOMBRE_TERMINAL) {
      const m = texto.match(re);
      if (m && m.index != null && (!mejor || m.index < mejor.i)) mejor = { i: m.index, nombre };
    }
    return mejor ? mejor.nombre : null;
  };
  if (corte < 0) return { origen: buscar(msg), destino: null };
  return { origen: buscar(msg.slice(0, corte)), destino: buscar(msg.slice(corte)) };
}

/** Parte de la ciudad de "Rossville, TN" → "rossville". */
function ciudadDe(lugar: unknown): string {
  return typeof lugar === 'string' ? lugar.split(',')[0].toLowerCase().replace(/\b(fit|pet|pev|mia|up|o083|h572|m669|pomtoc|sfct|ns|bnsf)\b/g, '').replace(/\s+/g, ' ').trim() : '';
}

/**
 * Dirección que se le pasa a Google Maps para un origen o destino: la de la terminal
 * si el usuario la nombró en su mensaje y el lugar extraído es su ciudad; si no, el
 * lugar tal cual (no cambia nada para las ciudades normales).
 */
export function lugarParaMapa(lugar: unknown, mensajeUsuario: unknown): string {
  const texto = typeof lugar === 'string' ? lugar : '';
  const msg = typeof mensajeUsuario === 'string' ? mensajeUsuario : '';
  const ciudad = ciudadDe(texto);
  if (!ciudad) return texto;
  for (const t of TERMINALES) {
    if (t.nombre.test(msg) && t.ciudades.some((c) => ciudad === c || ciudad.includes(c))) return t.mapa;
  }
  return texto;
}

// "Port" o "Puerto" a secas = el puerto principal del estado del OTRO punto de la ruta.
const PUERTO_PRINCIPAL: Record<string, string> = {
  FL: 'Fort Lauderdale PET, FL', // Port Everglades, como ya funcionaba
  GA: 'Garden City, GA',         // Savannah
  AL: 'Mobile, AL',
  LA: 'New Orleans, LA',
  SC: 'Charleston, SC',
  TX: 'Houston, TX',
};

function estadoDe(lugar: unknown): string | null {
  if (typeof lugar !== 'string') return null;
  const m = lugar.match(/,\s*([A-Za-z]{2})\s*$/);
  return m ? m[1].toUpperCase() : codigoDeEstado(lugar.split(',').pop() || '');
}

/**
 * Si el origen o el destino es solo "Port"/"Puerto", devuelve el puerto principal del
 * estado del otro punto ("Port a Sandersville Georgia" → Garden City, GA). Si no se
 * sabe el estado, usa el que la IA le puso al puerto. Si no aplica, null.
 */
export function puertoSinNombre(lugar: unknown, otroLugar: unknown): string | null {
  if (typeof lugar !== 'string' || !/^\s*(port|puerto)\s*(,|$)/i.test(lugar)) return null;
  const estado = estadoDe(otroLugar) || estadoDe(lugar);
  return estado && PUERTO_PRINCIPAL[estado] ? PUERTO_PRINCIPAL[estado] : null;
}

/** Garden City / Mobile / New Orleans como puerto → dirección para Google Maps. */
export const MAPA_PUERTO_PRINCIPAL: Record<string, string> = {
  'garden city, ga': 'Georgia Ports Authority - Garden City Terminal, Savannah, GA',
  'mobile, al': 'APM Terminals Mobile, 901 Ezra Trice Blvd, Mobile, AL 36603',
  'new orleans, la': 'Port of New Orleans, 1350 Port of New Orleans Pl, New Orleans, LA 70130',
  'charleston, sc': 'Wando Welch Terminal, Mount Pleasant, SC',
  'houston, tx': 'Barbours Cut Container Terminal, La Porte, TX',
};

// Textos de las tablas que están guardados en español y se mostraban tal cual en la
// app en inglés. Se traducen al mostrarlos; los números no se tocan.
const TRADUCCIONES_EN: Array<[RegExp, string]> = [
  [/Promedio Nacional US\s*—\s*sin dato de/gi, 'US National Average — no data for'],
  [/Promedio Nacional US/gi, 'US National Average'],
  [/Referencia estimada de/gi, 'Estimated reference for'],
  [/d[ií]as gratis incluidos/gi, 'free days included'],
  [/luego per diem/gi, 'then per diem'],
  [/Round trip completo/gi, 'Full round trip'],
  [/Tarifa de pierna/gi, 'Leg rate'],
  [/Media pierna/gi, 'Half leg'],
  [/Por movimiento/gi, 'Per move'],
  [/Por contenedor/gi, 'Per container'],
  [/por contenedor/gi, 'per container'],
  [/por pierna/gi, 'per leg'],
  [/por hora/gi, 'per hour'],
  [/por d[ií]a/gi, 'per day'],
  [/\/\s*hora\b/gi, '/ hour'],
  [/\/\s*d[ií]a\b/gi, '/ day'],
  [/\bcotizar\b/gi, 'quote'],
  [/\bINCLUIDO\b/g, 'INCLUDED'],
  [/\b(\d+) a (\d+) d[ií]as\b/gi, '$1 to $2 days'],
];

export function traducirEtiqueta(texto: unknown, locale: string): string {
  const t = typeof texto === 'string' ? texto : String(texto ?? '');
  if (locale !== 'en') return t;
  return TRADUCCIONES_EN.reduce((acc, [re, en]) => acc.replace(re, en), t);
}

/** Valor por hora de detention de la tabla (p. ej. "$56 · por hora" → 56). */
export function detentionDeTabla(items: Array<{ concepto?: string; monto?: string }> = []): number | null {
  const it = items.find((a) => /detention|waiting/i.test(String(a?.concepto || '')));
  const m = String(it?.monto || '').match(/\$\s*(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

// ─────────────────────────────────────────────────────────────────────────────
// QA 7-dic (pruebas de dispatchers)
// ─────────────────────────────────────────────────────────────────────────────

// Palabras con que el usuario nombra cada cargo. Una tarjeta de cargos solo muestra
// los que el usuario nombró (antes salía "Detention" en un correo de TONU).
const PALABRAS_CARGO: Record<string, RegExp> = {
  'detention': /\b(detention|detenci[oó]n|dtn|waiting\s*time|tiempo\s*de\s*espera|espera)\b/i,
  'tonu': /\b(tonu|truck\s*order(ed)?\s*not\s*used)\b/i,
  'layover': /\b(layover|laiover)\b/i,
  'lumper': /\blumper\b/i,
  'chassis': /\b(chassis|chasis)\b/i,
  'pre-pull': /\b(pre[\s_-]?pull|prepull)\b/i,
  'hazmat': /\b(hazmat|peligros[oa])\b/i,
  'storage': /\b(storage|almacenaje)\b/i,
  'extra stop': /\b(extra\s*stops?|stops?\s*extra|stop\s*off|paradas?\s*extra|\d+\s*(stops|paradas)|two\s*stops|dos\s*paradas)\b/i,
  'reefer': /\b(reefer|refeer|reffer)\b/i,
  'overweight': /\b(overweight|sobrepeso)\b/i,
};

/** ¿El usuario nombró este cargo en su mensaje? Si el cargo no está en la lista, se deja pasar. */
export function cargoMencionado(mensaje: unknown, cargo: unknown): boolean {
  const re = PALABRAS_CARGO[String(cargo || '').toLowerCase().trim()];
  return re ? re.test(String(mensaje || '')) : true;
}

/** Equipos con los que Trucky no tiene tarifas (box truck, sprinter, hotshot…). */
export function equipoSinTarifas(texto: unknown): string | null {
  const m = String(texto || '').match(/\b(box\s*truck|straight\s*truck|sprinter|cargo\s*van|hot\s*shot|hotshot|car\s*hauler|tanker|dump\s*truck)\b/i);
  return m ? m[1].replace(/\s+/g, ' ').toLowerCase() : null;
}

/**
 * Preguntas operativas que traen una ruta pero no piden su tarifa: peso, ejes,
 * legalidad, horas de servicio, tiempos o planeación ("¿alcanzo Miami-Atlanta-Miami
 * antes del jueves?", "47k lbs, ¿tri axle?"). Esas se responden, no se cotizan.
 */
export function esConsultaOperativa(texto: unknown): boolean {
  const t = String(texto || '').toLowerCase();
  const tema = /\b(overweight|weight|lbs|pounds|peso|libras|tri[\s-]?axle|axles?|ejes?|legal|hos|home\s*time|restart|eld|by\s+(mon|tues?|wed|thu|thurs|fri|sat|sun)\w*|antes\s+del?\s+(lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo)|can\s+i\s+fit|alcanzo|alcanza)\b/.test(t);
  // Tiene que ser una pregunta sobre eso, no un dato más de una cotización.
  const pregunta = t.includes('?') || /\b(need|needed|necesito|can\s+i|puedo|legal|alcanzo|alcanza|fit)\b/.test(t);
  return tema && pregunta;
}

/** "still worth it?", "¿todavía vale la pena?": pregunta si la MISMA oferta sigue valiendo. */
export function preguntaSiSigueValiendo(texto: unknown): boolean {
  const t = String(texto || '').toLowerCase();
  return /\b(still|todav[ií]a|a[uú]n|sigue)\b[^.?!]{0,25}\b(worth|good|ok|vale|valiendo|valdr[ií]a|conviene|sirve|buena)\b|\bworth\s+it\b|\bvale\s+la\s+pena\b/.test(t);
}

/**
 * QA 7-dic (2ª ronda): "me ofrecen 1800 y 2.46 por milla" trae un TOTAL y una TARIFA
 * POR MILLA sin las millas: no se adivina cuál es la oferta, se pregunta. Si el mensaje
 * trae las millas, es una cuenta normal y no aplica.
 */
export function totalYTarifaPorMilla(texto: unknown): { total: number; rpm: number } | null {
  const t = normalizarNumerosK(String(texto || '')).replace(/,/g, '');
  if (/\d[\d.]*\s*(mi\b|mi\.|millas|miles|mls)/i.test(t.replace(/\d[\d.]*\s*(?:\/\s*mi(?:le)?\b|por\s*milla|la\s*milla|a\s*mile|per\s*mile)/gi, ''))) return null;
  const rpmM = t.match(/\$?\s*(\d{1,2}(?:\.\d{1,2})?)\s*(?:usd\s*)?(?:per\s*mile|a\s*mile|\/\s*mi(?:le)?\b|por\s*milla|la\s*milla|\brpm\b)/i);
  if (!rpmM) return null;
  const rpm = Number(rpmM[1]);
  if (!(rpm > 0.5 && rpm <= 20)) return null;
  const resto = t.replace(rpmM[0], ' ');
  const totales = (resto.match(/\$?\s*\d{3,6}(?:\.\d+)?/g) || []).map((x) => Number(x.replace(/[$\s]/g, ''))).filter((n) => n >= 100);
  return totales.length === 1 ? { total: totales[0], rpm } : null;
}

/**
 * QA 7-dic (2ª ronda): las millas del usuario se escriben con su unidad ("240 millas",
 * "650 mi"). Un número suelto junto a una ruta ("Dallas a Houston dry van 900") es lo
 * que pagan, no las millas.
 */
export function millasConUnidad(texto: unknown, millas: number): boolean {
  const t = normalizarNumerosK(String(texto || '')).replace(/,/g, '');
  const n = String(millas).replace('.', '\\.');
  // "120 millas vacías / empty / deadhead" son millas en vacío, no las de la ruta.
  return new RegExp(`(^|[^\\d.])${n}\\s*(mi\\b|mi\\.|millas|miles|mls)(?![^.,;?!]{0,12}(vac[ií]|empty|deadhead|dh\\b))`, 'i').test(t);
}

/** El único monto (100 o más) escrito sin unidad de millas, peso o por milla; si hay varios o ninguno, null. */
export function montoUnicoSinUnidad(texto: unknown): number | null {
  const t = normalizarNumerosK(String(texto || '')).replace(/,/g, '');
  const montos: number[] = [];
  for (const m of t.matchAll(/\$?\s*(\d{3,6}(?:\.\d+)?)(?![\d.])(?!\s*(?:mi\b|mi\.|millas|miles|mls|lbs?\b|libras|pounds|\/\s*mi|por\s*milla|la\s*milla))/gi)) {
    const n = Number(m[1]);
    if (n >= 100 && !montos.includes(n)) montos.push(n);
  }
  return montos.length === 1 ? montos[0] : null;
}

/**
 * QA 9-dic: cargos que el usuario nombra y que no están en su tabla de cargos
 * (liftgate, lumper, lonas…). Se avisa en vez de ignorarlos.
 */
const CARGOS_CONOCIDOS: [string, RegExp, RegExp][] = [
  ['liftgate', /\b(lift\s*gate|liftgate)\b/i, /lift\s*gate/i],
  ['lumper', /\blumper\b/i, /lumper/i],
  ['tarp', /\b(tarps?|lonas?)\b/i, /tarp|lona/i],
  ['driver assist', /\b(driver\s*assist|ayuda\s*del\s*conductor)\b/i, /driver\s*assist/i],
  ['inside delivery', /\b(inside\s*delivery|entrega\s*(adentro|interior))\b/i, /inside\s*delivery/i],
];
export function cargosFueraDeTabla(mensaje: unknown, conceptos: string[]): string[] {
  const texto = String(mensaje || '');
  const tabla = conceptos.join(' | ');
  return CARGOS_CONOCIDOS.filter(([, enMensaje, enTabla]) => enMensaje.test(texto) && !enTabla.test(tabla)).map(([n]) => n);
}
