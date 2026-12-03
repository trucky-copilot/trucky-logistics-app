// C8 (plan 3-dic): "Edge en Windows", "Safari en iPhone"… leído del propio navegador.
const tx = (locale, es, en) => (locale === 'en' ? en : es);

export function describirEquipo(ua = typeof navigator !== 'undefined' ? navigator.userAgent : '', locale = 'es') {
  const u = String(ua);
  const navegador = /Edg\//.test(u) ? 'Edge'
    : /OPR\/|Opera/.test(u) ? 'Opera'
    : /Firefox\//.test(u) ? 'Firefox'
    : /Chrome\//.test(u) ? 'Chrome'
    : /Safari\//.test(u) ? 'Safari'
    : tx(locale, 'Navegador', 'Browser');
  const sistema = /iPhone/.test(u) ? 'iPhone'
    : /iPad/.test(u) ? 'iPad'
    : /Android/.test(u) ? 'Android'
    : /Windows/.test(u) ? 'Windows'
    : /Mac OS X|Macintosh/.test(u) ? 'Mac'
    : /Linux/.test(u) ? 'Linux'
    : tx(locale, 'otro sistema', 'another system');
  const movil = /iPhone|Android|iPad|Mobile/.test(u);
  return { texto: tx(locale, `${navegador} en ${sistema}`, `${navegador} on ${sistema}`), movil };
}
