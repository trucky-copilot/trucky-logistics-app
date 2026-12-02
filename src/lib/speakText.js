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

export function leer(texto, locale) {
  if (!puedeLeer()) return;
  const limpio = textoParaLeer(texto);
  if (!limpio) return;
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(limpio);
  u.lang = vozIdioma(locale);
  window.speechSynthesis.speak(u);
}

export const callar = () => { if (puedeLeer()) window.speechSynthesis.cancel(); };
