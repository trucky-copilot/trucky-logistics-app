// G2 (plan 3-dic): plantillas de correo con nombre, propósito, cuenta de envío y
// variables {{...}} en el asunto y el cuerpo. Se guardan en EmailTemplate (cada
// usuario ve solo las suyas). El chat las usa así:
//  - Pidiéndola por su nombre ("mándame la plantilla dispatcher"): llena las
//    variables y pregunta las que falten ("pon el valor 300").
//  - Por propósito: la más reciente de cada propósito reemplaza la predeterminada.
import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Trash2, FileText, Pencil, Info, Save, X, Upload, Mail } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useAppState } from '@/lib/AppStateContext';
import { useProfile } from '@/lib/ProfileContext';
import { listarCuentasGmail } from '@/lib/googleAuthHelper';
import officialTemplates from '../../../../base44/functions/marketChat/plantillas_correo.json';

const tx = (locale, es, en) => (locale === 'en' ? en : es);
const SCENARIOS = officialTemplates.templates.map((t) => ({ id: t.id, name: t.name.replace(/^\d+\.\s*/, '') }));
const nameOf = (id) => SCENARIOS.find((s) => s.id === id)?.name || id;
const MAX_BODY = 5000;
const MAX_SUBJECT = 200;
const inputCls = 'w-full bg-t-bg-input border border-border rounded-xl px-3 py-2 text-sm text-foreground focus:outline-none focus:border-t-border-focus focus:shadow-focus';

export const VARIABLES = [
  { id: 'origen', es: 'Origen', en: 'Origin' },
  { id: 'destino', es: 'Destino', en: 'Destination' },
  { id: 'fecha_recogida', es: 'Fecha de recogida', en: 'Pickup date' },
  { id: 'equipo', es: 'Equipo', en: 'Equipment' },
  { id: 'tarifa', es: 'Tarifa', en: 'Rate' },
  { id: 'millas', es: 'Millas', en: 'Miles' },
  { id: 'broker', es: 'Broker', en: 'Broker' },
  { id: 'numero_carga', es: 'N.º de carga', en: 'Load #' },
  { id: 'mi_nombre', es: 'Mi nombre', en: 'My name' },
  { id: 'mc', es: 'MC', en: 'MC' },
  { id: 'telefono', es: 'Teléfono', en: 'Phone' },
];

const VACIA = { id: null, nombre: '', escenario: '', cuenta_envio: '', asunto: '', cuerpo: '' };

// Inserta {{variable}} donde está el cursor del campo.
function insertar(ref, valor, setValor, variable) {
  const el = ref.current;
  const token = `{{${variable}}}`;
  if (!el) { setValor(valor + token); return; }
  const ini = el.selectionStart ?? valor.length;
  const fin = el.selectionEnd ?? valor.length;
  const nuevo = valor.slice(0, ini) + token + valor.slice(fin);
  setValor(nuevo);
  requestAnimationFrame(() => { el.focus(); el.setSelectionRange(ini + token.length, ini + token.length); });
}

function Chips({ locale, onPick }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {VARIABLES.map((v) => (
        <button key={v.id} type="button" onClick={() => onPick(v.id)}
          className="text-[11px] px-2.5 py-1 rounded-full bg-primary/15 text-t-text-accent hover:bg-primary/25 transition-colors">
          {`{{${v.id}}}`} · {locale === 'en' ? v.en : v.es}
        </button>
      ))}
    </div>
  );
}

export default function TemplatesSection({ locale }) {
  const { user } = useAuth();
  const { userProfile } = useAppState();
  const { activeProfileId } = useProfile();
  const email = String(user?.email || '').toLowerCase();
  const [rows, setRows] = useState(null);
  const [cuentas, setCuentas] = useState([]);
  const [form, setForm] = useState(null);       // plantilla en edición
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const asuntoRef = useRef(null);
  const cuerpoRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (!email) return;
    let active = true;
    base44.entities.EmailTemplate.filter({ usuario: email })
      .then((r) => { if (active) setRows(Array.isArray(r) ? r : []); })
      .catch(() => { if (active) setRows([]); });
    listarCuentasGmail(activeProfileId || '1').then((c) => { if (active) setCuentas(c); }).catch(() => {});
    return () => { active = false; };
  }, [email, activeProfileId]);

  if (!rows) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> {tx(locale, 'Cargando…', 'Loading…')}</div>;

  const set = (k, v) => { setError(''); setAviso(''); setForm((f) => ({ ...f, [k]: v })); };

  const importarTxt = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!/\.txt$/i.test(f.name) || f.size > 50000) { setError(tx(locale, 'Usa un archivo .txt de hasta 50 KB.', 'Use a .txt file up to 50 KB.')); return; }
    set('cuerpo', (await f.text()).replace(/\r\n/g, '\n').trim().slice(0, MAX_BODY));
  };

  const guardar = async () => {
    const nombre = form.nombre.trim();
    if (!nombre || !form.escenario || !form.cuerpo.trim()) {
      setError(tx(locale, 'Completa el nombre, el propósito y el cuerpo.', 'Fill in the name, purpose and body.'));
      return;
    }
    const repetida = rows.find((r) => r.id !== form.id && String(r.nombre || '').trim().toLowerCase() === nombre.toLowerCase());
    if (repetida) { setError(tx(locale, 'Ya tienes una plantilla con ese nombre.', 'You already have a template with that name.')); return; }
    setSaving(true); setError('');
    try {
      const data = {
        nombre: nombre.slice(0, 60),
        escenario: form.escenario,
        cuenta_envio: form.cuenta_envio || '',
        asunto: form.asunto.trim().slice(0, MAX_SUBJECT),
        cuerpo: form.cuerpo.trim().slice(0, MAX_BODY),
      };
      const saved = form.id
        ? await base44.entities.EmailTemplate.update(form.id, data)
        : await base44.entities.EmailTemplate.create({ usuario: email, ...data });
      const row = { ...(saved || {}), ...data, id: saved?.id || form.id, usuario: email };
      setRows((rs) => [...rs.filter((r) => r.id !== row.id), row]);
      setAviso(tx(locale, `Plantilla "${data.nombre}" guardada. Pídela en el chat por su nombre.`, `Template "${data.nombre}" saved. Ask for it in the chat by its name.`));
      setForm(null);
    } catch {
      setError(tx(locale, 'No se pudo guardar la plantilla. Intenta de nuevo.', 'The template could not be saved. Please try again.'));
    } finally { setSaving(false); }
  };

  const eliminar = async (row) => {
    if (!window.confirm(tx(locale, `¿Eliminar la plantilla "${row.nombre || nameOf(row.escenario)}"?`, `Delete the "${row.nombre || nameOf(row.escenario)}" template?`))) return;
    setDeleting(row.id); setError(''); setAviso('');
    try {
      await base44.entities.EmailTemplate.delete(row.id);
      setRows((rs) => rs.filter((r) => r.id !== row.id));
    } catch {
      setError(tx(locale, 'No se pudo eliminar. Intenta de nuevo.', 'Could not remove it. Please try again.'));
    } finally { setDeleting(null); }
  };

  const editar = (row) => {
    setError(''); setAviso('');
    setForm({ id: row.id, nombre: row.nombre || nameOf(row.escenario), escenario: row.escenario || '', cuenta_envio: row.cuenta_envio || '', asunto: row.asunto || '', cuerpo: row.cuerpo || '' });
  };

  const ordenadas = [...rows].sort((a, b) => String(a.nombre || nameOf(a.escenario)).localeCompare(String(b.nombre || nameOf(b.escenario))));

  return (
    <div className="space-y-5">
      {userProfile?.rol === 'carrier' && (
        <p className="text-xs text-t-warning">{tx(locale, 'El chat redacta correos solo en cuentas de dispatcher.', 'The chat drafts emails only for dispatcher accounts.')}</p>
      )}

      {form ? (
        <section className="rounded-xl border border-border bg-card/60 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground">{form.id ? tx(locale, 'Editar plantilla', 'Edit template') : tx(locale, 'Nueva plantilla', 'New template')}</h3>
            <button type="button" onClick={() => setForm(null)} className="p-1.5 rounded-full text-muted-foreground hover:bg-muted" aria-label={tx(locale, 'Cerrar', 'Close')}><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">{tx(locale, 'Nombre de la plantilla', 'Template name')}</span>
              <input className={inputCls} value={form.nombre} maxLength={60} onChange={(e) => set('nombre', e.target.value)} placeholder={tx(locale, 'Ej. dispatcher', 'E.g. dispatcher')} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">{tx(locale, 'Propósito', 'Purpose')}</span>
              <select className={inputCls} value={form.escenario} onChange={(e) => set('escenario', e.target.value)}>
                <option value="">{tx(locale, 'Elige un propósito…', 'Choose a purpose…')}</option>
                {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          </div>
          <div className="space-y-1">
            <span className="text-xs font-medium text-muted-foreground block">{tx(locale, 'Enviar desde', 'Send from')}</span>
            <div className="flex flex-wrap gap-2">
              {[{ email: '' }, ...cuentas].map((c) => (
                <button key={c.email || 'principal'} type="button" onClick={() => set('cuenta_envio', c.email)}
                  className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${form.cuenta_envio === c.email ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:bg-muted'}`}>
                  <Mail className="w-3.5 h-3.5" /> {c.email || tx(locale, 'Cuenta principal del perfil', 'Profile main account')}
                </button>
              ))}
            </div>
            {cuentas.length === 0 && <span className="block text-[11px] text-muted-foreground">{tx(locale, 'Conecta más cuentas en Configuración → Correos conectados.', 'Connect more accounts in Settings → Connected email.')}</span>}
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground">{tx(locale, 'Asunto', 'Subject')}</span>
            <input ref={asuntoRef} className={inputCls} value={form.asunto} maxLength={MAX_SUBJECT} onChange={(e) => set('asunto', e.target.value)} placeholder="{{origen}} to {{destino}}, {{fecha_recogida}}" />
            <Chips locale={locale} onPick={(v) => insertar(asuntoRef, form.asunto, (x) => set('asunto', x), v)} />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-muted-foreground flex items-center justify-between">
              {tx(locale, 'Cuerpo', 'Body')}
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 text-[11px] text-t-text-accent hover:underline">
                <Upload className="w-3 h-3" /> {tx(locale, 'Importar .txt', 'Import .txt')}
              </button>
            </span>
            <input ref={fileRef} type="file" accept=".txt,text/plain" className="hidden" onChange={importarTxt} />
            <textarea ref={cuerpoRef} className={`${inputCls} min-h-[180px] font-mono`} value={form.cuerpo} maxLength={MAX_BODY} onChange={(e) => set('cuerpo', e.target.value)}
              placeholder={'Hello Team,\n\nNeed details on the {{origen}} to {{destino}}, {{fecha_recogida}}.'} />
            <Chips locale={locale} onPick={(v) => insertar(cuerpoRef, form.cuerpo, (x) => set('cuerpo', x), v)} />
          </label>
          <div className="rounded-lg border border-border bg-background/60 p-3 text-xs text-muted-foreground flex gap-2">
            <Info className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{tx(locale, 'Las variables cambian en cada correo. En el chat escribe, por ejemplo, "mándame la plantilla dispatcher"; Trucky llena las que conoce y te pregunta las demás ("pon el valor 300"). Los correos a brokers salen en inglés.', 'Variables change in each email. In the chat write, for example, "send me the dispatcher template"; Trucky fills what it knows and asks for the rest ("put 300"). Emails to brokers are sent in English.')}</span>
          </div>
          {error && <p className="text-sm text-t-danger">{error}</p>}
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={() => setForm(null)} className="rounded-full border border-border px-4 py-2 text-sm text-foreground hover:bg-muted">{tx(locale, 'Cancelar', 'Cancel')}</button>
            <button type="button" disabled={saving} onClick={guardar}
              className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover disabled:opacity-50">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {tx(locale, 'Guardar plantilla', 'Save template')}
            </button>
          </div>
        </section>
      ) : (
        <div className="flex items-center justify-between gap-3">
          {aviso ? <span className="text-sm text-t-success">{aviso}</span> : <span />}
          <button type="button" onClick={() => { setForm({ ...VACIA }); setAviso(''); }}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover">
            <Plus className="w-4 h-4" /> {tx(locale, 'Nueva plantilla', 'New template')}
          </button>
        </div>
      )}

      <section className="rounded-xl border border-border bg-card/60 p-5 space-y-3">
        <h3 className="text-sm font-semibold text-foreground">{tx(locale, 'Mis plantillas', 'My templates')}</h3>
        {!form && error && <p className="text-sm text-t-danger">{error}</p>}
        {ordenadas.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx(locale, 'Aún no tienes plantillas. El chat usa las predeterminadas.', 'You have no templates yet. The chat uses the defaults.')}</p>
        ) : (
          <ul className="divide-y divide-border">
            {ordenadas.map((r) => (
              <li key={r.id} className="py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-foreground flex items-center gap-2"><FileText className="w-4 h-4 text-t-text-accent" /> {r.nombre || nameOf(r.escenario)}</div>
                  <div className="text-xs text-muted-foreground ml-6 truncate">
                    {nameOf(r.escenario)} · {r.cuenta_envio || tx(locale, 'cuenta principal', 'main account')}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => editar(r)} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs text-foreground hover:bg-muted">
                    <Pencil className="w-3.5 h-3.5" /> {tx(locale, 'Editar', 'Edit')}
                  </button>
                  <button type="button" disabled={deleting === r.id} onClick={() => eliminar(r)} className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 px-3 py-1.5 text-xs text-t-danger hover:bg-red-500/10 disabled:opacity-50">
                    {deleting === r.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />} {tx(locale, 'Eliminar', 'Remove')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
