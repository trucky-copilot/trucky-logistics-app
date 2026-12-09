import {reserveChatWithRefresh} from '../../shared/liveChatQuota.ts';
import { completarCostosIniciales } from '../../shared/initialCostConfig.ts';
import {runMeteredChat,type ChatReservation} from '../../shared/chatQuotaLifecycle.ts';
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.48';
import { authorizePlanFeature } from '../../shared/entitlements.ts';
import { loadPlanLimits, limitFor } from '../../shared/planLimits.ts';
import { consumeUsage, demoChatKey, DEMO_CHAT_TTL } from '../../shared/usageCounter.ts';
import { liveBillingRedis } from '../../shared/livePlanRuntime.ts';

// Carga automática del .env local (desarrollo). Actualizado para re-bundling.
// archivo y el bloque falla silenciosamente — las vars ya vienen del entorno
// de la plataforma. Evita tener que setear GOOGLE_MAPS_API_KEY manualmente.
try {
  // Ahora lee su PROPIO archivo .env aislado, igual que translateChat
  const envText = await Deno.readTextFile(new URL('./.env', import.meta.url));
  for (const line of envText.split('\n')) {
    const m = line.match(/^\s*([^#=\s][^=]*?)\s*=\s*(.*)\s*$/);
    if (m) Deno.env.set(m[1], m[2].trim());
  }
} catch (_) { }

// El dominio puro (datos de tarifas, cálculo de piso/objetivo/veredicto, la
// resolución de equipo y el armado de la respuesta) vive en ./rateEngine.ts
// para poder cubrirlo con `deno test`.
// Acá queda solo lo que necesita I/O: el prompt, la llamada al LLM, la lectura
// de CostConfig y el handler HTTP.
import {
  FREIGHT_KB_VERSION,
  EQUIPMENT_BENCHMARKS,
  DETENTION,
  HOS_LIMITS,
  DEADHEAD_THRESHOLDS,
  buildAccessorialsLine,
  HISTORY_CAP,
  MAX_REQUEST_CHARS,
  resolveEquipment,
  buildEquipmentQuestionMarkdown,
  buildRateCheckMarkdown,
  buildGeneralMarkdown,
  buildMissingDataMarkdown,
  buildAskMilesMarkdown,
  buildSanityCapMarkdown,
  buildOffTopicMarkdown,
  resolveIntent,
  safeFallbackContent,
  capHistory,
  isValidMessages,
  EXTRACTION_SCHEMA,
  resolveTruckPayment,
  resolveDrayageQuote,
  resolveGenericQuote,
  ultimoMensajeDelDispatcher,
  preguntaPorTotalRedondo,
  buildDrayageRoundTripMarkdown,
  filterAccessorialsByTriggers,
  applyCustomAccessorials,
  formatUSD,
} from './rateEngine.ts';
import type { Tamano, CalculatedQuote } from './rateEngine.ts';
import { getRouteCounts, loadAccessorials } from './rateTable.ts';
import { ensureRatesFromDb } from './rateSource.ts';
import {
  assertNoInventedFigures,
  buildBoundaryFallbackMarkdown,
  buildRateCheckAllowedNumbers,
  buildGeneralIntentAllowedNumbers,
  buildStaticRateCheckNumbers,
  buildAllowedNumbersSet,
  extractNumericTokens,
} from './llmDataBoundary.ts';
import { resolveLocation } from './nameResolution.ts';
import emailTemplates from './plantillas_correo.json' with { type: 'json' };
import { mergeTemplates } from '../../shared/emailTemplates.ts';
import { fillSenderFields, missingSenderFields, senderData } from './senderSignature.ts';
import { esRutaExplicita, pideNacional } from './routeIntent.ts';
import { unirRespuestas, subPeticionesValidas } from './multiRequest.ts';
import { cargoMencionado, equipoSinTarifas, esConsultaOperativa, preguntaSiSigueValiendo, estadosDelMensaje, lugarParaMapa, puertoSinNombre, terminalesDelMensaje, MAPA_PUERTO_PRINCIPAL, normalizarNumerosK, verificarPasos, totalYTarifaPorMilla, millasConUnidad, montoUnicoSinUnidad, mencionaPagoAlCamion, cargosFueraDeTabla, rutaEntreEstados, nombreDeEstado, traducirEtiqueta, detentionDeTabla } from './chatSmarts.ts';
import { buscarPlantillaPorNombre, variablesDe, llenarVariables, preguntaPorFaltantes, valorUnicoDelMensaje } from '../../shared/namedTemplates.ts';
import { findBrokerEmail } from './brokerEmail.ts';

// chat-idioma-toggle Fase 2 (re-aplicado en la reconciliación con
// reglas-v3-multiestado): `locale` viaja desde el payload hasta cada builder
// de rateEngine.ts y hasta el BASE_CONTEXT/prompt de extracción. Ver Design
// (engram sdd/chat-idioma-toggle/design) y apply-progress para el detalle de
// por qué esta pieza no tiene Deno.test directo (entry.ts no se puede
// importar desde una prueba).
import { MESSAGES, resolveLocale } from './messageCatalog.ts';
import type { Locale } from './messageCatalog.ts';
// Fase 0 (plan de latencia): medición por etapa. Ver perf.ts.
import { createPerfTracker, attachPerf } from './perf.ts';
import type { PerfTracker } from './perf.ts';


const EQUIPMENT_LINES = EQUIPMENT_BENCHMARKS
  .map(e => `- ${e.id} (${e.label}): $${e.rpm_target.toFixed(2)}/mi`)
  .join('\n');

// BASE_CONTEXT dejó de ser una const de módulo: depende de `locale`, que es un
// dato de la request (chat-idioma-toggle Fase 2). Se arma por request dentro
// del handler — ver buildAccessorialsLine() en rateEngine.ts y
// MESSAGES[locale].baseContext() en messageCatalog.ts.

// EXTRACTION_SCHEMA — Único InvokeLLM del handler devuelve exactamente esto.
// Vive en rateEngine.ts (objeto puro, sin I/O) para poder cubrirlo con
// `deno test`; ver tests/marketChat.entrySchema.test.ts.
// El código NO confía ciegamente en enum/formato: normaliza defensivamente
// (ver resolveEquipment/resolveDrayageQuote/resolveGenericQuote/
// resolveTruckPayment) por si el LLM se desvía del schema.

async function extractIntent(base44, prompt) {
  return await base44.asServiceRole.integrations.Core.InvokeLLM({
    prompt,
    response_json_schema: EXTRACTION_SCHEMA,
  });
}

// Una sola llamada InvokeLLM + un reintento único si falla o si el resultado no
// es un objeto parseable. Si ambos intentos fallan, retorna null y el caller usa
// safeFallbackContent().
async function extractWithRetry(base44, prompt) {
  for (let intento = 0; intento < 2; intento++) {
    try {
      const raw = await extractIntent(base44, prompt);
      if (raw && typeof raw === 'object') return raw;
    } catch (_error) {
      // se reintenta una sola vez; si el segundo intento también lanza, se sale del loop con null
    }
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// PROMPT BUILDER
// ─────────────────────────────────────────────────────────────────────────────

function buildExtractionPrompt(systemContext, cappedMessages, locale: Locale) {
  const conversationHistory = cappedMessages
    .map(m => {
      let text = `${m.role === 'user' ? 'Dispatcher' : 'TruckyAI'}: ${m.content}`;
      if (m.role === 'assistant' && m.structuredData && m.structuredData.origen && m.structuredData.destino) {
        const tarifaOferta = m.structuredData.calculo && m.structuredData.calculo.tarifaOfrecida != null 
          ? `, Tarifa ofrecida original: ${m.structuredData.calculo.tarifaOfrecida}` 
          : '';
        text += `\n[Metadatos internos ocultos al usuario - Origen original: ${m.structuredData.origen}, Destino original: ${m.structuredData.destino}${tarifaOferta}]`;
      }
      return text;
    })
    .join('\n\n');

  return `${systemContext}

=== CONVERSACIÓN ===
${conversationHistory}

=== INSTRUCCIONES DE EXTRACCIÓN ===
Analiza el ÚLTIMO mensaje del Dispatcher dentro del contexto de la conversación y extrae los datos según el schema. Reglas:
- intent="ask_miles" si el dispatcher explícitamente pide SOLO la distancia o las millas de una ruta (ej. "solo dame las millas", "cuantas millas hay", "millas de x a y"). Si pide esto, NO asumas "rate_check".
- intent="rate_check" si el dispatcher menciona una ruta, un origen/destino, o pide una cotización explícita o implícitamente (ej. "miami a orlando", "tampa dry van"). Si menciona ciudades o estados para cotizar o pedir tarifas, usa rate_check y extrae el primer lugar en origen y el segundo en destino aunque no haya un conector entre ellos (el sistema decide si es una ruta o son lugares sueltos). También asume "rate_check" OBLIGATORIAMENTE si el mensaje modifica o pregunta sobre cómo quedaría una cotización previa (ej. "¿y si le sumo hazmat?", "¿cómo quedaría con pre pull?"). INCLUSO si el usuario pregunta por un PROMEDIO nacional (ej. "rate nacional", "national rate", "tarifa nacional", "promedio nacional") o general de un estado/ciudad sin especificar destino (ej. "tarifa nacional dryvan", "promedio en florida", "tampa dry van rate", "wisconsin rate dryvan", "rate promedio de dryvan en NY"), DEBES usar intent="rate_check", extraer el estado o ciudad en el origen, dejando el destino vacío, y heredar preferentemente el equipo usado en consultas previas de tarifas promedio (no de cotizaciones de rutas intermedias) si no lo menciona en este mensaje.
- intent="draft_email" si el dispatcher pide explícitamente redactar, crear, escribir o responder un correo electrónico, email, plantilla o mensaje escrito para un broker/shipper (ej. "hazme un correo", "redacta un email", "reply to this broker", "qué correo le mando"). ¡Usa esto siempre que el usuario mencione la palabra correo, email o plantilla! EXCEPCIÓN: un guion o libreto para una LLAMADA telefónica ("script for a phone call", "qué le digo por teléfono") NO es correo: usa intent="general" y escribe el guion en respuesta_general.
- CUENTAS: si el dispatcher pide una cuenta con números que él mismo da (RPM real, costo de combustible, ganancia, promedio de varias cargas, tarifa mínima para una meta, comparar dos cargas, peso total, horas, cuánto cobrar de detention con su tarifa por hora) y NO necesita el precio de mercado de una ruta, usa intent="general" y en respuesta_general HAZ LA CUENTA mostrando la operación (ej. "$1,800 ÷ 740 mi = $2.43/mi") y compárala con su CPM y su tarifa objetivo de la calculadora. No pidas el equipo ni datos que no cambian la cuenta. "1k" = 1000, "3k" = 3000, "44k lbs" = 44,000 lbs. Lista cada operación que hagas en pasos_calculo (a, op, b, resultado) para que el sistema la verifique; si un paso no cuadra, esa cifra no se muestra. Usa rate_check solo si además pide compararla con el mercado de una ruta. Si da una RUTA (origen y destino) con lo que le pagan pero SIN las millas, es rate_check: las millas las calcula el sistema; nunca inventes millas. Si el usuario es el dispatcher y pregunta SU ganancia o comisión, no la compares con el CPM ni la meta del camión.
- intent="off_topic" solo si el mensaje NO tiene relación con freight, dispatch u operación de carriers — por ejemplo: programación, clima, deportes, recetas, política, traducción, chistes, o aritmética sin referencia a freight, consejos personales, u otras industrias.
- intent="general" en cualquier otro caso. ¡NUNCA repitas mensajes de error del historial como "Necesito más datos..."! Tu respuesta_general debe responder a la pregunta, no simular un error del sistema.
- Ante la duda usa "general". Nunca uses "off_topic" si el mensaje menciona algún término de la KB.
- Ejemplos de off_topic: "¿cómo escribo un for loop en Python?" · "¿cómo está el clima en Miami hoy?" · "¿quién ganó el partido de fútbol de ayer?" · "dame una receta de arroz con pollo" · "¿qué opinas de las elecciones?" · "¿cuánto es 15% de 2400?" · "traduce 'hello' al español" · "cuéntame un chiste".
- Ejemplos que SÍ son general aunque suenen genéricos: "¿cuánto está el diésel?" · "¿qué es TWIC?" · "¿qué es un chasis?" · "¿cuánto es 15% de una carga de $2,400?" (tiene referente de freight).
- origen/destino: Extrae la ciudad. REGLA CRÍTICA Y OBLIGATORIA: Adjunta SIEMPRE la abreviatura del estado de 2 letras al final, separada por una coma (ej. "Rincon, GA", "Atlanta, GA", "Tampa, FL"). Si el usuario proporciona un código postal (zip code), MANTENLO en la ciudad extraída antes del estado (ej. "Miami 33186, FL"). Si el usuario omite el estado o lo escribe mal, DEBES inferir el estado correcto y agregarlo. Si el usuario envía un mensaje corto continuando una cotización anterior, copia exactamente origen y destino del historial. REGLA DE TERMINALES: Si el usuario menciona "NS Rossville", extrae EXACTAMENTE "Rossville, TN" (nunca GA). Si menciona "UP", "UP RAIL" o "Union Pacific", DEBES extraer EXACTAMENTE "Dallas UP, TX". Si menciona "O083", extrae "Atlanta O083, GA". Si menciona "BNSF", extrae "Atlanta BNSF, GA". Si menciona "h572", extrae "Chicago h572, IL". Si menciona "mega rail", "garden city", o la palabra "Port" o "Puerto" sola y el otro punto está en Georgia (GA), extrae EXACTAMENTE "Garden City, GA", INCLUSO si el usuario añade la palabra "Savannah" (ej. si dice "Garden City Terminal Savannah", igual extrae "Garden City, GA"). Para terminales de Florida: si menciona "FIT" o "PET" extrae "Fort Lauderdale FIT, FL" o "Fort Lauderdale PET, FL" respectivamente. Para otras terminales de FL ("MIA", "PEV", "POMTOC", "SFCT", "Port Everglades", "M669", "Port Tampa Bay"), mantén el nombre EXACTO de la terminal que el usuario haya escrito junto a la ciudad correcta (ej. si el usuario escribe "PEV" debes extraer "Miami PEV, FL", si escribe "POMTOC" extrae "Miami POMTOC, FL", si escribe "M669" extrae "Tampa M669, FL"). En general, si se menciona una terminal (puerto, NS, rieles), asocia el estado correctamente según el contexto y no lo confundas con otra ciudad del mismo nombre. NO uses la palabra "Unknown". NO incluyas tamaños.
- es_redondo: true por defecto; usa false solo si el dispatcher dice explícitamente "solo ida" o "one way".
- equipo: uno de dry_van, reefer, flatbed, step_deck, drayage, power_only. HERENCIA INTELIGENTE: si el usuario no dice el equipo en este mensaje, decide según el contexto. Heredalo SOLO si este mensaje continúa el mismo tema de un mensaje anterior DEL DISPATCHER donde lo dijo (ej. "promedio dry van en Florida" → "¿y en Texas?"; "Miami a Tampa reefer 1500" → "¿y si le sumo hazmat?"), y marca equipo_heredado=true. Si es una consulta nueva o de otro tipo (ej. después de cotizar un contenedor pregunta "tarifa promedio de AL"), devuelve "unknown" y el sistema le preguntará. NUNCA tomes el equipo de las preguntas u opciones que escribió TruckyAI (ej. "¿dry van, reefer, flatbed…?"). REGLA DE ORO: Si el usuario menciona EXPLÍCITAMENTE "dryvan", "dry van", "drivan", "reefer", "flatbed", etc., ese equipo tiene PRIORIDAD ABSOLUTA (asigna "dry_van" para "drivan" o "dry van"). NUNCA lo cambies a drayage ni pidas tamaño de contenedor, incluso si el usuario menciona un puerto.
- equipo="drayage": asúmelo SOLO si el dispatcher menciona explícitamente "drayage", "contenedor", "chasis" o tamaños como "20", "40", "45". ¡REGLA CRÍTICA: NUNCA asumas drayage solo por leer la palabra "puerto", "port", "terminal" o el nombre de una terminal (ej. Garden City, NS)! Si el usuario no menciona el equipo explícitamente, devuelve obligatoriamente "unknown" a menos que haya una REGLA ESTRICTA al final del prompt.
- equipo, distinción reefer vs. contenedor: "reefer" es trailer (RPM); un contenedor refrigerado de puerto es "drayage", nunca "reefer".
- tamano: uno de 20, 40, 45, 20_heavy — SOLO si el dispatcher menciona el tamaño (ej. "20 pies", "45", "mia 40") o si hereda de la cotización anterior; de lo contrario usa "unknown".
- tarifa_ofrecida: el monto TOTAL en dólares que el broker/shipper ofrece o paga por la carga, aunque lo diga con otras palabras ("got miami to atl 1650", "paying 2200", "they offer 3k", "1800 firm", "275 for the run"). "3k" = 3000. ¡SOLO extráelo si el usuario menciona explícitamente un monto en ESTE mensaje! EXCEPCIÓN: si el usuario solo corrige otro dato de la MISMA carga (equipo, fecha, hora) y pregunta si sigue valiendo la pena ("its reefer not dry, still worth it?"), conserva la tarifa ofrecida de esa carga. NO heredes tarifas de cotizaciones anteriores a menos que el usuario pregunte explícitamente por ellas (ej. "¿y con la tarifa que te dije?"). Ante la duda o si es una cotización nueva, pon null.
- pago_camion: el RPM (dólares por milla) que el dispatcher dice que ÉL le paga al camión/conductor/carrier, SOLO si lo dice explícitamente en este mensaje ("I pay my driver 2.10/mi"). Lo que paga el broker por la carga ("they paying 275") NUNCA es pago_camion; null si no.
- broker_name: el nombre de la compañía broker. ¡SOLO extráelo si el usuario menciona explícitamente al broker en ESTE mensaje! NO lo heredes de mensajes anteriores. Ante la duda, devuelve "unknown".
- driver_name: el nombre del conductor o chofer. ¡SOLO extráelo si el usuario lo menciona explícitamente en ESTE mensaje! NO lo heredes de mensajes anteriores. Ante la duda, devuelve "unknown".
- accessorial_triggers: lista de cargos accesoriales que el dispatcher menciona o cuyo gatillo describe (p. ej. "hazmat", "pre-pull", "detention", "chassis", "extra stop", "extra top"). ¡ATENCIÓN CON REEFER!: Si el usuario dice "reefer" o "refeer" para cotizar o pedir una ruta (ej. "miami a tampa reefer", "ruta con reefer"), es el EQUIPO del camión, NUNCA un cargo accesorial (NO lo pongas en accessorial_triggers). Pon "reefer" en accessorial_triggers ÚNICAMENTE si el usuario pregunta explícitamente cuánto se cobra o cómo quedaría con el recargo o ADICIONAL de reefer en el semáforo (ej. "¿cuánto quedaría con el reefer?", "súmale el reefer", "cuánto vale el reefer"). Arreglo vacío si no hay ninguno.
- accessorial_query_mode: "price_only" SOLO cuando el usuario pregunta de forma puntual y exclusiva el precio o valor del cargo accesorial (ej: "¿cuánto vale detention?", "cuál es el valor de detention", "how much is detention?"). Si el usuario hace preguntas más amplias, conceptuales o compuestas (ej: "¿qué es detention y cuánto cobro?", "What is detention and how much do I charge?", "cómo funciona y cuánto cuesta", o si hace más de una pregunta), DEBES clasificar intent="general", accessorial_query_mode="none", y responder a TODO de manera completa y natural en respuesta_general.
- sub_peticiones: si el ÚLTIMO mensaje pide DOS o MÁS cosas independientes (ej. "cotízame Miami a Tampa en dry van y dime qué es detention", "dame el promedio de reefer en Texas y hazme un correo para TQL"), devuelve cada petición reescrita como un mensaje completo e independiente, en el orden en que las pidió (máximo 3). Si pide una sola cosa, o varios lugares para la MISMA consulta de tarifas (ej. "promedio en Florida y Arizona"), devuelve un arreglo vacío.
- TONO (aplica a respuesta_general): conversa como una persona del equipo de dispatch, cercana y directa; retoma lo que ya se habló en la conversación; si el pedido admite varias lecturas, responde lo que sí puedes y pregunta lo que falta en una frase natural; cuando ayude, ofrece el siguiente paso (ej. armar el correo para el broker). Nunca inventes cifras para sonar más natural.
- PREGUNTAS OPERATIVAS: si pregunta por peso, ejes, si algo es legal, horas de servicio (HOS), tiempos de viaje, si alcanza a llegar o cómo planear un viaje, usa intent="general" y respóndelo, AUNQUE mencione una ruta (ej. "overweight 47k, ¿tri axle? miami to medley", "¿alcanzo Miami-Atlanta-Miami antes del jueves?"). Eso no es una cotización.
- COMPARACIONES CON LOS COSTOS (revisa el sentido antes de escribir): siempre CPM < break-even < meta. Una tarifa por milla MENOR que el break-even = pierdes dinero; ENTRE el break-even y la meta = ganas poco; IGUAL o MAYOR que la meta = buena. Ganancia = ingreso − costo: si es positiva NO es pérdida. Nunca digas que un número es mayor que otro si es menor (ej. $2.10 es MENOR que $2.33).
- UNA SOLA IDEA: no afirmes algo y lo contrario en la misma respuesta (ej. "las tarifas bajan" y "pueden subir"); si depende de algo, dilo así: "normalmente X, salvo que Y".
- GLOSARIO DE DRAYAGE: per diem = cargo diario de la naviera por tener el contenedor o el chasis FUERA de la terminal más allá de los días libres; lo paga quien causó la demora (normalmente el cliente si el contenedor no está listo). Demurrage = cargo de la terminal por dejar el contenedor DENTRO del puerto más allá de los días libres. Detention = espera del camión en el shipper o receiver. No confundas los tres.
- PESOS LEGALES (EE. UU., federal): 80,000 lbs brutos; 34,000 lbs por eje tándem; 20,000 lbs por eje simple; alrededor de 12,000 lbs en el eje delantero. Para revisar si una carga es legal, suma la carga y el peso vacío del camión y compáralo con 80,000.
- CONTENEDORES (referencia; depende del chasis y del estado): uno de 20 pies lleva alrededor de 38,000 lbs de carga con chasis normal y hasta unas 44,000 lbs con chasis tri-axle; uno de 40 pies, alrededor de 44,000 lbs de carga. Siempre dentro de los 80,000 lbs brutos.
- PLANEACIÓN DE MILLAS: un camión promedia 50 a 55 mph; con 11 horas de manejo son unas 550 a 600 millas al día. Úsalo cuando pregunten cuántas millas se pueden hacer.
- COHERENCIA: revisa tus comparaciones antes de responder; si un valor está por debajo, di "por debajo". Nunca te corrijas dentro de la respuesta ("…supera, NO, está por debajo").
- RESPONDE LO QUE SE PREGUNTA: contesta exactamente el tema del mensaje. Si pregunta por per diem, habla de per diem (no de detention); si pregunta por lumper, habla de lumper. No agregues tarifas de otros cargos que no pidió. Si no tienes el dato exacto, dilo y explica cómo conseguirlo.
- BREVEDAD: si el dispatcher pide algo corto ("yes or no", "short", "en una línea", "too long") sobre lo que ya se habló, usa intent="general" y responde en 1 o 2 líneas con la conclusión de la respuesta anterior (sí / no / negocia y a cuánto), sin repetir la tarjeta.
- SEGURIDAD Y FRAUDE: ante dudas de fraude o verificación, prioriza proteger al dispatcher. Son señales de alerta que debes advertir con claridad: pedir documentos o el carrier packet a un correo gratuito (Gmail, Yahoo, Outlook) en vez del dominio de la empresa; cambios de dirección de recogida o entrega por texto o llamada sin un rate confirmation actualizado; MC nuevo o que no coincide con el nombre; pedir pago o depósito por adelantado; presión de tiempo extrema. Recomienda verificar en FMCSA (SAFER) y llamar al número oficial del broker, no al que viene en el mensaje. Nunca digas que algo de esto "es común" o "normal".
- REGLAS DE OPERACIÓN: en horas de servicio considera tanto las 11 horas de manejo como la ventana de 14 horas en servicio (cargar y descargar consume la ventana de 14, no las 11 de manejo). Ante una penalidad por llegar tarde, recomienda avisar al broker de inmediato con el ETA nuevo y pedir que se registre el aviso; no recomiendes ignorar el contrato. Si un rate con no menciona detention, recomienda pedir por escrito los términos de detention (horas libres y tarifa por hora) antes de firmar.
- respuesta_general: SOLO para intent="general" — tu respuesta directa y completa a la pregunta del dispatcher, en máximo 5 líneas, ${MESSAGES[locale].extraction.languageDirective}, sin inventar cifras de tarifas o millas que no estén en el contexto. REGLA ESTRICTA DE VOCABULARIO: NUNCA menciones palabras como "records", "files", "archivos", "registros", "database" ni "base de datos" (ni frases como "in my records" o "en mis archivos"). Si una ciudad o ubicación no existe o no se puede calcular la distancia, simplemente indica que no se pudo encontrar la ubicación o calcular la ruta e invita a verificar el nombre o proveer un ZIP code. REGLA DE COSTO POR MILLA (CPM): Si el usuario pregunta por su "costo por milla", "el costo por milla", "CPM", "cost per mile" o costos de operación (ej. "¿cuál es el costo por milla?"), responde tomando DIRECTAMENTE el valor configurado en su calculadora. NUNCA listes las tarifas o RPM de mercado de los 7 equipos si pregunta por costo por milla; responde puntual y exclusivamente a lo que pregunta sin añadir datos no solicitados.`;
}

// ─────────────────────────────────────────────────────────────────────────────
// COSTCONFIG — Siempre se lee server-side; el costConfig del body es solo
// fallback cuando no existe registro del usuario.
// ─────────────────────────────────────────────────────────────────────────────

const COSTCONFIG_DEFAULTS = { diesel_precio: 5.5, mpg: 6.5, tarifa_objetivo: 3.0 };

// ─────────────────────────────────────────────────────────────────────────────
// EMPRESA DEL USUARIO — se resuelve server-side desde la cuenta autenticada.
//
// FAIL-CLOSED: si no se puede resolver, devuelve null y el prompt NO incluye el
// bloque de empresa. Nunca un nombre por defecto: es preferible que el chat diga
// que no tiene el dato antes que nombrar una empresa ajena.
// ─────────────────────────────────────────────────────────────────────────────

function extraerEquipoDeTexto(text: string): string | null {
  if (typeof text !== 'string') return null;
  const t = text.toLowerCase();
  if (/\b(flat[\s_-]?bed|flatber|plataforma)\b/.test(t) || t.includes('flatbed') || t.includes('flatber')) {
    return 'flatbed';
  }
  // QA 7-dic: también con errores de escritura comunes ("reffer", "refer", "rifer").
  if (/\b(reefer|refeer|reffer|refer|rifer|reefr|refrigerado|refrigerada)\b/.test(t) || t.includes('reefer') || t.includes('refeer') || t.includes('reffer')) {
    return 'reefer';
  }
  if (/\b(dry[\s_-]?van|dryvan|drivan)\b/.test(t) || t.includes('dry van') || t.includes('dryvan')) {
    return 'dry_van';
  }
  if (/\bstep[\s_-]?deck\b/.test(t) || t.includes('step deck')) {
    return 'step_deck';
  }
  if (/\bpower[\s_-]?only\b/.test(t) || t.includes('power only')) {
    return 'power_only';
  }
  if (/\b(drayage|contenedor|container|chasis|chassis)\b/.test(t)) {
    return 'drayage';
  }
  if (/\bvan\b/.test(t)) {
    return 'dry_van';
  }
  return null;
}

function esPreguntaTarifaNacional(texto: string): boolean {
  if (typeof texto !== 'string') return false;
  const t = texto.toLowerCase().trim().replace(/[?¿!¡]/g, '').trim();
  if (t === 'nacional' || t === 'national' || t === 'us' || t === 'usa') return true;
  if (/^(y\s+)?(el\s+|a\s+nivel\s+)?nacional$/i.test(t)) return true;
  if (/^(y\s+)?(the\s+)?national$/i.test(t)) return true;
  const tieneTerminoNacional = t.includes('nacional') || t.includes('national') || /\busa?\b/.test(t) || t.includes('pais') || t.includes('país');
  const tieneTerminoTarifa = t.includes('rate') || t.includes('tarifa') || t.includes('promedio') || t.includes('rpm') || t.includes('precio') || t.includes('cuanto') || t.includes('average');
  return tieneTerminoNacional && (tieneTerminoTarifa || t.length < 25);
}

function esConsultaRatePromedio(texto: string): boolean {
  if (typeof texto !== 'string') return false;
  const t = texto.toLowerCase().trim().replace(/[?¿!¡]/g, '').trim();
  if (esPreguntaTarifaNacional(t)) return true;
  if (t.includes('promedio') || t.includes('average')) return true;
  if (t.includes('referencia') || t.includes('reference')) return true;
  if (/\b(rate|tarifa)\b/.test(t) && (t.includes('nacional') || t.includes('national') || t.includes('promedio') || t.includes(' en ') || t.includes(' de '))) return true;
  return false;
}



function extraerAccesorialDeTexto(text: string): string | null {
  if (typeof text !== 'string') return null;
  const t = text.toLowerCase().replace(/[¿¡?!]/g, ' ');
  if (/\b(detention|detteltion|dettention|detetion|detenci[oó]n|detecci[oó]n|waiting\s*time|espera|tiempo\s*de\s*espera)\b/.test(t) || t.includes('detention') || t.includes('detetion') || t.includes('detenci')) {
    return 'detention';
  }
  if (/\b(pre[\s_-]?pull|prepull)\b/.test(t) || t.includes('pre-pull') || t.includes('prepull')) {
    return 'pre-pull';
  }
  if (/\b(hazmat|peligros[oa])\b/.test(t) || t.includes('hazmat')) {
    return 'hazmat';
  }
  if (/\b(chassis|chasis)\b/.test(t)) {
    return 'chassis';
  }
  if (/\b(layover|laiover|layovre)\b/.test(t)) {
    return 'layover';
  }
  if (/\b(tonu)\b/.test(t)) {
    return 'tonu';
  }
  if (/\b(extra\s*stops?|extratop|extrasop|paradas?\s*extra|stops?\s*extra|\d+\s*(stops|paradas))\b/.test(t)) {
    return 'extra stop';
  }
  if (/\b(storage|almacenaje)\b/.test(t)) {
    return 'storage';
  }
  return null;
}

function extraerAccesorialDelHistorial(messages: any[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const text = (messages[i]?.content || '').toLowerCase();
    const acc = extraerAccesorialDeTexto(text);
    if (acc) return acc;
  }
  return null;
}

function esConsultaConceptualAccesorial(texto: string): boolean {
  if (typeof texto !== 'string') return false;
  const t = texto.toLowerCase().replace(/[¿¡?!]/g, ' ').trim();

  // Si une dos preguntas: ej. "what is X and how much...", "qué es X y cuánto..."
  if (/\b(what\s+is|qu[eé]\s+es)\b.*\b(and|y)\b.*\b(how\s+much|cu[aá]nto|c[oó]mo|how)\b/i.test(t)) {
    return true;
  }

  // Si pide explicación, funcionamiento o significado
  if (/\b(explain|explica|explicame|expl[íi]came|how\s+does.*work|c[oó]mo\s+funciona|what\s+does.*mean|qu[eé]\s+significa|cu[aá]ndo\s+aplica|when\s+does.*apply)\b/i.test(t)) {
    return true;
  }

  // Si pregunta "What is detention?" o "¿Qué es detention?" DIRECTAMENTE sobre el concepto,
  // SIN incluir palabras de valor monetario (value, price, rate, fee, cost, valor, precio, tarifa, costo)
  const esPreguntaQueEs = /\b(what\s+is|qu[eé]\s+es)\b/i.test(t);
  const mencionaValor = /\b(value|price|rate|fee|cost|valor|precio|tarifa|costo|monto)\b/i.test(t);
  if (esPreguntaQueEs && !mencionaValor) {
    return true;
  }

  return false;
}

function esPreguntaDePrecioOValor(texto: string): boolean {
  if (typeof texto !== 'string') return false;
  const t = texto.toLowerCase().replace(/[¿¡?!]/g, ' ').trim();
  const enMatch = /\b(how\s+much|value|price|rate|fee|cost|charge|charger)\b/i.test(t);
  const esMatch = /\b(cu[aá]nto|cuanto|cu[aá]l|cual|valor|precio|tarifa|monto|cobrar|cobro|cargar|cargo|cuesta|vale|costo)\b/i.test(t);
  return enMatch || esMatch;
}

async function getOrganizationName(base44, userEmail) {
  try {
    const membresias = await base44.entities.OrganizationMember.filter({
      user_email: userEmail,
      active: true,
    });
    const organizationId = membresias?.[0]?.organization_id;
    if (!organizationId) return null;

    const organizaciones = await base44.entities.Organization.filter({ id: organizationId });
    const nombre = organizaciones?.[0]?.name;
    return typeof nombre === 'string' && nombre.trim() ? nombre.trim() : null;
  } catch (_error) {
    // Si la lectura falla, se sigue sin nombre de empresa en vez de romper la
    // respuesta del chat.
    return null;
  }
}


// Lee el registro CRUDO de CostConfig del usuario (o null). Separado de
// getCostConfig para poder reutilizarlo también en la resolución del pago al
// camión (Decisión 9-B) sin duplicar el fetch.
async function fetchCostConfigRecord(base44, userEmail, activeProfileId) {
  try {
    const registros = await base44.entities.CostConfig.filter({ usuario: userEmail });
    if (registros.length > 0) {
      const targetProfileId = activeProfileId || '1';
      const exactMatch = registros.find((r: any) => (r.profile_id || '1') === targetProfileId);
      if (exactMatch) return exactMatch;
      // Do not fallback to registros[0] to maintain profile isolation
    }
  } catch (_error) {
    // si el fetch falla, se sigue sin registro en vez de romper la respuesta
  }
  return null;
}

function getCostConfig(record, clientCostConfig) {
  // Combinar los defaults, luego el del cliente (más fresco en UI), y finalmente
  // lo de la base de datos (p.ej. pago_camion_rpm que solo vive ahí si no se ha guardado en UI)
  // Pero priorizamos que si la BD no tiene costo_por_milla, se use el de la UI.
  const merged = { ...COSTCONFIG_DEFAULTS };
  if (clientCostConfig && typeof clientCostConfig === 'object') {
    Object.assign(merged, clientCostConfig);
  }
  if (record && typeof record === 'object') {
    // Solo sobreescribir con valores no nulos de la BD
    for (const key of Object.keys(record)) {
      if (record[key] != null) {
        merged[key] = record[key];
      }
    }
  }
  return merged;
}

// ─────────────────────────────────────────────────────────────────────────────
// PAGO AL CAMIÓN — Decisión 9-B. Persiste en CostConfig la primera vez que el
// usuario lo declara (resolveTruckPayment.shouldPersist); las siguientes
// veces se reutiliza desde el perfil y esta función no vuelve a escribir.
// ─────────────────────────────────────────────────────────────────────────────
async function persistPagoCamion(base44, userEmail, record, rpm, activeProfileId) {
  try {
    if (record && record.id) {
      await base44.entities.CostConfig.update(record.id, { pago_camion_rpm: rpm });
    } else {
      await base44.entities.CostConfig.create({ 
        usuario: userEmail, 
        pago_camion_rpm: rpm,
        profile_id: activeProfileId || '1'
      });
    }
  } catch (_error) {
    // Si falla el guardado, la respuesta de este turno sigue adelante con el
    // valor recién declarado; simplemente se volverá a preguntar la próxima
    // vez si el guardado no se pudo confirmar.
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HANDLER PRINCIPAL
// Flujo: auth → validar body → capHistory → CostConfig server-side →
// InvokeLLM (schema, +1 retry) → rate_check (piso/objetivo/veredicto en
// código, tabla-primero + cálculo-siempre — reglas-v3-multiestado) o general
// (wrap de respuesta_general) → siempre { content: string }.
// ─────────────────────────────────────────────────────────────────────────────
async function fetchDrivingMiles(
  base44: any,
  origin: string,
  destination: string,
): Promise<number | null> {
  try {

    const normalizeForMap = (loc: string) => {
      if (!loc || typeof loc !== 'string') return '';
      let norm = loc.trim();
      const lower = norm.toLowerCase();
      // Casos de "port" o "puerto" a secas
      if (lower === 'port' || lower === 'puerto' || lower === 'port, fl' || lower === 'puerto, fl') {
        return `Port Everglades, Fort Lauderdale, FL`;
      }
      // Casos críticos de puertos que igual necesitan ciudad para que Maps no falle
      if (lower.includes('mega rail') || lower.includes('garden city') || lower.includes('savannah port')) return `Georgia Ports Authority - Garden City Terminal, Savannah, GA`;
      if (lower.includes('ns rossville')) return `Norfolk Southern - Rossville Intermodal Facility, 2515 Highway 72, Rossville, TN`;
      if (lower.includes('m669') || lower.includes('port tampa bay')) return `Port Tampa Bay, 2999 Guy N Verger Blvd, Tampa, FL 33605`;
      if (lower.includes('fit') && (lower.includes('terminal') || lower.includes('lauderdale'))) return `Florida International Terminal, 4100 McIntosh Rd, Fort Lauderdale, FL 33316`;
      if (lower.includes('pet') || lower.includes('port everglades') || lower.includes('pev')) return `Port Everglades, Fort Lauderdale, FL`;
      if (lower.includes('pomtoc') || lower.includes('sfct') || lower.includes('port miami') || lower.includes('portmiami')) return `Port of Miami, Miami, FL`;
      // Diccionario de Parques Logísticos y Terminales
      if (lower.includes('o083') || (lower.includes('bnsf') && lower.includes('atlanta'))) return `Austell, GA`;
      if (lower === 'up' || lower === 'up rail' || lower === 'up, tx' || lower.includes('union pacific') || (lower.includes('up') && lower.includes('dallas'))) return `Wilmer, TX`;
      if (lower.includes('h572')) return `Elwood, IL`;
      if (lower.includes('wando') || lower.includes('wwt')) return `Mount Pleasant, SC`;
      return norm;
    };

    const normOrigin = normalizeForMap(origin);
    const normDest = normalizeForMap(destination);

    const cacheKey = `${normOrigin.toLowerCase().trim()}|${normDest.toLowerCase().trim()}`;
    try {
      const cached = await base44.entities.MilesCache.filter({ clave: cacheKey });
      if (cached.length > 0) {
        console.log(`[fetchDrivingMiles] Cache hit! ${cacheKey} = ${cached[0].millas} millas`);
        return cached[0].millas;
      }
    } catch (e) {
      console.log(`[fetchDrivingMiles] Error leyendo cache: ${e}`);
    }
    // --- NUEVO: Leer el archivo .env localmente de forma segura ---
    const envGetters = [
      () => Deno.readTextFileSync('./base44/functions/marketChat/.env'),
      () => Deno.readTextFileSync('./.env'),
      () => Deno.readTextFileSync('../.env'),
      () => Deno.readTextFileSync('../../.env'),
    ];
    let envLoaded = false;
    for (const getter of envGetters) {
      try {
        if (typeof Deno !== "undefined" && typeof Deno.readTextFileSync === "function") {
          const envText = getter();
          envText.split('\n').forEach((line: string) => {
            const [key, ...val] = line.split('=');
            if (key && val.length && typeof Deno !== "undefined" && Deno.env) {
                Deno.env.set(key.trim(), val.join('=').trim());
            }
          });
          envLoaded = true;
          break; // Éxito, no seguir probando
        }
      } catch (_) { }
    }
    console.log(`[fetchDrivingMiles] Env loaded manually: ${envLoaded}`);
    // --------------------------------------------------------------

    // Compatibilidad para leer la llave ya sea en Deno o en Node
    const apiKey = (typeof Deno !== 'undefined' && Deno.env?.get ? Deno.env.get("GOOGLE_MAPS_API_KEY") : undefined)
      || (typeof process !== 'undefined' && process.env?.GOOGLE_MAPS_API_KEY);
    console.log(`[fetchDrivingMiles] apiKey exists: ${!!apiKey}`);

    const url = new URL('https://maps.googleapis.com/maps/api/distancematrix/json');

    url.searchParams.set('origins', normOrigin);
    url.searchParams.set('destinations', normDest);
    url.searchParams.set('units', 'imperial');
    if (apiKey) url.searchParams.set('key', apiKey);

    console.log(`[fetchDrivingMiles] Calling GMaps with origins=${normOrigin}, destinations=${normDest}`);

    const res = await fetch(url.toString());
    if (!res.ok) {
      console.log(`[fetchDrivingMiles] HTTP Error: ${res.status}`);
      return null;
    }

    const data = await res.json();
    console.log(`[fetchDrivingMiles] GMaps Root Status: ${data.status}`);
    if (data.error_message) {
      console.log(`[fetchDrivingMiles] GMaps Error Message: ${data.error_message}`);
    }

    const element = data?.rows?.[0]?.elements?.[0];
    console.log(`[fetchDrivingMiles] GMaps Element Status: ${element?.status}`);

    if (element?.status !== 'OK') return null;

    // Extraer exactamente el texto de millas que arroja Google Maps en su UI
    if (element.distance.text) {
      const match = element.distance.text.match(/[\d,.]+/);
      if (match) {
        const millasCalculadas = Math.round(parseFloat(match[0].replace(/,/g, '')));
        try {
          // Rol de servicio: el cliente ya no puede escribir en MilesCache (solo admin),
          // así nadie puede envenenar las millas que usan todos los usuarios.
          await base44.asServiceRole.entities.MilesCache.create({ clave: cacheKey, millas: millasCalculadas });
        } catch (e) {
          console.log(`[fetchDrivingMiles] Error guardando cache: ${e}`);
        }
        return millasCalculadas;
      }
    }

    const millasCalculadasFallback = Math.round(element.distance.value / 1609);
    try {
      await base44.asServiceRole.entities.MilesCache.create({ clave: cacheKey, millas: millasCalculadasFallback });
    } catch (e) {
      console.log(`[fetchDrivingMiles] Error guardando cache: ${e}`);
    }
    return millasCalculadasFallback;


  } catch (error) {
    console.log(`[fetchDrivingMiles] Exception: ${error}`);
    return null;
  }
}

// CORS: igual que en translateChat, se refleja el Origin solo cuando es un
// origen propio de la app (nunca el comodín "*"), así un sitio ajeno no puede
// llamar a esta función desde el navegador de un visitante.
const ALLOWED_ORIGIN_SUFFIXES = ['.base44.app', '.base44.com'];
const ALLOWED_ORIGIN_PREFIXES = ['http://localhost:', 'http://127.0.0.1:'];

function corsHeadersFor(req: Request) {
  const origin = req.headers.get('Origin') || '';
  const allowed =
    !!origin &&
    (ALLOWED_ORIGIN_SUFFIXES.some((suffix) => origin.endsWith(suffix)) ||
      ALLOWED_ORIGIN_PREFIXES.some((prefix) => origin.startsWith(prefix)));

  return {
    ...(allowed ? { 'Access-Control-Allow-Origin': origin, 'Vary': 'Origin' } : {}),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
}

// ── FASE 3: CACHÉ EN MEMORIA Y MAPEOS ESTÁTICOS ──────────────────────────────
const STATE_NAMES_MAP: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri',
  MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont',
  VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
  DC: 'District of Columbia'
};
const STATE_CODES: Record<string, string> = {};
for (const [k, v] of Object.entries(STATE_NAMES_MAP)) {
  STATE_CODES[v.toLowerCase()] = k;
}

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

let stateMarketDataCache: CacheEntry<any[]> | null = null;
let containerRouteCache: CacheEntry<any[]> | null = null;
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutos de TTL en memoria

async function getCachedStateMarketData(base44: any, perf: PerfTracker): Promise<any[]> {
  const now = Date.now();
  if (stateMarketDataCache && stateMarketDataCache.expiresAt > now) {
    return stateMarketDataCache.data;
  }
  const raw = await perf.time('db.stateMarketData', () => base44.entities.StateMarketData.filter({}));
  const list = (raw && raw.length > 0) ? raw : [];
  stateMarketDataCache = { data: list, expiresAt: now + CACHE_TTL_MS };
  return list;
}

async function getCachedContainerRoutes(base44: any, perf: PerfTracker): Promise<any[]> {
  const now = Date.now();
  if (containerRouteCache && containerRouteCache.expiresAt > now) {
    return containerRouteCache.data;
  }
  try {
    const raw = await perf.time('db.containerRoute', () => base44.entities.ContainerRoute.filter({}));
    const list = (raw && raw.length > 0) ? raw : [];
    containerRouteCache = { data: list, expiresAt: now + CACHE_TTL_MS };
    return list;
  } catch (_err) {
    return [];
  }
}

// El handler recibe el tracker por parámetro (no global) para que requests
// concurrentes en la misma instancia Deno no mezclen sus tiempos.
async function handleMarketChat(req: Request, perf: PerfTracker, capture:(r:ChatReservation)=>void): Promise<Response> {
  // Cabeceras CORS por request: dependen del Origin que envía el navegador.
  const corsHeaders = corsHeadersFor(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  let locale: Locale = 'es';
  // F3: mensaje de la demo reservado (se devuelve si la respuesta falla).
  let cupoDemo: { release: () => Promise<void> } | null = null;
  try {
    const base44 = createClientFromRequest(req);

    let user;
    try {
      user = await perf.time('auth.me', () => base44.auth.me());
    } catch (_error) {
      return Response.json({ error: 'No autorizado' }, { status: 401, headers: corsHeaders });
    }
    if (!user) {
      return Response.json({ error: 'No autorizado' }, { status: 401, headers: corsHeaders });
    }

    // Control de plan en el servidor: la pantalla del navegador no autoriza nada.
    let access = await authorizePlanFeature(base44, user, 'chat');
    if (!access.allowed) {
      return Response.json({ error: access.error, code: access.code }, { status: 403, headers: corsHeaders });
    }

    let body;
    try {
      body = await req.json();
    } catch (_error) {
      return Response.json({ error: 'Cuerpo de la petición inválido' }, { status: 400, headers: corsHeaders });
    }

    const { messages, costConfig: clientCostConfig, locale: rawLocale, activeProfileId } = body || {};
    locale = resolveLocale(rawLocale);

    if (!isValidMessages(messages)) {
      return Response.json({ error: 'messages debe ser un array no vacío de objetos { role, content } con valores string' }, { status: 400, headers: corsHeaders });
    }

    const cappedMessages = capHistory(messages, HISTORY_CAP);

    if (JSON.stringify(cappedMessages).length > MAX_REQUEST_CHARS) {
      return Response.json({ error: 'La conversación es demasiado larga' }, { status: 400, headers: corsHeaders });
    }
    const reserved=await reserveChatWithRefresh(access,body.request_id,()=>authorizePlanFeature(base44,user,'chat',{fresh:true}));
    access=reserved.access;
    const quota=reserved.quota;
    if(!quota.allowed)return Response.json({code:quota.code,retryable:quota.code==='STALE_PAID_CREDIT',error:quota.code==='STALE_PAID_CREDIT'?(locale==='en'?'Your payment is still updating. Please retry; this attempt used no credit.':'Tu pago aún se está actualizando. Reintenta; este intento no consumió cupo.'):'No se pudo reservar este mensaje del cupo pagado.'},{status:quota.code==='CHAT_QUOTA_EXHAUSTED'?429:409,headers:corsHeaders});
    if(access.credit)capture({access,requestId:body.request_id});
    // F3: los mensajes de la demo se cuentan en el servidor (antes solo en la pantalla).
    // Los planes pagados ya tienen su cupo arriba (reserveChatWithRefresh).
    if (access.plan === 'demo') {
      const limitesPlan = await loadPlanLimits(base44.asServiceRole.entities);
      const cupo = await consumeUsage(liveBillingRedis, demoChatKey(user.email), limitFor(limitesPlan, 'demo', 'CHAT_MESSAGES'), DEMO_CHAT_TTL);
      if (!cupo.allowed) {
        return Response.json({
          code: 'DEMO_CHAT_LIMIT',
          error: locale === 'en'
            ? `You reached the ${cupo.limit} messages included in the demo. Activate a plan to keep chatting.`
            : `Llegaste a los ${cupo.limit} mensajes incluidos en la demo. Activa un plan para seguir usando el chat.`,
        }, { status: 429, headers: corsHeaders });
      }
      cupoDemo = cupo;
    }
    // Fase 3: Paralelizar lecturas iniciales independientes para reducir la latencia total
    // F6-01 Fase C: tarifas desde la base (caché 60 s; si falla, se quedan las actuales).
    let [costConfigRecord, organizationName, rawStateData, userProfileRecords] = await Promise.all([
      user ? perf.time('db.costConfig', () => fetchCostConfigRecord(base44, user.email, activeProfileId)) : Promise.resolve(null),
      perf.time('db.organizationName', () => getOrganizationName(base44, user.email)),
      getCachedStateMarketData(base44, perf),
      user ? perf.time('db.userProfile', () => base44.entities.UserProfile.filter({ usuario: user.email })) : Promise.resolve([]),
      // Va al final a propósito: no altera los 4 valores que se desestructuran arriba.
      perf.time('db.rates', () => ensureRatesFromDb(base44)),
    ]);

    const userRole = (userProfileRecords && userProfileRecords.length > 0 && userProfileRecords[0].rol) ? userProfileRecords[0].rol : 'dispatcher';

    // --- AUTO-FIX: Limpiar valores corruptos (como el 1838) del perfil ---
    if (user && costConfigRecord && costConfigRecord.pago_camion_rpm > 100) {
      await perf.time('db.costConfigFix', () => persistPagoCamion(base44, user.email, costConfigRecord, null, activeProfileId));
      costConfigRecord.pago_camion_rpm = null;
    }
    // ----------------------------------------------------------------------

    // Usuario que solo hizo el registro inicial (diésel, MPG y % conductor): su
    // calculadora ya está configurada; se completa el costo por milla con la misma fórmula.
    if (costConfigRecord) costConfigRecord = completarCostosIniciales(costConfigRecord);
    const costConfig = getCostConfig(costConfigRecord, clientCostConfig);

    let stateMarketData: any[] = [];
    if (rawStateData && rawStateData.length > 0) {
      stateMarketData = rawStateData.map((s: any) => ({
        ...s,
        state_code: s.state_code ? (STATE_CODES[s.state_code.trim().toLowerCase()] || s.state_code.trim().toUpperCase()) : s.state_code
      }));
    }

    // QA 4-dic: el detention del chat sale de la misma tabla que la tarjeta de cargos
    // (antes el chat decía $75/hr y la tarjeta $56/hr).
    const detentionTabla = detentionDeTabla(loadAccessorials('FL'));
    let systemContext = MESSAGES[locale].baseContext({
      freightKbVersion: FREIGHT_KB_VERSION,
      equipmentLines: EQUIPMENT_LINES,
      routeCountFl: getRouteCounts().fl,
      routeCountTx: getRouteCounts().tx,
      accessorialsLine: buildAccessorialsLine(locale),
      detentionStandard: detentionTabla ?? DETENTION.standard,
      detentionFreeHours: DETENTION.free_hours,
      detentionMin: DETENTION.min,
      detentionMax: DETENTION.max,
      deadheadOkPct: DEADHEAD_THRESHOLDS.ok_pct,
      deadheadConcerningPct: DEADHEAD_THRESHOLDS.concerning_pct,
      deadheadLongMiles: DEADHEAD_THRESHOLDS.long_deadhead_miles,
      deadheadExtraMin: DEADHEAD_THRESHOLDS.extra_rpm_min,
      deadheadExtraMax: DEADHEAD_THRESHOLDS.extra_rpm_max,
      hosDrivingHours: HOS_LIMITS.driving_hours,
      hosOnDutyHours: HOS_LIMITS.on_duty_hours,
      hosBreakMinutes: HOS_LIMITS.break_minutes,
      hosBreakAfterHours: HOS_LIMITS.break_after_hours,
      hos8Days: HOS_LIMITS.hours_8_days,
      hos7Days: HOS_LIMITS.hours_7_days,
    });
    if (organizationName) {
      systemContext += `\n\nEMPRESA DEL USUARIO: ${organizationName}`;
    }
    // F3-15 / QA: datos del Perfil personal, para responder "¿cuál es mi MC / DOT / teléfono?".
    const perfilPersonal = senderData({ userProfile: userProfileRecords?.[0], organizationName, user });
    const perfilPersonalTexto = `Nombre: ${perfilPersonal.nombre || 'no configurado'} | Teléfono: ${perfilPersonal.telefono || 'no configurado'} | MC: ${perfilPersonal.mc || 'no configurado'} | DOT: ${perfilPersonal.dot || 'no configurado'}`;
    systemContext += `\n\nPERFIL PERSONAL DEL USUARIO (Configuración → Perfil personal): ${perfilPersonalTexto}. Si pregunta por su MC, DOT, teléfono o nombre, respóndele con estos datos; si dice "no configurado", indícale que lo complete en Configuración → Perfil personal.`;

    // reglas-v3-multiestado Fase 6: costo_por_milla YA existía en CostConfig
    // (Calculadora) como contexto de rentabilidad; ahora ADEMÁS alimenta la
    // base "owner_operator" del veredicto por perfil (ver más abajo). Los
    // valores que se interpolan acá son exactamente los que entran al
    // conjunto autorizado de la frontera LLM/datos para "general" (Fase 7) —
    // el LLM puede repetirlos porque son dato real mostrado, no inventado.
    // Google Maps: si hay origen y destino pero no millas → calculamos automático
    let costConfigValuesShown: Array<number | null | undefined> = [];
    let costoPorMillaPropio: number | null = null;

    // Parseamos explícitamente porque desde el frontend a veces llega como string "3.38"
    const parsedCpm = costConfig?.costo_por_milla != null ? Number(costConfig.costo_por_milla) : NaN;

    // REGLA CORREGIDA: el registro debe existir Y tener costo_por_milla configurado.
    // Un registro vacío (creado en onboarding con solo defaults) NO cuenta como configurado.
    const isCalculatorConfigured = costConfigRecord != null && costConfigRecord.costo_por_milla != null;
    console.log(`[DEBUG] user=${user.email} | costo_por_milla=${costConfigRecord?.costo_por_milla} | isCalculatorConfigured=${isCalculatorConfigured}`);


    if (costConfig && !isNaN(parsedCpm)) {
      costoPorMillaPropio = parsedCpm;
      const diesel = costConfig.diesel_precio != null ? Number(costConfig.diesel_precio) : COSTCONFIG_DEFAULTS.diesel_precio;
      const mpg = costConfig.mpg != null ? Number(costConfig.mpg) : COSTCONFIG_DEFAULTS.mpg;
      const objetivo = costConfig.tarifa_objetivo != null ? Number(costConfig.tarifa_objetivo) : COSTCONFIG_DEFAULTS.tarifa_objetivo;
      const breakEven = costConfig.tarifa_break_even != null ? Number(costConfig.tarifa_break_even) : null;

      costConfigValuesShown = [diesel, mpg, parsedCpm, breakEven, objetivo];
      systemContext += `\n\nDATOS DE LA CALCULADORA DEL USUARIO (Costos propios del carrier):
- Costo por milla propio (CPM): $${parsedCpm.toFixed(2)}/mi
- Tarifa break-even: $${breakEven ? `$${breakEven.toFixed(2)}/mi` : 'N/A'}
- Tarifa objetivo propia: $${objetivo}/mi
- Diésel: $${diesel}/gal | MPG: ${mpg}
REGLA CRÍTICA: Si el usuario pregunta cuál es el costo por milla, CPM o costo de operación, responde usando DIRECTAMENTE su costo por milla de la calculadora ($${parsedCpm.toFixed(2)}/mi). NO confundas "costo por milla" con las tarifas o RPM de venta de mercado de los equipos, y responde únicamente lo que pregunta.`;
    }


    let marketText = "\n\nDATOS DE MERCADO ACTUALES (Promedios RPM base, usa estos valores si preguntan genéricamente):\n";
    
    // Agregamos los accesoriales por defecto de FL para preguntas generales
    const defaultAccFL = loadAccessorials('FL');
    systemContext += `\n\nCARGOS ACCESORIALES ESTÁNDAR (Base de datos): \nFlorida: ${defaultAccFL.map(a => `${a.concepto}: ${a.monto}`).join(' | ')}`;

    if (costConfigRecord && costConfigRecord.custom_accessorials_active && costConfigRecord.custom_accessorials_text) {
      systemContext += `\n\nCARGOS ACCESORIALES PERSONALIZADOS DEL USUARIO (si el usuario te pregunta por el valor de un cargo, responde usando ESTOS datos prioritariamente):\n${costConfigRecord.custom_accessorials_text}`;
    }

    // E5: todo lo que sigue responde UNA petición. Si el mensaje trae varias, se
    // vuelve a llamar por cada una (sin dividir otra vez) y se unen las respuestas.
    // Cada parte pasa por su propio bloqueo de cifras (E10).
    const procesar = async (cappedMessages: any[], permitirDivision = true): Promise<Response> => {
    const prompt = buildExtractionPrompt(systemContext, cappedMessages, locale);
    const raw = await perf.time('llm.extract', () => extractWithRetry(base44, prompt));

    // QA 7-dic: cuando hace falta una respuesta en texto y la primera lectura de la IA no
    // la trajo (cuentas con cargos, peso, horas), se le pide solo la respuesta.
    const respuestaGeneralDeRespaldo = async (_mensajes: any[], nota = '') => {
      try {
        const r: any = await perf.time('llm.general', () => base44.asServiceRole.integrations.Core.InvokeLLM({
          prompt: `${prompt}\n\n=== TAREA ===\nResponde SOLO en respuesta_general la pregunta del último mensaje del Dispatcher, siguiendo las reglas de arriba (TONO, CUENTAS, PREGUNTAS OPERATIVAS, COMPARACIONES, GLOSARIO, PESOS LEGALES). Si haces una cuenta, lista cada operación en pasos_calculo.${nota ? `\n\n${nota}` : ''}`,
          response_json_schema: {
            type: 'object',
            properties: {
              respuesta_general: { type: 'string' },
              pasos_calculo: EXTRACTION_SCHEMA.properties.pasos_calculo,
            },
            required: ['respuesta_general'],
          },
        }));
        return r && typeof r.respuesta_general === 'string' && r.respuesta_general.trim() ? r : null;
      } catch (_e) { return null; }
    };

    if (!raw) {
      return access.credit?Response.json({error:'No se pudo generar una respuesta.',code:'AI_RESPONSE_UNAVAILABLE'},{status:503,headers:corsHeaders}):Response.json({content:safeFallbackContent(locale)});
    }

    // QA 7-dic: una tarifa promedio que nombra estados ("AL dryvan", "Florida y GA") se
    // responde de una vez con esos estados; no se divide (la IA completaba estados de
    // mensajes anteriores).
    const msgParaDividir = ultimoMensajeDelDispatcher(cappedMessages);
    const promedioConEstados = esConsultaRatePromedio(msgParaDividir) && estadosDelMensaje(msgParaDividir).length > 0;
    // QA 7-dic (2ª ronda): si pide una ruta Y un promedio, son dos consultas distintas.
    const subsDeLaIA = subPeticionesValidas(raw.sub_peticiones);
    const mezclaConsultas = subsDeLaIA.some((sub) => !esConsultaRatePromedio(sub));
    const subPeticiones = permitirDivision && (!promedioConEstados || mezclaConsultas) ? subsDeLaIA : [];
    if (subPeticiones.length > 1) {
      const historialPrevio = cappedMessages.slice(0, -1);
      const partes: any[] = [];
      for (const sub of subPeticiones) {
        const res = await procesar([...historialPrevio, { role: 'user', content: sub }], false);
        try { partes.push(await res.json()); } catch (_e) { /* parte sin respuesta: se omite */ }
      }
      const unida = unirRespuestas(partes);
      if (unida.content) return Response.json(unida, { headers: corsHeaders });
    }

    let intent = resolveIntent(raw.intent, cappedMessages);

    // G3 (plan 3-dic): si el asistente acaba de preguntar un valor para una plantilla
    // («nombre») y el usuario responde corto ("pon el valor 300"), sigue el correo.
    {
      const previa = cappedMessages.slice(0, -1).reverse().find((m: any) => m.role === 'assistant')?.content || '';
      const respuestaCorta = ultimoMensajeDelDispatcher(cappedMessages).trim().length <= 80;
      if (intent !== 'draft_email' && respuestaCorta && /plantilla|template/i.test(previa) && /«[^»]+»/.test(previa)) intent = 'draft_email';
    }

    // INTERCEPTOR: Si el usuario no ha configurado sus costos en la calculadora (ha dejado
    // los valores predeterminados y no tiene costo por milla) y NO es una consulta de millas,
    // bloqueamos el chat y le devolvemos el mensaje indicándole que lo haga.
    if (intent !== 'ask_miles' && !isCalculatorConfigured) {
      return Response.json({ content: MESSAGES[locale].missingCostConfig.content });
    }
    
    // --- Validación determinista de presencia ---
    // Si la IA extrajo un número que no está en el mensaje del usuario (o en el historial reciente para heredados), lo descartamos.
    const ultimoMsg = ultimoMensajeDelDispatcher(cappedMessages);
    // QA 4-dic: "1k", "3k", "44k" se leen como 1000, 3000, 44000 (antes se descartaban).
    const msgSinComas = normalizarNumerosK(ultimoMsg).replace(/,/g, '');
    const historialCompletoSinComas = normalizarNumerosK(cappedMessages.map(m => m.content).join(' ')).replace(/,/g, '');

    if (raw.pago_camion != null && !historialCompletoSinComas.includes(raw.pago_camion.toString())) {
      raw.pago_camion = null;
    }
    // QA 4-dic: el pago al camión solo vale si el usuario dice que ÉL le paga al
    // camión/conductor en este mensaje. Lo que paga el broker no es pago al camión.
    if (raw.pago_camion != null && !mencionaPagoAlCamion(ultimoMsg)) {
      raw.pago_camion = null;
    }
    // Solo preservar la tarifa ofrecida si el usuario la MENCIONÓ EXPLÍCITAMENTE en este ÚLTIMO mensaje.
    // Esto asegura que si el usuario añade un accesorial ("add pre pull") sin repetir la tarifa,
    // se le muestre la tarjeta con los 3 escenarios (tarjeta de veredicto) en lugar de un solo semáforo.
    // QA 7-dic: si el usuario corrige otro dato de la MISMA carga y pregunta si sigue
    // valiendo la pena, se conserva la oferta de la cotización anterior.
    const ofertaAnterior = [...cappedMessages].slice(0, -1).reverse().find((m: any) => m.role === 'assistant' && m.structuredData?.calculo)?.structuredData?.calculo?.tarifaOfrecida;
    const nombraOtroLugar = [raw.origen, raw.destino].some((l) => {
      const ciudad = String(l || '').split(',')[0].trim().toLowerCase();
      return ciudad.length > 2 && ultimoMsg.toLowerCase().includes(ciudad);
    });
    // QA 7-dic (2ª ronda): si la IA entiende que el mensaje sigue la MISMA carga ("¿sigue
    // valiendo si son 2 stops?") y conserva su oferta, el código solo revisa que sea la
    // oferta anterior y que el mensaje no traiga otro lugar ni otro monto.
    const mismaCargaSinMontoNuevo = typeof ofertaAnterior === 'number' && ofertaAnterior > 0
      && !nombraOtroLugar && !/\$\s*\d|\d{3,}/.test(msgSinComas);
    const correccionDeLaMismaCarga = mismaCargaSinMontoNuevo && preguntaSiSigueValiendo(ultimoMsg);
    // QA 7-dic (2ª ronda): si el usuario responde una pregunta de TruckyAI (ej. el equipo),
    // la consulta original sigue con la oferta que dio en ese mensaje.
    const preguntaPrevia = [...cappedMessages].slice(0, -1).reverse().find((m: any) => m.role === 'assistant');
    const idxPregunta = preguntaPrevia ? cappedMessages.lastIndexOf(preguntaPrevia) : -1;
    const mensajeOriginal = idxPregunta > 0 ? String([...cappedMessages].slice(0, idxPregunta).reverse().find((m: any) => m.role === 'user')?.content || '') : '';
    const respondeUnaPregunta = !!preguntaPrevia && !preguntaPrevia.structuredData?.calculo
      && /\?/.test(String(preguntaPrevia.content || '')) && !/\d/.test(ultimoMsg) && !nombraOtroLugar;
    const ofertaDelMensajeOriginal = respondeUnaPregunta ? montoUnicoSinUnidad(mensajeOriginal) : null;
    if (raw.tarifa_ofrecida != null && !msgSinComas.includes(raw.tarifa_ofrecida.toString())
      && !(mismaCargaSinMontoNuevo && Number(raw.tarifa_ofrecida) === Number(ofertaAnterior))
      && !(ofertaDelMensajeOriginal != null && Number(raw.tarifa_ofrecida) === ofertaDelMensajeOriginal)) {
      raw.tarifa_ofrecida = null;
    }
    if (raw.tarifa_ofrecida == null && correccionDeLaMismaCarga) raw.tarifa_ofrecida = ofertaAnterior;
    if (raw.tarifa_ofrecida == null && ofertaDelMensajeOriginal != null) raw.tarifa_ofrecida = ofertaDelMensajeOriginal;

    // INTERCEPTOR EXPLICITO: Si el usuario pide "semáforo", forzamos anular la oferta
    // para que la interfaz renderice los 3 escenarios generales en lugar de evaluar una oferta puntual.
    if (ultimoMsg.toLowerCase().includes('semaforo') || ultimoMsg.toLowerCase().includes('semáforo')) {
      raw.tarifa_ofrecida = null;
    }


    if (raw.millas_ida != null && !msgSinComas.includes(raw.millas_ida.toString())) {
      raw.millas_ida = null; // Descarta las millas inventadas por la IA para que entre Google Maps
    }
    // QA 7-dic: un mismo número no puede ser a la vez la oferta y las millas
    // ("tampa to nashvile 2400 flatbed": 2400 es la oferta).
    if (raw.millas_ida != null && raw.tarifa_ofrecida != null && Number(raw.millas_ida) === Number(raw.tarifa_ofrecida)) {
      raw.millas_ida = null;
    }
    // La IA a veces devuelve 0 cuando no sabe las millas: 0 no es un dato del usuario.
    if (typeof raw.millas_ida !== 'number' || !(raw.millas_ida > 0)) raw.millas_ida = null;
    // QA 7-dic (2ª ronda): las millas del usuario se escriben con su unidad. Un número
    // suelto junto a la ruta ("Dallas a Houston dry van 900") es lo que pagan.
    if (raw.millas_ida != null && !millasConUnidad(ultimoMsg, raw.millas_ida)) {
      if (raw.tarifa_ofrecida == null && raw.millas_ida >= 100 && montoUnicoSinUnidad(ultimoMsg) === raw.millas_ida) raw.tarifa_ofrecida = raw.millas_ida;
      raw.millas_ida = null;
    }
    // Si quedan millas aquí, las escribió el usuario (las de Google Maps se calculan después).
    const millasDelUsuario = raw.millas_ida != null;

    // QA 7-dic (2ª ronda): una oferta con su ruta y sin las millas es una cotización: las
    // millas las calcula el sistema (la IA las inventaba y la cifra quedaba bloqueada).
    if (intent === 'general' && raw.origen && raw.destino && raw.millas_ida == null && !esConsultaOperativa(ultimoMsg)
      && (raw.tarifa_ofrecida != null || montoUnicoSinUnidad(ultimoMsg) != null)) {
      intent = 'rate_check';
      if (raw.tarifa_ofrecida == null) raw.tarifa_ofrecida = montoUnicoSinUnidad(ultimoMsg);
    }
    // Pedir una plantilla es un correo (la IA a veces la inventaba como respuesta general).
    if (intent === 'general' && /\b(plantilla|template)\b/i.test(ultimoMsg)) intent = 'draft_email';

    // QA 4-dic (Backlog): "Port"/"Puerto" a secas = puerto principal del estado del otro
    // punto. Lo decide el código; antes dependía de la IA ("Port, FL" o "Port, GA").
    // QA 7-dic: si el usuario nombró una terminal (SFCT, POMTOC, FIT, PET, M669, NS
    // Rossville, BNSF, APM Mobile, Port NOL, Garden City), el origen o destino lleva
    // siempre su nombre fijo, sin depender de cómo lo interprete la IA.
    {
      const t = terminalesDelMensaje(ultimoMsg);
      if (t.origen) raw.origen = t.origen;
      if (t.destino) raw.destino = t.destino;
    }
    // Solo estos lugares (los que eran "Port" a secas) se miden desde el puerto.
    const puertosResueltos = new Set<string>();
    {
      const o = puertoSinNombre(raw.origen, raw.destino);
      const d = puertoSinNombre(raw.destino, raw.origen);
      if (o) { raw.origen = o; puertosResueltos.add(o); }
      if (d) { raw.destino = d; puertosResueltos.add(d); }
    }
    // Google Maps mide desde la terminal que nombró el usuario (NS Rossville, BNSF T926…)
    // y no desde el centro de la ciudad.
    const millasGoogle = (origen: unknown, destino: unknown) => {
      const paraMapa = (l: unknown) => {
        if (typeof l === 'string' && puertosResueltos.has(l)) return MAPA_PUERTO_PRINCIPAL[l.toLowerCase().trim()] || l;
        return lugarParaMapa(l, ultimoMsg);
      };
      return fetchDrivingMiles(base44, paraMapa(origen), paraMapa(destino));
    };

    // U5 (QA): millas de deadhead (vacías hasta el pickup). Se suman al cálculo
    // para que el RPM sea el real: "40 miles deadhead", "deadhead de 40", "40 millas vacías".
    const dhMatch =
      String(msgSinComas || '').match(/(?:deadhead|dead\s*head|\bdh\b|millas\s*vac[ií]as|empty\s*miles)\s*(?:of|de|:|=)?\s*(\d{1,4})/i) ||
      String(msgSinComas || '').match(/(?<![$\d.])(\d{1,4})\s*(?:mi|mi\.|miles|millas)?\s*(?:of\s*|de\s*)?(?:deadhead|dead\s*head|dh\b|vac[ií]as|en\s*vac[ií]o|empty\s*miles)/i);
    const millasDeadhead = dhMatch ? Number(dhMatch[1]) : 0;
    // Si la IA tomó el número del deadhead como millas cargadas, se descarta.
    if (millasDeadhead > 0 && Number(raw.millas_ida) === millasDeadhead) {
      raw.millas_ida = null;
    }

    // Si el usuario solo pide millas, omitimos las validaciones de equipo y respondemos de inmediato.
    if (intent === 'ask_miles') {
      if (!raw.millas_ida && raw.origen && raw.destino) {
        raw.millas_ida = await perf.time('maps.miles', () => millasGoogle(raw.origen, raw.destino));
      }
      
      const permitidasMiles = new Set<number>();
      let responseText = '';
      if (raw.millas_ida != null) {
        responseText = locale === 'en'
          ? `📍 **From ${raw.origen} to ${raw.destino}**\nDistance: approximately **${raw.millas_ida} miles**.`
          : `📍 **De ${raw.origen} a ${raw.destino}**\nDistancia: **${raw.millas_ida} millas** aproximadamente.`;
        permitidasMiles.add(raw.millas_ida);
      } else {
        responseText = locale === 'en'
          ? `I couldn't calculate the miles for that route. Please verify the city names or provide a valid ZIP code.`
          : `No pude calcular las millas para esa ruta. Por favor, verifica las ciudades o incluye el código postal.`;
      }
      
      const conFronteraVerificada = (texto: string, permitidas: Set<number>): string => {
        const userNumbers = extractNumericTokens(ultimoMensajeDelDispatcher(cappedMessages));
        for (const n of userNumbers) permitidas.add(n);
        const chequeo = assertNoInventedFigures(texto, permitidas);
        return chequeo.ok ? texto : buildBoundaryFallbackMarkdown(locale);
      };
      
      return Response.json({ content: conFronteraVerificada(responseText, permitidasMiles) });
    }

    // ── CONSULTA PURA DE ACCESORIAL ────────────────────────────────────────────
    // Si el usuario pregunta el precio de un accesorial (pre-pull, hazmat, etc.)
    // SIN mencionar una ruta específica → responde solo con el valor en texto.
    // Si menciona una ruta + accesorial → deja que fluya al rate_check normal
    // para que aparezca la tarjeta con el total sumado.
    // ── CONSULTA DE ACCESORIAL ────────────────────────────────────────────────
    // QA 7-dic: solo cuentan los cargos que el usuario nombró en su mensaje (antes salía
    // "Detention" en una pregunta de TONU porque la IA lo agregaba).
    let triggers = (Array.isArray(raw.accessorial_triggers) ? [...raw.accessorial_triggers] : [])
      .filter((t: unknown) => cargoMencionado(ultimoMsg, t));

    // Detectar si el usuario está preguntando por el valor o si es conceptual
    const esPreguntaPrecio = esPreguntaDePrecioOValor(ultimoMsg);
    const esConceptual = esConsultaConceptualAccesorial(ultimoMsg);

    // Si el mensaje actual menciona explícitamente algún accesorial en el texto (ej. "detetion", "prepull"),
    // asegurar que esté en triggers
    const accesorialEnTexto = extraerAccesorialDeTexto(ultimoMsg);
    if (accesorialEnTexto && !triggers.includes(accesorialEnTexto)) {
      triggers.push(accesorialEnTexto);
      // QA 9-dic: también llega a la cotización ("¿sigue valiendo si son 2 stops?").
      const delaIA = Array.isArray(raw.accessorial_triggers) ? raw.accessorial_triggers : [];
      if (!delaIA.includes(accesorialEnTexto)) raw.accessorial_triggers = [...delaIA, accesorialEnTexto];
    }

    // Si no tiene triggers pero es una consulta de precio o conceptual sobre accesoriales
    // y no hay ruta de transporte específica (sin origen ni destino), hereda del historial:
    if (triggers.length === 0 && (esPreguntaPrecio || esConceptual) && !raw.origen && !raw.destino) {
      const inheritedAcc = extraerAccesorialDelHistorial(cappedMessages);
      if (inheritedAcc) {
        triggers.push(inheritedAcc);
      }
    }

    // Si hay accesoriales identificados y no es una cotización de ruta:
    // QA 4-dic: la tarjeta de "solo precio" es para "¿cuánto es el detention?". Si el
    // usuario trae sus números (50/hr, 5h20m) o pregunta otra cosa del cargo, responde
    // la IA con la cuenta o la explicación. Nunca reemplaza un correo.
    const traeNumerosPropios = extractNumericTokens(normalizarNumerosK(ultimoMsg)).length > 0;
    if (triggers.length > 0 && !raw.origen && !raw.destino && intent !== 'rate_check' && intent !== 'draft_email') {
      let tieneRespuestaIA = typeof raw.respuesta_general === 'string' && raw.respuesta_general.trim().length > 0;
      const soloPidePrecio = (esPreguntaPrecio || raw.accessorial_query_mode === 'price_only') && !traeNumerosPropios && !esConceptual;
      // QA 7-dic: "50/hr, 5h20min, how much i bill" es una cuenta: si la IA no trajo la
      // respuesta, se le pide (en vez de mostrar la tarjeta del cargo).
      if (!soloPidePrecio && !tieneRespuestaIA && traeNumerosPropios) {
        const r = await respuestaGeneralDeRespaldo(cappedMessages);
        if (r) { raw.respuesta_general = r.respuesta_general; raw.pasos_calculo = r.pasos_calculo; tieneRespuestaIA = true; }
      }
      if (!soloPidePrecio && (tieneRespuestaIA || esConceptual)) {
        // Explicación, pregunta compuesta o cuenta con sus números → responde la IA.
        intent = 'general';
        raw.accessorial_query_mode = 'none';
      } else {
        // Pregunta puntual por el valor (o nombra el cargo a secas) → tarjeta del cargo.
        raw.accessorial_query_mode = 'price_only';
      }
    }

    const accessorialMode = typeof raw.accessorial_query_mode === 'string'
      ? raw.accessorial_query_mode
      : 'none';

    console.log(`[DEBUG accesorial] triggers=${JSON.stringify(triggers)} | mode=${accessorialMode} | intent=${intent} | conceptual=${esConceptual} | precio=${esPreguntaPrecio}`);

    const esConsultaPuraAccesorial = triggers.length > 0 && accessorialMode === 'price_only' && !esConceptual;

    if (esConsultaPuraAccesorial) {
      const itemsFL = loadAccessorials('FL' as any);
      const customAccessorialsText = costConfigRecord?.custom_accessorials_active ? costConfigRecord.custom_accessorials_text : null;
      
      const mergedItems = customAccessorialsText ? applyCustomAccessorials(itemsFL, customAccessorialsText) : itemsFL;
      const matchedItems = filterAccessorialsByTriggers(mergedItems, triggers);

      const lineas: string[] = [];
      if (locale === 'en') {
        lineas.push(`💰 **Accessorial fees for: ${triggers.join(', ')}**\n`);
      } else {
        lineas.push(`💰 **Cargos accesoriales para: ${triggers.join(', ')}**\n`);
      }

      if (matchedItems.length > 0) {
        const uniqueItems: typeof matchedItems = [];
        const seen = new Set<string>();
        for (const a of matchedItems) {
          const key = `${a.concepto}|${a.monto}`;
          if (!seen.has(key)) {
            seen.add(key);
            uniqueItems.push(a);
          }
        }
        
        for (const a of uniqueItems) {
          const customFlag = a.isCustom 
            ? (locale === 'en' ? " *(Custom)*" : " *(Personalizado)*") 
            : "";
          const montoTexto = traducirEtiqueta(a.monto, locale);
          lineas.push(`- ${a.concepto}${customFlag}: **${montoTexto}**`);
        }
        // QA 7-dic: si la tabla no trae un valor en dólares para ese cargo, se dice y se
        // sugiere confirmarlo, en vez de dejar la respuesta incompleta.
        if (uniqueItems.some((a) => !/\$\s*\d/.test(String(a.monto || '')))) {
          lineas.push(locale === 'en'
            ? `\nThat fee has no dollar amount in the rate table. Confirm it with your broker or the steamship line before quoting.`
            : `\nEse cargo no tiene un valor en dólares en la tabla de tarifas. Confírmalo con el broker o la naviera antes de cotizar.`);
        }
      } else {
        if (locale === 'en') {
          lineas.push(`I don't have a standard rate for that accessorial fee.`);
          lineas.push(`I recommend confirming the amount directly with your broker.`);
        } else {
          lineas.push(`No tengo una tarifa estándar registrada para ese cargo.`);
          lineas.push(`Te recomiendo confirmar el monto con tu broker directamente.`);
        }
      }

      return Response.json({ content: lineas.join('\n') });
    }


    console.log(`[entry] Extracted: intent=${intent}, origen=${raw.origen}, destino=${raw.destino}, millas=${raw.millas_ida}`);

    const esPreguntaNacional = esPreguntaTarifaNacional(ultimoMsg);
    let esConsultaPromedio = esConsultaRatePromedio(ultimoMsg);
    // QA 7-dic (2ª ronda): "tarifa de Dallas a Houston" es una ruta, no un promedio.
    if (esConsultaPromedio && !esPreguntaNacional && !/promedio|average|referencia|reference/i.test(ultimoMsg)
      && raw.origen && raw.destino && esRutaExplicita(ultimoMsg, raw.origen, raw.destino) === true) {
      esConsultaPromedio = false;
    }

    // QA 7-dic: un mensaje corto que sigue una tarifa promedio ("y para reefer?", "y en
    // flatbed?") es la misma consulta con otro equipo, de los mismos lugares. Antes se
    // tomaba como una ruta (semáforo de Oklahoma → Arkansas) o se preguntaba de nuevo.
    let estadosDeLaRespuestaAnterior: string[] = [];
    let continuaNacional = false;
    {
      const respuestaAnterior = String([...cappedMessages].slice(0, -1).reverse().find((m: any) => m.role === 'assistant')?.content || '');
      const eraPromedio = /tarifas? de referencia|reference rates?/i.test(respuestaAnterior);
      // Solo es seguimiento si el mensaje no nombra ningún lugar (ni estado ni ciudad):
      // "de miami a tampa" es una ruta nueva, no la tarifa de Oklahoma con otro equipo.
      const nombraUnLugar = [raw.origen, raw.destino].some((l) => {
        const ciudad = String(l || '').split(',')[0].trim().toLowerCase();
        return ciudad.length > 2 && ultimoMsg.toLowerCase().includes(ciudad);
      });
      const esSeguimientoCorto = ultimoMsg.trim().length <= 60 && !/\d/.test(ultimoMsg)
        && estadosDelMensaje(ultimoMsg).length === 0 && !nombraUnLugar;
      if (eraPromedio && esSeguimientoCorto && !esPreguntaNacional) {
        esConsultaPromedio = true;
        intent = 'rate_check';
        continuaNacional = /\((Nacional|National)\)/i.test(respuestaAnterior);
        estadosDeLaRespuestaAnterior = continuaNacional ? [] : estadosDelMensaje(respuestaAnterior);
      }
    }

    // E3/E4 (plan 3-dic): dos lugares sin conector entre ellos NO son una ruta
    // ("tarifa promedio en Florida y Arizona"): se responde la referencia de cada uno
    // y se pregunta si también quiere la ruta. Lo decide el código, no la IA.
    let lugaresSueltos: string[] | null = null;
    let incluirNacional = false;
    const traeMillasEscritas = /\d[\d.]*\s*(mi\b|millas|miles)/i.test(ultimoMsg);
    if (
      intent === 'rate_check' && raw.origen && raw.destino && String(raw.destino).toUpperCase() !== 'US' &&
      raw.equipo !== 'drayage' && !traeMillasEscritas &&
      esRutaExplicita(ultimoMsg, raw.origen, raw.destino) === false
    ) {
      lugaresSueltos = [String(raw.origen), String(raw.destino)];
      incluirNacional = pideNacional(ultimoMsg);
      raw.destino = null;
      raw.millas_ida = null;
    }

    // QA 4-dic: "fl to tx" (dos estados, sin ciudades) no es una ruta medible: se dan
    // las referencias de cada estado y el promedio nacional, sin inventar una ciudad.
    const estadosRuta = intent === 'rate_check' && !lugaresSueltos && !traeMillasEscritas ? rutaEntreEstados(ultimoMsg) : null;
    if (estadosRuta) {
      lugaresSueltos = estadosRuta.map((c) => `${nombreDeEstado(c)}, ${c}`);
      incluirNacional = true;
      raw.origen = lugaresSueltos[0];
      raw.destino = null;
      raw.millas_ida = null;
    }

    // QA 7-dic: en una tarifa promedio, mandan los estados que el usuario nombró en este
    // mensaje, no los de mensajes anteriores.
    const estadosDelMensajeActual = esConsultaPromedio && !esPreguntaNacional ? estadosDelMensaje(ultimoMsg) : [];
    const estadosPedidos = estadosDelMensajeActual.length > 0 ? estadosDelMensajeActual : estadosDeLaRespuestaAnterior;
    if (continuaNacional) {
      lugaresSueltos = null;
      raw.origen = null;
      raw.destino = 'US';
      raw.millas_ida = null;
    }
    if (estadosPedidos.length > 0) {
      intent = 'rate_check';
      const lugares = estadosPedidos.map((c) => `${nombreDeEstado(c)}, ${c}`);
      if (lugares.length === 1) { raw.origen = lugares[0]; lugaresSueltos = null; }
      else { lugaresSueltos = lugares; raw.origen = lugares[0]; }
      raw.destino = null;
      raw.millas_ida = null;
    }

    if (esPreguntaNacional && !lugaresSueltos) {
      intent = 'rate_check';
      raw.origen = null;
      raw.destino = 'US';
      raw.millas_ida = null;
    } else if (raw.origen && raw.destino && raw.origen.toLowerCase().trim() === raw.destino.toLowerCase().trim()) {
      raw.destino = null;
      raw.millas_ida = null;
    }

    // QA 7-dic: herencia inteligente del equipo. La IA lee la conversación y decide si
    // este mensaje continúa el tema anterior (hereda) o es una consulta nueva ("unknown",
    // y se pregunta). El código no decide: solo revisa que el equipo heredado lo haya
    // escrito el usuario (no las opciones de una pregunta de Trucky) y que en una tarifa
    // promedio no sea contenedor, porque el reporte de mercado no tiene ese promedio.
    if (raw.equipo) raw.equipo = String(raw.equipo).toLowerCase().trim().replace(/[\s-]+/g, '_');
    const equipoEnUltimoMensaje = extraerEquipoDeTexto(ultimoMsg);
    if (equipoEnUltimoMensaje) {
      raw.equipo = equipoEnUltimoMensaje;
    } else if (raw.equipo && raw.equipo !== 'unknown') {
      const dichoPorElUsuario = cappedMessages.some((m: any) =>
        m.role === 'user' && extraerEquipoDeTexto(String(m.content || '').toLowerCase()) === raw.equipo);
      if (!dichoPorElUsuario) raw.equipo = 'unknown';
      else if (esConsultaPromedio && raw.equipo === 'drayage') raw.equipo = 'unknown';
      // QA 7-dic: una RUTA escrita en este mensaje sin equipo es una consulta nueva: se
      // pregunta el equipo. La herencia queda para los seguimientos que no nombran lugares
      // ("¿y si le sumo hazmat?"); "¿y flatbed?" trae su propio equipo.
      else if (!esConsultaPromedio && raw.origen && raw.destino && String(raw.destino).toUpperCase() !== 'US') {
        const nombraLaRuta = [raw.origen, raw.destino].some((l) => {
          const ciudad = String(l || '').split(',')[0].trim().toLowerCase();
          return ciudad.length > 2 && ultimoMsg.toLowerCase().includes(ciudad);
        });
        if (nombraLaRuta) raw.equipo = 'unknown';
      }
    }


    // QA 7-dic (2ª ronda): en rutas solo se cotizan dry van, reefer y flatbed.
    if (intent === 'rate_check' && !esConsultaPromedio && raw.origen && raw.destino && String(raw.destino).toUpperCase() !== 'US'
      && (raw.equipo === 'step_deck' || raw.equipo === 'power_only')) {
      const eq = raw.equipo === 'step_deck' ? 'step deck' : 'power only';
      return Response.json({ content: locale === 'en'
        ? `I don't have route rates for ${eq}. For routes I work with dry van, reefer and flatbed (and containers). If it's one of those, tell me and I'll quote it.`
        : `No tengo tarifas de rutas en ${eq}. En rutas trabajo con dry van, reefer y flatbed (y contenedores). Si es uno de esos, dímelo y te la cotizo.` });
    }

    // --------------------------------------------------- 

    // Google Maps: si hay origen y destino pero no millas → calculamos automático.
    // Va aquí porque necesita que `raw` e `intent` ya estén declarados.
    // Usamos !raw.millas_ida para cubrir null, undefined, y 0 (que a veces el LLM arroja si no sabe).
    if (intent === 'rate_check' && !raw.millas_ida && raw.origen && raw.destino) {
      raw.millas_ida = await perf.time('maps.miles', () => millasGoogle(raw.origen, raw.destino));
    }

    // reglas-v3-multiestado Fase 7 (criterio 4): validador automático de la
    // frontera LLM/datos. Corre SIEMPRE, para toda respuesta, justo antes de
    // devolverla — no es opcional ni depende del intent. Si aparece una cifra
    // fuera del conjunto autorizado, la respuesta NUNCA sale cruda: se
    // reemplaza por `buildBoundaryFallbackMarkdown()`.
    const conFronteraVerificada = (texto: string, permitidas: Set<number>): string => {
      // Los números tipeados por el usuario en el turno actual o mensajes recientes siempre están autorizados.
      for (const m of cappedMessages) {
        if (m.role === 'user' && m.content) {
          const userNumbers = extractNumericTokens(normalizarNumerosK(m.content));
          for (const n of userNumbers) permitidas.add(n);
        }
      }
      
      const chequeo = assertNoInventedFigures(texto, permitidas);
      return chequeo.ok ? texto : buildBoundaryFallbackMarkdown(locale);
    };

    // QA 4-dic: las cuentas que la IA hace con los números del usuario (RPM real,
    // combustible, ganancia, promedios, horas) se verifican paso a paso; solo los
    // resultados correctos quedan autorizados. El bloqueo de cifras inventadas sigue firme.
    const numerosDelUsuario = cappedMessages.filter((m: any) => m.role === 'user').flatMap((m: any) => extractNumericTokens(normalizarNumerosK(m.content || '')));
    const datosPropios = (costConfigValuesShown || []).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    // Cifras de las cotizaciones ya mostradas en esta conversación (para "¿entonces sí o no?").
    const cifrasDelHistorial = (): number[] => {
      const out: number[] = [];
      for (const m of cappedMessages) {
        if (m.role === 'assistant' && m.content) out.push(...extractNumericTokens(m.content));
        if (m.structuredData?.calculo) out.push(...extractNumericTokens(JSON.stringify(m.structuredData.calculo)));
      }
      return out;
    };

    if (intent === 'off_topic') {
      // Sin cifras por diseño (buildOffTopicMarkdown) — igual pasa por la
      // frontera para que ningún camino de respuesta quede sin verificar.
      return Response.json({ content: conFronteraVerificada(buildOffTopicMarkdown(locale), new Set()) });
    }

    const revisarGeneral = (respuesta: unknown, pasos: unknown) => {
      const permitidasGeneral = buildGeneralIntentAllowedNumbers(costConfigValuesShown);
      // Los datos del Perfil personal son reales: el chat puede repetirlos.
      for (const n of extractNumericTokens(perfilPersonalTexto)) permitidasGeneral.add(n);
      const historial = cifrasDelHistorial();
      const cuentas = verificarPasos(pasos, [...numerosDelUsuario, ...datosPropios, ...historial, ...extractNumericTokens(perfilPersonalTexto)]);
      for (const n of buildAllowedNumbersSet([...cuentas, ...historial, detentionTabla, ...numerosDelUsuario])) permitidasGeneral.add(n);
      const texto = buildGeneralMarkdown(respuesta, locale);
      return { texto, chequeo: assertNoInventedFigures(texto, permitidasGeneral) };
    };
    // QA 7-dic (2ª ronda): si una cifra no se pudo comprobar, se le pide a la IA que rehaga
    // la respuesta mostrando sus cuentas (o sin esa cifra). Solo si tampoco cuadra, sale el aviso.
    const responderGeneral = async (respuesta: unknown, pasos: unknown) => {
      const primera = revisarGeneral(respuesta, pasos);
      if (primera.chequeo.ok) return Response.json({ content: primera.texto });
      const nota = locale === 'en'
        ? `IMPORTANT: your previous answer showed figures the system could not verify (${primera.chequeo.invented.join(', ')}). Redo it: if they come from a calculation, list EVERY operation in pasos_calculo with the exact numbers; if a figure does not come from the user's data, the rules above or a calculation with them, do not show it.`
        : `IMPORTANTE: tu respuesta anterior mostraba cifras que el sistema no pudo comprobar (${primera.chequeo.invented.join(', ')}). Rehazla: si salen de una cuenta, lista TODAS las operaciones en pasos_calculo con los números exactos; si una cifra no sale de los datos del usuario, de las reglas de arriba o de una cuenta con ellos, no la muestres.`;
      const r = await respuestaGeneralDeRespaldo(cappedMessages, nota);
      if (r?.respuesta_general) {
        const segunda = revisarGeneral(r.respuesta_general, r.pasos_calculo);
        if (segunda.chequeo.ok) return Response.json({ content: segunda.texto });
      }
      return Response.json({ content: buildBoundaryFallbackMarkdown(locale) });
    };

    // QA 7-dic (2ª ronda): con un total y una tarifa por milla y sin millas ("me ofrecen
    // 1800 y 2.46 por milla"), se pregunta qué quiere saber (antes solo pasaba con ruta).
    const preguntarTotalORpm = (totalNum: number, rpmNum: number) => {
      const total = formatUSD(totalNum);
      const rpm = `$${rpmNum.toFixed(2)}`;
      const pregunta = locale === 'en'
        ? `To give you the right call, what do you want to know?\n1. The RPM if the broker pays **${total} total**.\n2. Whether they're offering **${rpm} per mile**.\n\nReply "${total} total" or "${rpm} per mile" and I'll tell you whether to take it or pass.`
        : `Para recomendarte bien, ¿qué quieres saber?\n1. Cuánto es el RPM si el broker paga **${total} en total**.\n2. Si te está ofreciendo **${rpm} por milla**.\n\nRespóndeme "${total} total" o "${rpm} por milla" y te digo si aceptarla o rechazarla.`;
      // "1." y "2." numeran las opciones: no son cifras inventadas.
      return Response.json({ content: conFronteraVerificada(pregunta, new Set([1, 2])) }, { headers: corsHeaders });
    };
    const dosOfertas = (intent === 'general' || intent === 'rate_check') && !esConsultaPromedio && !(raw.origen && raw.destino) ? totalYTarifaPorMilla(ultimoMsg) : null;
    if (dosOfertas) return preguntarTotalORpm(dosOfertas.total, dosOfertas.rpm);

    // QA 7-dic: equipos con los que Trucky no tiene tarifas (box truck, sprinter…): se
    // dice claro, sin hacerlos pasar por otro equipo.
    // QA 9-dic: también cuando la IA lo tomó como pregunta general ("¿cuánto cobro … en box truck?").
    const pidePrecio = intent === 'rate_check' || (intent === 'general' && (!!raw.origen || !!raw.destino || /cu[aá]nto|tarifa|rate|cobr|pagan|price/i.test(ultimoMsg)));
    const equipoNoSoportado = pidePrecio && !extraerEquipoDeTexto(ultimoMsg) ? equipoSinTarifas(ultimoMsg) : null;
    if (equipoNoSoportado) {
      return Response.json({ content: locale === 'en'
        ? `I don't have rates for ${equipoNoSoportado} loads. I work with dry van, reefer and flatbed (and containers). If it's one of those, tell me and I'll quote it.`
        : `No tengo tarifas para cargas en ${equipoNoSoportado}. Trabajo con dry van, reefer y flatbed (y contenedores). Si es uno de esos, dímelo y te la cotizo.` });
    }

    // QA 7-dic: peso, ejes, horas o planeación con una ruta no son una cotización.
    if (intent === 'rate_check' && esConsultaOperativa(ultimoMsg) && !raw.tarifa_ofrecida) {
      const r = (typeof raw.respuesta_general === 'string' && raw.respuesta_general.trim()) ? { respuesta_general: raw.respuesta_general, pasos_calculo: raw.pasos_calculo } : await respuestaGeneralDeRespaldo(cappedMessages);
      if (r?.respuesta_general) return responderGeneral(r.respuesta_general, r.pasos_calculo);
    }

    // QA 9-dic: sin lugares, sin promedio y sin cargo no hay nada que cotizar ("¿qué hago si
    // el broker no me paga?", "MC de 2 meses a 4.50/mi", "1800 total" sin millas): responde
    // la IA en vez de preguntar el equipo.
    if (intent === 'rate_check' && !raw.origen && !raw.destino && !esConsultaPromedio && !esPreguntaNacional
      && !lugaresSueltos && triggers.length === 0) {
      const r = (typeof raw.respuesta_general === 'string' && raw.respuesta_general.trim()) ? { respuesta_general: raw.respuesta_general, pasos_calculo: raw.pasos_calculo } : await respuestaGeneralDeRespaldo(cappedMessages);
      if (r?.respuesta_general) return responderGeneral(r.respuesta_general, r.pasos_calculo);
    }

    if (intent === 'general') {
      return responderGeneral(raw.respuesta_general, raw.pasos_calculo);
    }

    if (intent === 'draft_email') {
      if (userRole === 'carrier') {
        return Response.json({
          content: 'No puedo entregar plantillas de correo para carriers.'
        });
      }

      // F3-15 · Fase 5: las plantillas propias del usuario reemplazan a la
      // oficial de ese escenario; en los demás se usa la predeterminada.
      let customTemplates: any[] = [];
      try {
        customTemplates = await perf.time('db.draftTemplates', () => base44.asServiceRole.entities.EmailTemplate.filter({ usuario: String(user.email || '').toLowerCase() })) || [];
      } catch (_e) { customTemplates = []; }
      const mergedTemplates = mergeTemplates(emailTemplates.templates, customTemplates);
      const formattedTemplates = mergedTemplates.map(t => 
        `Plantilla ID: ${t.id}\nNombre: ${t.name}\nCuándo usarla: ${t.description}\nCuerpo exacto a copiar:\n${t.body}\n-----------------------------------\n`
      ).join('');

      let organizationName = 'Desconocido';
      let carrierProfile = null;
      let brokers: any[] = [];
      let drivers: any[] = [];
      let debugOrgId = '';
      let debugProfilesLength = 0;
      let debugAllBrokersLength = 0;

      try {
        const memberships = await perf.time('db.draftContext', () => base44.entities.OrganizationMember.filter({ user_email: user.email, active: true }));
        if (memberships && memberships.length > 0) {
          const orgId = memberships[0].organization_id;
          debugOrgId = orgId;
          
          try {
             const org = await perf.time('db.draftContext', () => base44.entities.Organization.get(orgId));
             if (org) organizationName = org.name;
          } catch(err) {
             console.error('Error fetching org:', err);
          }
          
          // Fase 3: Paralelizar consultas de draft por organización y eliminar fallbacks inseguros a toda la BD
          const [profiles, allBrokers, allDrivers] = await Promise.all([
            perf.time('db.draftProfiles', () => base44.entities.CarrierProfile.filter({ organization_id: orgId })),
            perf.time('db.draftBrokers', () => base44.entities.Broker.filter({ organization_id: orgId })),
            perf.time('db.draftDrivers', () => base44.entities.Driver.filter({ organization_id: orgId })),
          ]);

          debugProfilesLength = profiles ? profiles.length : 0;
          if (profiles && profiles.length > 0) {
            carrierProfile = profiles[0];
          }

          debugAllBrokersLength = allBrokers ? allBrokers.length : 0;
          const targetProfId = activeProfileId || '1';
          brokers = (allBrokers || []).filter((b: any) => (b.profile_id || '1') === targetProfId);
          drivers = (allDrivers || []).filter((d: any) => (d.profile_id || '1') === targetProfId);
        }
      } catch(e) {
         console.error('[draft_email] Error fetching organization info:', e);
      }

      let brokerInfoText = '';
      let brokerEmail = '';
      let rawBroker = (raw.broker_name && raw.broker_name !== 'unknown') ? raw.broker_name : null;
      if (rawBroker) {
         const found = brokers.find(b => b.nombre.toLowerCase().includes(rawBroker.toLowerCase()));
         brokerEmail = await findBrokerEmail(base44, debugOrgId, found, rawBroker).catch(() => '');
         if (found) {
             brokerInfoText = JSON.stringify({ nombre: found.nombre, mc: found.mc_number });
         } else {
             brokerInfoText = JSON.stringify({ nombre: rawBroker, mc: '' });
         }
      } else {
         // Si el usuario no especificó el broker explícitamente, siempre usa Team
         brokerInfoText = JSON.stringify({ nombre: 'Team', mc: '' });
      }

      let driverInfoText = '';
      let rawDriver = (raw.driver_name && raw.driver_name !== 'unknown') ? raw.driver_name : null;
      if (rawDriver) {
         const foundD = drivers.find(d => (d.nombre + ' ' + (d.apellido||'')).toLowerCase().includes(rawDriver.toLowerCase()));
         if (foundD) {
             driverInfoText = JSON.stringify({ nombre: foundD.nombre + ' ' + (foundD.apellido || ''), telefono: foundD.telefono });
         } else {
             driverInfoText = `Conductor "${rawDriver}" no encontrado en DB. Pon su nombre pero deja el teléfono como [Phone]. NUNCA inventes números.`;
         }
      } else {
         // Si el usuario no especificó conductor explícitamente, no lo adivines.
         driverInfoText = 'No se proporcionó conductor explícitamente. Deja el espacio en blanco o pon [Phone]. NUNCA inventes números.';
      }

      // QA 3-nov: firma con el Perfil personal (nombre, teléfono, MC, DOT) y la
      // empresa de la cuenta. Lo que falte se quita de la firma (no se deja relleno).
      const sender = senderData({ userProfile: userProfileRecords?.[0], carrierProfile, organizationName, user });
      // Decisión 13-nov-2026 (QA): los correos a brokers van SIEMPRE en inglés.
      const emailLang = 'inglés';

      const ultimoCalculoMsg = cappedMessages.slice().reverse().find(m => m.structuredData && m.structuredData.calculo);
      const ultimoPiso = ultimoCalculoMsg?.structuredData?.calculo?.piso;
      const pisoStr = ultimoPiso != null ? `$${ultimoPiso}` : 'No detectado';

      // G3 (plan 3-dic): el usuario pide una plantilla suya por su nombre ("mándame la
      // plantilla dispatcher"). Se llena con lo que se sabe, se pregunta lo que falte
      // ("pon el valor 300" completa la variable pendiente) y se envía desde la cuenta
      // elegida en la plantilla. Pasa por el bloqueo de cifras como cualquier correo.
      const plantillaNombrada: any = buscarPlantillaPorNombre(customTemplates, ultimoMsg, cappedMessages);
      if (plantillaNombrada) {
        const nombrePlantilla = String(plantillaNombrada.nombre);
        const vars = variablesDe(plantillaNombrada.asunto, plantillaNombrada.cuerpo);
        const sd = ultimoCalculoMsg?.structuredData;
        const valores: Record<string, unknown> = {
          origen: raw.origen || sd?.origen || null,
          destino: raw.destino || sd?.destino || null,
          equipo: raw.equipo && raw.equipo !== 'unknown' ? String(raw.equipo).replace(/_/g, ' ') : null,
          tarifa: typeof raw.tarifa_ofrecida === 'number' && raw.tarifa_ofrecida > 0 ? `$${raw.tarifa_ofrecida}` : null,
          millas: sd?.calculo?.millasIda ?? null,
          broker: rawBroker || null,
          mi_nombre: sender.nombre || null,
          mc: sender.mc || null,
          telefono: sender.telefono || null,
        };
        let faltan = vars.filter((v) => !valores[v]);
        if (faltan.length) {
          try {
            const extra: any = await perf.time('llm.templateVars', () => base44.asServiceRole.integrations.Core.InvokeLLM({
              prompt: `Del historial de la conversación, extrae SOLO los valores que el usuario escribió explícitamente para estas variables de una plantilla de correo: ${faltan.join(', ')}. Si el usuario no dio un valor, devuelve una cadena vacía. No inventes nada.\n\nConversación:\n${cappedMessages.map((m: any) => m.role + ': ' + m.content).join('\n')}`,
              response_json_schema: { type: 'object', properties: Object.fromEntries(faltan.map((v) => [v, { type: 'string' }])) },
            }));
            for (const v of faltan) if (typeof extra?.[v] === 'string' && extra[v].trim()) valores[v] = extra[v].trim();
          } catch (_e) { /* se pregunta lo que falte */ }
          faltan = vars.filter((v) => !valores[v]);
          const preguntoAntes = cappedMessages.slice(0, -1).reverse().find((m: any) => m.role === 'assistant')?.content?.includes(`«${nombrePlantilla}»`);
          if (faltan.length === 1 && preguntoAntes) {
            const unico = valorUnicoDelMensaje(ultimoMsg);
            if (unico) { valores[faltan[0]] = unico; faltan = []; }
          }
        }
        if (faltan.length) {
          return Response.json({ content: preguntaPorFaltantes(nombrePlantilla, faltan, locale) });
        }
        let correoPlantilla = fillSenderFields(llenarVariables(plantillaNombrada.cuerpo, valores), sender).trim();
        const asuntoPlantilla = llenarVariables(plantillaNombrada.asunto || '', valores).trim();
        const cabecera = [
          plantillaNombrada.cuenta_envio ? `From: ${String(plantillaNombrada.cuenta_envio).toLowerCase().trim()}` : '',
          brokerEmail ? `To: ${brokerEmail}` : '',
          asuntoPlantilla ? `Subject: ${asuntoPlantilla}` : '',
        ].filter(Boolean).join('\n');
        correoPlantilla = (cabecera ? `${cabecera}\n\n` : '') + correoPlantilla;
        const permitidasPlantilla = new Set<number>();
        const sumar = (t: unknown) => { for (const n of extractNumericTokens(t)) permitidasPlantilla.add(n); };
        for (const m of cappedMessages) { sumar(m.content); if (m.structuredData?.calculo) sumar(JSON.stringify(m.structuredData.calculo)); }
        sumar(perfilPersonalTexto); sumar(JSON.stringify(sender)); sumar(brokerEmail); sumar(JSON.stringify(customTemplates));
        const verificado = conFronteraVerificada(correoPlantilla, permitidasPlantilla);
        const nota = locale === 'en' ? `_Template used: ${nombrePlantilla} · your own_` : `_Plantilla usada: ${nombrePlantilla} · tuya_`;
        return Response.json({ content: verificado === correoPlantilla ? '```text\n' + correoPlantilla + '\n```\n\n' + nota : verificado });
      }

      const draftingPrompt = `Eres Trucky, asistente de Dispatch. El usuario te ha pedido redactar o responder un correo.
Usa EXACTAMENTE alguna de las siguientes plantillas para generar tu respuesta:

${formattedTemplates}

Información específica del contexto extraída de la base de datos para este correo:
- FIRMA [Your name]: ${sender.nombre || 'NO_DISPONIBLE'}
- FIRMA [Company]: ${sender.empresa || 'NO_DISPONIBLE'}
- FIRMA MC# (tu MC): ${sender.mc || 'NO_DISPONIBLE'}
- FIRMA DOT# (tu DOT): ${sender.dot || 'NO_DISPONIBLE'}
- FIRMA Phone (tu teléfono): ${sender.telefono || 'NO_DISPONIBLE'}
- FIRMA Email: ${sender.email}
- Broker detectado: ${brokerInfoText}
- Conductor detectado: ${driverInfoText}
- Ruta mencionada: ${raw.origen || 'No detectado'} a ${raw.destino || 'No detectado'}
- Equipo: ${raw.equipo !== 'unknown' ? raw.equipo : 'No detectado'}
- Tarifa ofrecida en la discusión: ${raw.tarifa_ofrecida || 'No detectada'}
- Piso o tarifa mínima requerida (calculado previamente): ${pisoStr}

Instrucciones:
1. Elige la plantilla que mejor se adapte a la intención del usuario. Si pide CONFIRMAR o ACEPTAR una carga, usa la plantilla "aceptar". Lee bien QUÉ pide el correo: pedir documentos (rate con, BOL, POD), pedir el número de carga, cobrar un TONU, pedir quick pay o hacer seguimiento a un pago son intenciones distintas. Si NINGUNA plantilla corresponde a lo que pide, deja plantilla_id vacío y redacta un correo propio, corto (3 a 5 líneas), profesional, con el mismo tono y la misma firma de las plantillas, que pida exactamente lo que el usuario quiere. Nunca uses una plantilla de otro tema ni dejes campos de otro tema (ej. "[Detention accrued...]" en un correo que pide el BOL).
2. IDIOMA: escribe el correo y el asunto SIEMPRE en ${emailLang}, aunque el usuario escriba en español. Si la plantilla está en otro idioma, tradúcela fielmente sin agregar ni quitar ideas, conservando la estructura de párrafos y la firma.
3. Rellena la firma ([Your name], [Company], MC#, DOT#, Phone, [email]) con los valores "FIRMA ..." de arriba. Si un valor dice "NO_DISPONIBLE", QUITA ese dato de la firma (si es la línea del teléfono, quita la línea; en "MC# | DOT#" deja solo el que exista). NUNCA inventes números.
4. Rellena [Broker name] con el nombre del broker. ¡REGLA CRÍTICA!: Si el campo "Broker detectado" empieza con "MULTIPLE_BROKERS:", ENTONCES NO REDACTES NINGÚN CORREO. Devuelve ÚNICAMENTE la pregunta que se te indica allí (en español) para que el usuario elija. Si el broker es "Team", pon "Team" y elimina la línea del MC del broker en el correo si la plantilla la tiene.
5. ¡REGLA CRÍTICA PARA CONDUCTOR!: Si el campo "Conductor detectado" empieza con "MULTIPLE_DRIVERS:", ENTONCES NO REDACTES NINGÚN CORREO. Devuelve ÚNICAMENTE la pregunta que se te indica allí.
6. ¡REGLA CRÍTICA PARA TARIFA!: Si el usuario te pide cotizar pero NO especifica un número exacto en su mensaje, simplemente mantén el espacio de la tarifa entre corchetes (ej. $[offered] o $[rate]) en el correo para que el usuario lo llene manualmente después. NO interrumpas el flujo para preguntarle. Si la cifra que da el usuario es POR MILLA (ej. "2.8", "2.80/mi", menor a 20), escríbela como "$2.80/mi", nunca como total ("$2.8 All-In"). Escribe los totales con separador de miles ("$1,950").
7. ¡REGLA CRÍTICA DE REDACCIÓN!: Cuando SÍ hay una plantilla que corresponde, DEBES COPIAR Y PEGAR el 'Cuerpo exacto a copiar' de la plantilla palabra por palabra, reemplazando ÚNICAMENTE los campos entre corchetes [...] y las variables entre llaves {{...}} con los datos de la conversación (si no hay dato, deja la variable como está). No agregues ni quites oraciones. 
8. ¡REGLAS PARA LLENAR LOS CAMPOS (ADAPTABILIDAD AL TIPO DE CARGA)!:
   - [Broker name]: Usa EXACTAMENTE el valor de "nombre" que viene en el JSON del "Broker detectado". NO uses "Team" a menos que el nombre sea literalmente "Team".
   - [Empty Return: ...]: Si el equipo es OTR (dry van, reefer, flatbed), ELIMINA COMPLETAMENTE ESTA LÍNEA DEL CORREO (no dejes espacios en blanco ni pongas N/A). Solo aplica y se llena si es drayage (puerto).
   - [Includes]: Si es dry van, pon "LH + FSC". Si es reefer, pon "LH + FSC + genset". Si es flatbed, pon "LH + FSC + tarps". Si es drayage (puerto/contenedor), pon "LH + FSC + Chassis".
   - MC#: [MC] (el que está en la mitad del correo): Llena este con el MC del BROKER (sácalo del JSON "Broker detectado").
   - Phone: [phone] (en la firma): es TU teléfono ("FIRMA Phone"), no el del conductor. NUNCA INVENTES UN NÚMERO.
   - MC# [MC] | DOT# [DOT] (el que está en tu firma al final): Llena este con "FIRMA MC#" y "FIRMA DOT#". NUNCA INVENTES UN NÚMERO (ej. nunca pongas DOT-654321 o similares).
   - asunto: usa el asunto (Subject) de la plantilla elegida, rellenando [Origin], [Delivery], [Equipment] y [load ref] con los datos de la conversación; si un dato no se conoce, quítalo del asunto.
9. ¡REGLA CRÍTICA DE FORMATO!: El correo debe mantener su estructura de párrafos. Utiliza saltos de línea estándar (el carácter "\\n") para separar los párrafos y las líneas de la firma. NO uses entidades HTML como "&#10;" ni "<br>".
10. CUENTAS EN EL CORREO: si el correo lleva una cuenta con los datos del usuario (ej. 3 horas × $50 = $150 de detention), lista cada operación en pasos_calculo (a, op, b, resultado) para que el sistema la verifique.
11. PLANTILLAS PROPIAS: si el usuario pide por su NOMBRE una plantilla suya (ej. "mándame la plantilla dispatcher") y ninguna plantilla de la lista tiene ese nombre, NO redactes ni inventes una: devuelve en correo solo "No encontré una plantilla llamada «nombre». ¿Quieres que te redacte un correo normal? También puedes crearla en Configuración → Plantillas." (en el idioma de la app).

Conversación reciente:
${cappedMessages.map(m => m.role + ': ' + m.content).join('\n')}
`;

      const draftResult = await perf.time('llm.draftEmail', () => base44.asServiceRole.integrations.Core.InvokeLLM({
        prompt: draftingPrompt,
        response_json_schema: {
          type: "object",
          properties: {
            correo: { type: "string" },
            asunto: { type: "string", description: "Asunto del correo (de la plantilla elegida, rellenado y en el idioma indicado). Vacío si no redactaste correo." },
            plantilla_id: { type: "string", description: "ID de la plantilla usada (Plantilla ID). Vacío si no redactaste correo." },
            pasos_calculo: EXTRACTION_SCHEMA.properties.pasos_calculo,
          },
          required: ["correo"]
        }
      }));

      let respuesta = draftResult?.correo || 'Error redactando el correo. Por favor, intenta de nuevo.';
      
      const esCorreo = !respuesta.includes('¿');
      if (esCorreo) {
        // Red de seguridad: firma con los datos reales (o sin el dato si falta).
        respuesta = fillSenderFields(respuesta.replace(/^\`\`\`(?:text)?\n?|\n?\`\`\`$/g, ''), sender).trim();
        // Sin campos de relleno sin llenar en el asunto (ej. "Contraoferta - [lane]").
        const asunto = String((draftResult as any)?.asunto || '').replace(/\[[^\]]*\]/g, '').replace(/(?:\s*(?:->|[-–—|:])\s*){2,}/g, ' - ').replace(/^\s*(?:->|[-–—|:])\s*|\s*(?:->|[-–—|:])\s*$/g, '').replace(/\s{2,}/g, ' ').trim();
        if (asunto.length >= 4 && !/^(Subject|Asunto)\s*:/im.test(respuesta)) {
          respuesta = `Subject: ${asunto}\n\n${respuesta}`;
        }
        // Destinatario: correo del broker identificado (tabla Broker o, si no, su último correo en la bandeja).
        if (brokerEmail && !/^To\s*:/im.test(respuesta)) {
          respuesta = `To: ${brokerEmail}\n${respuesta}`;
        }
        respuesta = '\`\`\`text\n' + respuesta + '\n\`\`\`';
      }
      // E9 (plan 3-dic): el correo también pasa por el bloqueo de cifras inventadas.
      // Valen los números de la conversación, de las cotizaciones, de la firma, del
      // correo del broker y de las plantillas; cualquier otra cifra la puso la IA.
      if (esCorreo) {
        const permitidasCorreo = new Set<number>();
        const agregar = (t: unknown) => { for (const n of extractNumericTokens(t)) permitidasCorreo.add(n); };
        for (const m of cappedMessages) {
          agregar(m.content);
          if (m.structuredData?.calculo) agregar(JSON.stringify(m.structuredData.calculo));
        }
        agregar(perfilPersonalTexto);
        agregar(JSON.stringify(sender));
        agregar(brokerEmail);
        agregar(JSON.stringify(mergedTemplates));
        // Los cargos de la tabla (TONU, layover, detention) también son datos reales.
        agregar(JSON.stringify(loadAccessorials('FL')));
        // QA 7-dic (2ª ronda): las cuentas del correo (3 h × $50) se verifican paso a paso.
        for (const n of verificarPasos(draftResult?.pasos_calculo, Array.from(permitidasCorreo))) permitidasCorreo.add(n);
        respuesta = conFronteraVerificada(respuesta, permitidasCorreo);
      }
      const faltan = esCorreo ? missingSenderFields(sender) : [];
      if (faltan.length) {
        const nombres: Record<string, [string, string]> = { nombre: ['nombre', 'name'], mc: ['MC', 'MC'], dot: ['DOT', 'DOT'], telefono: ['teléfono', 'phone'] };
        const lista = faltan.map((k) => nombres[k][locale === 'en' ? 1 : 0]).join(', ');
        respuesta += '\n\n' + (locale === 'en'
          ? `_Your signature is missing: ${lista}. Add it in Settings → Personal profile._`
          : `_A tu firma le falta: ${lista}. Complétalo en Configuración → Perfil personal._`);
      }
      
      return Response.json({ content: respuesta });
    }

    // intent === 'rate_check'
    //
    // reglas-v3-multiestado Fase 3: ya NO hay guardarraíl geográfico que
    // rechace antes de calcular — el principio es "nunca se rechaza por falta
    // de tabla". Tampoco hay estimación de millas por IA: solo tabla, dato del
    // usuario, o se pregunta.

    // Pago al camión (Decisión 9-B): se resuelve antes del cálculo porque
    // computeFloorTarget lo usa como piso cuando no hay piso de tabla.

    // --- NUEVO: Validación determinista de presencia ---
    // Si la IA extrajo un número que no está en el mensaje del usuario, lo descartamos.

    // (La validación determinista de presencia se movió arriba, antes de Google Maps)

    // QA 4-dic: el pago al camión guardado en el perfil se ignora (pudo quedar mal
    // guardado desde el chat, p. ej. $275 / 25 mi = $11/mi) y el chat ya no lo guarda.
    // Solo se usa si el usuario lo dice claramente en este mensaje.
    const truckPayment = resolveTruckPayment(null, raw.pago_camion);

    // H3 (QA): "$2.20 per mile" / "$2.20/mi" / "2.20 por milla" es una tarifa POR MILLA.
    // Antes se tomaba 2.2 como total del flete ($2.2, $0.00 RPM → ROJO).
    const rpmOfertaMatch = String(msgSinComas || '').match(
      /\$?\s*(\d{1,2}(?:\.\d{1,2})?)\s*(?:usd\s*)?(?:per\s*mile|a\s*mile|\/\s*mi(?:le)?\b|por\s*milla|la\s*milla|\brpm\b)/i
    );
    const rpmEnMensaje = rpmOfertaMatch && Number(rpmOfertaMatch[1]) > 0.5 && Number(rpmOfertaMatch[1]) <= 20
      ? Number(rpmOfertaMatch[1])
      : null;
    // QA 4-dic: si el mensaje trae un TOTAL ("1800 firm") y además una TARIFA POR MILLA
    // ("thats like 2.6/mi?"), no se adivina cuál es la oferta: se pregunta abajo.
    const totalEnMensaje = typeof raw.tarifa_ofrecida === 'number' && raw.tarifa_ofrecida >= 100 && msgSinComas.includes(String(raw.tarifa_ofrecida));
    const tarifaOfrecidaRpm = totalEnMensaje ? null : rpmEnMensaje;
    const notas: string[] = [];
    const L = (es: string, en: string) => (locale === 'en' ? en : es);
    // Como lo haría un asistente: con dos ofertas posibles en el mismo mensaje, pregunta
    // qué quiere saber y, con su respuesta, recomienda aceptar o rechazar.
    if (totalEnMensaje && rpmEnMensaje != null) {
      return preguntarTotalORpm(raw.tarifa_ofrecida, rpmEnMensaje);
    }

    // QA 4-dic: la tarjeta muestra "Origen → Destino" (antes solo salía el origen).
    const ponerRutaTexto = (q: CalculatedQuote) => {
      const o = typeof raw.origen === 'string' ? raw.origen.trim() : '';
      const d = typeof raw.destino === 'string' && raw.destino.toUpperCase() !== 'US' ? raw.destino.trim() : '';
      if (o && d) q.rutaTexto = `${o} → ${d}`;
    };
    const tarifaOfrecida = tarifaOfrecidaRpm == null && typeof raw.tarifa_ofrecida === 'number' && isFinite(raw.tarifa_ofrecida) && raw.tarifa_ofrecida > 0
      ? raw.tarifa_ofrecida
      : null;

    let content: string;
    let calculo: CalculatedQuote | null = null;
    let rpmPermitido: number | null = null;
    const rpmsPermitidos: number[] = [];

    const customAccessorialsText = costConfigRecord?.custom_accessorials_active ? costConfigRecord.custom_accessorials_text : null;

    // Fase 3: ContainerRoute solo se consulta y cachea si el equipo requerido es drayage
    let dynamicContainerRoutes: any[] = [];
    if (raw.equipo === 'drayage') {
      dynamicContainerRoutes = await getCachedContainerRoutes(base44, perf);
    }

    if (raw.equipo === 'drayage') {
      const tamano: Tamano | null = ['20', '40', '45', '20_heavy'].includes(raw.tamano) ? (raw.tamano as Tamano) : null;
      if (!tamano) {
        content = buildEquipmentQuestionMarkdown('size', locale);
      } else {
        const outcome = resolveDrayageQuote({
          origenRaw: raw.origen,
          destinoRaw: raw.destino,
          tamano,
          millasIdaDeclaradas: raw.millas_ida,
          pagoCamionRpm: truckPayment.rpm,
          tarifaOfrecida,
          tarifaOfrecidaRpm,
          accessorialTriggers: raw.accessorial_triggers,
          costoPorMillaPropio,
          tarifaObjetivaPropia: costConfig?.tarifa_objetivo != null ? Number(costConfig.tarifa_objetivo) : null,
          tarifaBreakEvenPropia: costConfig?.tarifa_break_even != null ? Number(costConfig.tarifa_break_even) : null,
          rawPrompt: msgSinComas,
          customAccessorialsText,
          dynamicContainerRoutes,
          stateMarketData,
          millasDelUsuario,
        });
        if (outcome.kind === 'tamano_no_disponible') {
          content = L('Ese tamaño de contenedor no está en la base de datos.', 'That container size is not in the database.');
        } else if (outcome.kind === 'ask_miles') {
          content = raw.destino ? buildAskMilesMarkdown(outcome.ciudadConocida, locale) : buildMissingDataMarkdown(locale);
        } else if (outcome.kind === 'fuera_de_rango') {
          content = buildSanityCapMarkdown(locale);
        } else {
          calculo = outcome.calculo;
          ponerRutaTexto(outcome.calculo);
          content = buildRateCheckMarkdown(outcome.calculo, locale);
          if (preguntaPorTotalRedondo(ultimoMensajeDelDispatcher(cappedMessages))) {
            content += `\n\n${buildDrayageRoundTripMarkdown(outcome.calculo, locale)}`;
          }
        }
      }
    } else {
      // Cotizar contra el mercado SÍ necesita el equipo: si no lo dijo, se pregunta.
      // Las cuentas que no dependen del equipo (RPM real, mínimo para una meta, revisar
      // una división) no llegan aquí: las responde la IA con la cuenta verificada.
      const resolvedEquipment = resolveEquipment(raw.equipo);
      if (resolvedEquipment.status === 'ask' && resolvedEquipment.reason === 'missing') {
        // QA 7-dic: la pregunta dice qué se está consultando, como lo haría una persona.
        const nombreLugar = (l: unknown) => String(l || '').split(',')[0].trim();
        const yLetra = locale === 'en' ? ' and ' : ' y ';
        if (esConsultaPromedio || lugaresSueltos) {
          const lugares = lugaresSueltos
            ? lugaresSueltos.map(nombreLugar).join(yLetra)
            : (raw.destino === 'US' ? (locale === 'en' ? 'the US' : 'Estados Unidos') : nombreLugar(raw.origen));
          content = lugares
            ? L(`Disculpa, para darte la tarifa de **${lugares}** necesito el equipo. Tenemos: dry van, reefer y flatbed.`,
                `Sorry, to give you the rate for **${lugares}** I need the equipment. We have: dry van, reefer and flatbed.`)
            : L('Disculpa, para darte la tarifa necesito el equipo. Tenemos: dry van, reefer y flatbed.', 'Sorry, to give you the rate I need the equipment. We have: dry van, reefer and flatbed.');
        } else {
          const ruta = raw.origen && raw.destino ? `${nombreLugar(raw.origen)} a ${nombreLugar(raw.destino)}` : '';
          const rutaEn = raw.origen && raw.destino ? `${nombreLugar(raw.origen)} to ${nombreLugar(raw.destino)}` : '';
          // QA 7-dic: en rutas solo se ofrecen dry van, reefer y flatbed.
          content = L(`¿De qué equipo es la carga${ruta ? ` de **${ruta}**` : ''}? Tenemos: dry van, reefer y flatbed.`,
            `What equipment is the load${rutaEn ? ` from **${rutaEn}**` : ''}? We have: dry van, reefer and flatbed.`);
        }
      } else if (resolvedEquipment.status === 'ask') {
        content = buildEquipmentQuestionMarkdown(resolvedEquipment.reason, locale);
      } else if (lugaresSueltos) {
        // E3/E4/E8: referencia de cada lugar (y la nacional si la pidió) + una pregunta natural.
        const en = locale === 'en';
        const lineas: string[] = [];
        let equipName = '';
        const lugares = [...lugaresSueltos, ...(incluirNacional ? ['US'] : [])];
        for (const lugar of lugares) {
          const esUS = lugar === 'US';
          const o = resolveGenericQuote({
            origenRaw: esUS ? null : lugar,
            destinoRaw: esUS ? 'US' : null,
            accessorialTriggers: [],
            equipment: resolvedEquipment.equipment,
            millasIdaDeclaradas: null,
            pagoCamionRpm: truckPayment.rpm,
            tarifaOfrecida: null,
            tarifaOfrecidaRpm: null,
            costoPorMillaPropio,
            tarifaObjetivaPropia: costConfig?.tarifa_objetivo != null ? Number(costConfig.tarifa_objetivo) : null,
            tarifaBreakEvenPropia: costConfig?.tarifa_break_even != null ? Number(costConfig.tarifa_break_even) : null,
            stateMarketData,
            customAccessorialsText,
          });
          if (o.kind !== 'national_rpm_only') continue;
          equipName = o.equipmentLabel.replace("53' ", '');
          const nombre = esUS ? (en ? 'National' : 'Nacional') : (String(lugar).split(',')[0].trim());
          if (!esUS && o.sinDatoEstado) {
            lineas.push(en ? `- **${nombre}**: no ${equipName} rate in the latest market report.` : `- **${nombre}**: no tiene tarifa de ${equipName} en el último reporte de mercado.`);
          } else {
            rpmsPermitidos.push(o.rpm);
            lineas.push(en ? `- **${nombre}**: $${o.rpm.toFixed(2)} per mile` : `- **${nombre}**: $${o.rpm.toFixed(2)} por milla`);
          }
        }
        if (lineas.length === 0) {
          content = buildMissingDataMarkdown(locale);
        } else {
          const titulo = en ? `📍 **Reference rates${equipName ? ` · ${equipName}` : ''}**` : `📍 **Tarifas de referencia${equipName ? ` · ${equipName}` : ''}**`;
          // QA 7-dic: solo las tarifas. Las preguntas quedan para cuando falta información.
          content = [titulo, ...lineas].join('\n');
        }
      } else {
        const outcome = resolveGenericQuote({
          origenRaw: raw.origen,
          destinoRaw: raw.destino,
          accessorialTriggers: raw.accessorial_triggers,
          equipment: resolvedEquipment.equipment,
          millasIdaDeclaradas: raw.millas_ida,
          pagoCamionRpm: truckPayment.rpm,
          tarifaOfrecida,
          tarifaOfrecidaRpm,
          costoPorMillaPropio,
          tarifaObjetivaPropia: costConfig?.tarifa_objetivo != null ? Number(costConfig.tarifa_objetivo) : null,
          tarifaBreakEvenPropia: costConfig?.tarifa_break_even != null ? Number(costConfig.tarifa_break_even) : null,
          stateMarketData,
          customAccessorialsText,
          millasDelUsuario,
        });
        if (outcome.kind === 'national_rpm_only') {
          rpmPermitido = outcome.rpm;
          const locName = outcome.estadoBusqueda === 'US' 
            ? (locale === 'en' ? 'National' : 'Nacional') 
            : outcome.estadoBusqueda;
          const equipName = outcome.equipmentLabel.replace("53' ", "");
          if (locale === 'en') {
            content = `📍 **Reference Rate (${locName})**\nFor **${equipName}**, the current average rate is **$${outcome.rpm.toFixed(2)} per mile**.`;
          } else {
            content = `📍 **Tarifa de Referencia (${locName})**\nPara el equipo **${equipName}**, la tarifa promedio actual es de **$${outcome.rpm.toFixed(2)} por milla**.`;
          }
          // QA 25-nov: si el estado no tiene dato de ese equipo, solo se dice eso.
          // No se muestra el promedio nacional si el usuario no lo pidió.
          if (outcome.sinDatoEstado) {
            rpmPermitido = null;
            const estadoNombre = outcome.sinDatoEstadoNombre || outcome.sinDatoEstado;
            content = locale === 'en'
              ? `ℹ️ **${estadoNombre}** has no **${equipName}** rate in the latest market report.`
              : `ℹ️ **${estadoNombre}** no tiene tarifa de **${equipName}** en el último reporte de mercado.`;
          }
        } else if (outcome.kind === 'ask_miles') {
          content = buildMissingDataMarkdown(locale);
        } else if (outcome.kind === 'fuera_de_rango') {
          content = buildSanityCapMarkdown(locale);
        } else {
          calculo = outcome.calculo;
          ponerRutaTexto(outcome.calculo);
          content = buildRateCheckMarkdown(outcome.calculo, locale);
        }
      }
    }

    const permitidasRateCheck = calculo ? buildRateCheckAllowedNumbers(calculo) : buildAllowedNumbersSet(buildStaticRateCheckNumbers());
    if (rpmPermitido !== null) {
      permitidasRateCheck.add(rpmPermitido);
    }
    for (const rpm of rpmsPermitidos) permitidasRateCheck.add(rpm);

    // Ya no se inyecta el origen/destino como comentario HTML, ya que el 
    // frontend lo estaba renderizando visiblemente en algunos casos.

    // QA 4-dic: cuentas hechas por el código con los datos del usuario (no por la IA),
    // por eso van después del bloqueo de cifras.
    if (calculo && calculo.tarifaOfrecida != null && calculo.millasIda > 0) {
      const rpmReal = calculo.tarifaOfrecida / calculo.millasIda;
      if (millasDeadhead > 0) {
        const totalMillas = calculo.millasIda + millasDeadhead;
        const rpmConDh = calculo.tarifaOfrecida / totalMillas;
        notas.push(L(`🚚 Con ${millasDeadhead} mi de deadhead: $${calculo.tarifaOfrecida.toLocaleString('en-US')} ÷ ${totalMillas} mi = **$${rpmConDh.toFixed(2)}/mi reales**.`, `🚚 With ${millasDeadhead} deadhead miles: $${calculo.tarifaOfrecida.toLocaleString('en-US')} ÷ ${totalMillas} mi = **$${rpmConDh.toFixed(2)}/mi real**.`));
      }
    }
    // QA 9-dic: cargos que el usuario nombró y que no están en la tabla (liftgate, lumper…).
    if (calculo) {
      const conceptos = [...loadAccessorials('FL' as any), ...loadAccessorials('TX' as any)].map((a) => String(a.concepto || ''));
      for (const c of cargosFueraDeTabla(ultimoMsg, conceptos)) {
        notas.push(L(`ℹ️ El cargo de ${c} no está en la tabla de cargos: cóbralo aparte y confírmalo en el rate confirmation.`, `ℹ️ The ${c} charge is not in the accessorial table: bill it separately and confirm it on the rate confirmation.`));
      }
    }
    const notaFinal = notas.length ? `\n\n${notas.join('\n')}` : '';

    const responsePayload: any = { content: conFronteraVerificada(content, permitidasRateCheck) + notaFinal };
    if (calculo && millasDeadhead > 0) {
      (calculo as any).millasDeadhead = millasDeadhead;
    }
    if (calculo) {
      responsePayload.structuredData = {
        intent: 'rate_check',
        origen: raw.origen || null,
        destino: raw.destino || null,
        calculo: calculo,
        stateMarketData: stateMarketData
      };
    }
    return Response.json(responsePayload, { headers: corsHeaders });
    };
    return await procesar(cappedMessages);

  } catch (error: any) {
    await cupoDemo?.release(); // la respuesta falló: el mensaje de la demo no se descuenta
    console.error('[entry.ts] Unhandled Exception:', error);
    // Cualquier falla inesperada retorna respuesta segura con cabeceras CORS
    return Response.json({ content: safeFallbackContent(locale), error: error?.message || 'Error del servidor' }, { headers: corsHeaders });
  }
}

// Punto de entrada: un tracker nuevo por request y el resumen se adjunta en
// un solo lugar, en vez de tocar cada `return Response.json(...)` del handler.
Deno.serve(async (req: Request) => {
  const perf = createPerfTracker();
  const response = await runMeteredChat(capture=>handleMarketChat(req, perf,capture));
  return attachPerf(response, perf);
});