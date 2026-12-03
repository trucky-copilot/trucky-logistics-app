// Historial del Verificador por semana y por mes. No mueve ni borra registros:
// solo decide qué documentos verificados se ven en cada periodo.

/** Fecha del documento: la del análisis o, si no hay, la de creación. */
export function docDate(doc) {
  const d = new Date(doc?.analyzed_at || doc?.created_date || '');
  return isNaN(d) ? null : d;
}

/** Documentos dentro del rango, del más nuevo al más viejo. */
export function docsInRange(docs = [], { start, end }) {
  return docs
    .filter((x) => { const d = docDate(x); return Boolean(d) && d >= start && d < end; })
    .sort((a, b) => docDate(b) - docDate(a));
}

/** Meses con documentos (más el actual), del más reciente al más antiguo. */
export function docMonths(docs = [], today = new Date()) {
  const keys = new Set([`${today.getFullYear()}-${today.getMonth()}`]);
  for (const x of docs) {
    const d = docDate(x);
    if (d) keys.add(`${d.getFullYear()}-${d.getMonth()}`);
  }
  return [...keys]
    .map((k) => { const [y, m] = k.split('-').map(Number); return { year: y, month: m }; })
    .sort((a, b) => (b.year - a.year) || (b.month - a.month));
}
