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
const CONSTANTES_DE_CUENTA = [1, 2, 7, 24, 60, 100, 1000];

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
  const esConocido = (n: number) => [...base, ...verificados].some((k) => parecido(n, k) || parecido(k, n));
  for (const p of pasos.slice(0, 12) as PasoCalculo[]) {
    const a = Number(p?.a), b = Number(p?.b), r = Number(p?.resultado);
    if (![a, b, r].every(Number.isFinite)) continue;
    if (!esConocido(a) || !esConocido(b)) continue;
    const real = p.op === '+' ? a + b : p.op === '-' ? a - b : p.op === '*' ? a * b : p.op === '/' && b !== 0 ? a / b : NaN;
    if (!Number.isFinite(real) || !parecido(r, real)) continue;
    verificados.push(real);
    if (r !== real) verificados.push(r); // la cifra tal como la escribió (ya verificada)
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

export function nombreDeEstado(codigo: string): string {
  return ESTADOS[codigo] || codigo;
}

/**
 * QA 4-dic: la fila de una ciudad en la tabla del administrador mide desde el puerto
 * (Miami / Port Everglades). Si las millas de Google Maps del viaje real difieren más
 * del 90% de esas millas de Google (Tampa→Lakeland: 35 mi vs. 238 de tabla), la fila
 * no es este viaje: se usan las millas de Google Maps y, con esa distancia, la tarifa
 * fija de la tabla. Diferencias normales (Doral→Hialeah 10 vs. 13) no cambian nada.
 */
export function difiereMasDe90(millasTabla: number | null | undefined, millasGoogle: number | null | undefined): boolean {
  if (!millasTabla || !millasGoogle || millasTabla <= 0 || millasGoogle <= 0) return false;
  return Math.abs(millasTabla - millasGoogle) / millasGoogle > 0.9;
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
