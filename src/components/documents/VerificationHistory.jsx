// Historial de documentos verificados: mismo selector que Cargas (semana actual,
// semana anterior y meses). La semana nueva arranca vacía; nada se borra.
import { useEffect, useMemo, useState } from 'react';
import { History, Archive } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { weekRange, monthRange, isMonthClosed } from '@/lib/loadPeriods';
import { docDate, docMonths, docsInRange } from '@/lib/docPeriods';

const ACCION = {
  FIRMAR: ['Firmar', 'Sign', 'text-t-success'],
  NEGOCIAR: ['Negociar', 'Negotiate', 'text-t-warning'],
  RECHAZAR: ['Rechazar', 'Reject', 'text-t-danger'],
};
const RIESGO = {
  verde: ['Bajo', 'Low', 'bg-t-success'],
  amarillo: ['Medio', 'Medium', 'bg-t-warning'],
  rojo: ['Alto', 'High', 'bg-t-danger'],
};

const mesDeValor = (valor) => valor.split('-').map((v, i) => Number(v) - i);

export default function VerificationHistory({ orgId, isEs = true, refreshKey = 0 }) {
  const [docs, setDocs] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [period, setPeriod] = useState('week:0');

  useEffect(() => {
    if (!orgId) return;
    setCargando(true);
    base44.entities.DocumentVerification.filter({ organization_id: orgId }, '-created_date', 500)
      .then((d) => setDocs(Array.isArray(d) ? d : []))
      .catch(() => setDocs([]))
      .finally(() => setCargando(false));
  }, [orgId, refreshKey]);

  const [tipo, valor] = period.split(':');
  const rango = useMemo(
    () => (tipo === 'month' ? monthRange(...mesDeValor(valor)) : weekRange(new Date(), Number(valor))),
    [tipo, valor],
  );
  const lista = useMemo(() => docsInRange(docs, rango), [docs, rango]);
  const meses = useMemo(() => docMonths(docs), [docs]);
  const idioma = isEs ? 'es-CO' : 'en-US';
  const fmt = (d) => d.toLocaleDateString(idioma, { day: 'numeric', month: 'short' });
  const nombreMes = (y, m) => new Date(y, m, 1).toLocaleDateString(idioma, { month: 'long', year: 'numeric' });
  const cerrado = tipo === 'month' && isMonthClosed(...mesDeValor(valor));

  return (
    <section className="space-y-3 pt-2">
      <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
        <History className="w-5 h-5 text-t-text-accent" />
        {isEs ? 'Historial de verificaciones' : 'Verification history'}
      </h2>

      <div className="flex items-center gap-2 flex-wrap">
        <select
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          aria-label={isEs ? 'Periodo' : 'Period'}
          className="h-9 rounded-full bg-card border border-border px-3 text-xs font-semibold text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
        >
          <option value="week:0">{isEs ? 'Esta semana' : 'This week'}</option>
          <option value="week:-1">{isEs ? 'Semana anterior' : 'Last week'}</option>
          <optgroup label={isEs ? 'Historial por mes' : 'Monthly history'}>
            {meses.map(({ year, month }) => (
              <option key={`${year}-${month}`} value={`month:${year}-${month + 1}`}>
                {nombreMes(year, month)}{isMonthClosed(year, month) ? (isEs ? ' · archivado' : ' · archived') : ''}
              </option>
            ))}
          </optgroup>
        </select>
        <span className="text-xs text-muted-foreground">{fmt(rango.start)} – {fmt(new Date(rango.end - 1))}</span>
        {cerrado && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-muted text-[11px] font-medium text-muted-foreground border border-border">
            <Archive className="w-3 h-3" />{isEs ? 'Mes cerrado' : 'Closed month'}
          </span>
        )}
      </div>

      {cargando ? (
        <div className="flex justify-center py-8"><div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" /></div>
      ) : lista.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8 bg-card border border-border rounded-xl">
          {tipo === 'week' && valor === '0'
            ? (isEs ? 'Semana nueva: aún no hay documentos verificados. Los de semanas anteriores están en el selector.' : 'New week: no verified documents yet. Earlier weeks are in the selector.')
            : (isEs ? 'Sin documentos verificados en este periodo.' : 'No verified documents in this period.')}
        </p>
      ) : (
        <div className="bg-card border border-border rounded-xl divide-y divide-border">
          <div className="px-4 py-2 flex items-center gap-3 text-[11px] uppercase tracking-wide text-muted-foreground">
            <span className="w-14">{isEs ? 'Fecha' : 'Date'}</span>
            <span className="flex-1">Broker</span>
            <span className="w-20 text-right">{isEs ? 'Tarifa' : 'Rate'}</span>
            <span className="w-16">{isEs ? 'Riesgo' : 'Risk'}</span>
            <span className="w-20">{isEs ? 'Resultado' : 'Result'}</span>
            <span className="w-12 text-right">{isEs ? 'Conf.' : 'Conf.'}</span>
          </div>
          {lista.map((d) => {
            const a = ACCION[d.recommended_action];
            const r = RIESGO[d.overall_risk];
            return (
              <div key={d.id} className="px-4 py-3 flex items-center gap-3 text-xs">
                <span className="w-14 text-muted-foreground">{fmt(docDate(d))}</span>
                <span className="flex-1 min-w-0 truncate font-medium text-foreground">
                  {d.broker_name_detected || (isEs ? 'Broker sin detectar' : 'Broker not detected')}
                </span>
                <span className="w-20 text-right font-mono text-foreground">
                  {d.rate_total_detected ? `$${Number(d.rate_total_detected).toLocaleString('en-US')}` : '--'}
                </span>
                <span className="w-16 inline-flex items-center gap-1.5 text-foreground">
                  {r ? (<><span className={`w-2 h-2 rounded-full ${r[2]}`} />{isEs ? r[0] : r[1]}</>) : '--'}
                </span>
                <span className={`w-20 font-semibold ${a ? a[2] : 'text-muted-foreground'}`}>{a ? (isEs ? a[0] : a[1]) : '--'}</span>
                <span className="w-12 text-right text-muted-foreground">{d.confidence_score != null ? `${d.confidence_score}%` : '--'}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
