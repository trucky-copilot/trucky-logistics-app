// PM-02: modo conducción. Lee en voz alta las respuestas del chat con la voz del
// navegador (Edge, Chrome, Safari, Firefox). No es conversación por voz en tiempo real.
export const puedeLeer = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export const vozIdioma = (locale) => (locale === 'en' ? 'en-US' : 'es-US');

// Quita formato, enlaces y emojis para que la voz no lea símbolos ni direcciones web.
export const textoParaLeer = (md) => String(md || '')
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/https?:\/\/\S+/g, ' ')
  .replace(/[*_#>`|~]/g, ' ')
  .replace(/\p{Extended_Pictographic}/gu, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// Ajuste 3-dic (no sonaba): Edge y Chrome cortan los textos largos y a veces ignoran
// lo que se pide justo después de cancelar. Se lee por frases, con una pausa corta
// después de cancelar y con una voz del idioma elegida de la lista del sistema.
export function partirEnFrases(texto, max = 180) {
  const frases = String(texto || '').match(/[^.!?\n]+[.!?]*/g) || [];
  const trozos = [];
  let actual = '';
  for (const f of frases.map((x) => x.trim()).filter(Boolean)) {
    if ((actual + ' ' + f).trim().length > max && actual) { trozos.push(actual); actual = f; }
    else actual = (actual + ' ' + f).trim();
  }
  if (actual) trozos.push(actual);
  // Una frase muy larga se corta por palabras (y una palabra gigante, por tramos).
  const cortar = (t) => {
    const salida = [];
    let linea = '';
    for (const palabra of t.split(/\s+/)) {
      for (let i = 0; i < palabra.length; i += max) {
        const pedazo = palabra.slice(i, i + max);
        if ((linea + ' ' + pedazo).trim().length > max && linea) { salida.push(linea); linea = pedazo; }
        else linea = (linea + ' ' + pedazo).trim();
      }
    }
    if (linea) salida.push(linea);
    return salida;
  };
  return trozos.flatMap((t) => (t.length <= max ? [t] : cortar(t)));
}

export function elegirVoz(voces, lang) {
  const lista = Array.isArray(voces) ? voces : [];
  const base = String(lang).slice(0, 2).toLowerCase();
  const delIdioma = lista.filter((v) => String(v.lang || '').toLowerCase().startsWith(base));
  return delIdioma.find((v) => String(v.lang).toLowerCase() === String(lang).toLowerCase())
    || delIdioma.find((v) => /natural|online|google/i.test(v.name))
    || delIdioma[0] || null;
}

if (puedeLeer()) {
  // Algunas voces llegan tarde: se piden una vez al cargar.
  try { window.speechSynthesis.getVoices(); window.speechSynthesis.addEventListener?.('voiceschanged', () => window.speechSynthesis.getVoices()); } catch (_) { /* sin voces */ }
}

export function leer(texto, locale) {
  if (!puedeLeer()) return;
  const limpio = textoParaLeer(texto);
  if (!limpio) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const lang = vozIdioma(locale);
  setTimeout(() => {
    const voz = elegirVoz(synth.getVoices(), lang);
    for (const trozo of partirEnFrases(limpio)) {
      const u = new SpeechSynthesisUtterance(trozo);
      u.lang = lang;
      if (voz) u.voice = voz;
      synth.speak(u);
    }
    synth.resume();
  }, 120);
}

export const callar = () => { if (puedeLeer()) window.speechSynthesis.cancel(); };
