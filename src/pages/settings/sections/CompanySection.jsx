// F3-15 · Fase 3 — Empresa y equipos: nombre de la empresa y tipos de camión.
// Todo pasa por la función updateCompanySettings (la organización solo la
// edita el servidor). Cambiar el nombre pide confirmación, porque el
// verificador de documentos (F4-07) compara contra él.
// Dispatcher: además, cada perfil tiene su propia empresa (nombre legal, MC y DOT)
// en CarrierProfile.profile_key; el verificador compara los documentos del perfil
// activo contra esa empresa. Cambiar el selector de perfil cambia el bloque.
import React, { useEffect, useState } from 'react';
import { Loader2, Save, CheckCircle2, AlertTriangle, Check } from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { useAppState } from '@/lib/AppStateContext';
import { useProfile } from '@/lib/ProfileContext';
import { filterByOrg } from '@/lib/orgScope';
import { carrierForProfile, normalizeCompany, validateCompany, esCarrier } from '@/lib/profileCompany';

const tx = (locale, es, en) => (locale === 'en' ? en : es);
const inputCls = 'w-full bg-t-bg-input border border-border rounded-xl px-3 py-2 text-sm text-foreground focus:outline-none focus:border-t-border-focus focus:shadow-focus disabled:opacity-60';
const TRUCKS = [
  { id: 'dry_van', label: 'Dry Van' },
  { id: 'flatbed', label: 'Flatbed' },
  { id: 'reefer', label: 'Reefer' },
  { id: 'drayage', label: 'Drayage' },
];
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const errMsg = (e) => e?.response?.data?.error || e?.message || '';

function Block({ title, desc, children }) {
  return (
    <section className="rounded-xl border border-border bg-card/60 p-5 space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {desc && <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>}
      </div>
      {children}
    </section>
  );
}

function ConfirmName({ locale, anterior, nuevo, busy, onCancel, onConfirm, perfil }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--t-overlay)] p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-t-warning mt-0.5 flex-shrink-0" />
          <div className="space-y-2">
            <h3 className="text-base font-semibold text-foreground">{tx(locale, '¿Cambiar el nombre de la empresa?', 'Change the company name?')}</h3>
            <p className="text-sm text-muted-foreground">
              {perfil
                ? tx(locale, `Solo cambia la empresa del perfil "${perfil}"; los demás perfiles no cambian. El verificador compara los documentos de este perfil contra este nombre.`,
                  `Only the company of the profile "${perfil}" changes; other profiles stay the same. The verifier compares this profile's documents against this name.`)
                : tx(locale, 'El verificador de documentos compara tus documentos contra este nombre. Si no coincide con el de tus documentos, la verificación puede fallar.',
                  'The document verifier compares your documents against this name. If it does not match your documents, verification may fail.')}
            </p>
            <div className="text-sm rounded-lg bg-background/60 border border-border p-3 space-y-1">
              <div><span className="text-muted-foreground">{tx(locale, 'Actual:', 'Current:')}</span> {anterior || '—'}</div>
              <div><span className="text-muted-foreground">{tx(locale, 'Nuevo:', 'New:')}</span> <b>{nuevo}</b></div>
            </div>
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className="rounded-lg border border-border px-4 py-2 text-sm text-foreground hover:bg-muted">{tx(locale, 'Cancelar', 'Cancel')}</button>
          <button type="button" onClick={onConfirm} disabled={busy} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover disabled:opacity-60">
            {busy && <Loader2 className="w-4 h-4 animate-spin" />} {tx(locale, 'Aceptar', 'Accept')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CompanySection({ locale }) {
  const { organization, organizationLoading, patchOrganization, userProfile } = useAppState();
  const dispatcher = !esCarrier(userProfile?.rol);
  const orgId = organization?.id || null;
  const [org, setOrg] = useState(null);
  const [canEdit, setCanEdit] = useState(false);
  const [nombre, setNombre] = useState('');
  const [tipos, setTipos] = useState([]);
  const [busy, setBusy] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [status, setStatus] = useState(null);
  const [loadError, setLoadError] = useState(false);

  const apply = (o) => { setOrg(o); setNombre(o.name || ''); setTipos(o.tipos_camion || []); };

  useEffect(() => {
    if (!orgId) return;
    let active = true;
    base44.functions.invoke('updateCompanySettings', { organization_id: orgId, accion: 'leer' })
      .then((res) => { if (!active) return; apply(res.data.organization); setCanEdit(!!res.data.puede_editar); })
      .catch((e) => { if (active) setLoadError({ status: e?.response?.status || e?.status || 'x', msg: e?.response?.data?.error || '' }); });
    return () => { active = false; };
  }, [orgId]);

  if (organizationLoading && !orgId) return <Loading locale={locale} />;
  if (!orgId) return <p className="text-sm text-muted-foreground">{tx(locale, 'Tu cuenta aún no tiene una empresa asociada.', 'Your account has no company yet.')}</p>;
  if (loadError) {
    // Si la función respondió, trae su propio motivo; un 404 sin motivo es que no está publicada.
    const why = loadError.msg ? `${loadError.msg} (${loadError.status})`
      : loadError.status === 404
      ? tx(locale, 'La función updateCompanySettings aún no está publicada en Base44.', 'The updateCompanySettings function is not published in Base44 yet.')
      : loadError.status === 403
        ? tx(locale, 'Tu usuario no figura como miembro activo de esta empresa.', 'Your user is not an active member of this company.')
        : tx(locale, `Error del servidor (${loadError.status}).`, `Server error (${loadError.status}).`);
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm space-y-1">
        <p className="text-t-danger font-medium">{tx(locale, 'No se pudieron cargar los datos de la empresa.', 'Company details could not be loaded.')}</p>
        <p className="text-muted-foreground">{why}</p>
      </div>
    );
  }
  if (!org) return <Loading locale={locale} />;

  const nombreCambia = clean(nombre) !== clean(org.name);
  const tiposCambian = [...tipos].sort().join() !== [...(org.tipos_camion || [])].sort().join();
  const hayCambios = nombreCambia || tiposCambian;

  // Un solo tipo de camión: elegir uno reemplaza al anterior.
  const toggle = (id) => { setStatus(null); setTipos([id]); };

  const enviar = async (confirmarNombre) => {
    setBusy(true); setStatus(null);
    try {
      const body = { organization_id: orgId, tipos_camion: tipos };
      if (nombreCambia) Object.assign(body, { nombre: clean(nombre), confirmar_nombre: confirmarNombre });
      const res = await base44.functions.invoke('updateCompanySettings', body);
      apply(res.data.organization);
      // El nuevo nombre se ve de inmediato en el resto de la app (Dashboard, etc.).
      patchOrganization?.({ name: res.data.organization.name, tipos_camion: res.data.organization.tipos_camion });
      setConfirmar(false);
      setStatus({ ok: true, msg: tx(locale, 'Cambios guardados.', 'Changes saved.') });
    } catch (e) {
      setConfirmar(false);
      setStatus({ ok: false, msg: errMsg(e) || tx(locale, 'No se pudieron guardar los cambios.', 'Changes could not be saved.') });
    } finally { setBusy(false); }
  };

  const guardar = (ev) => {
    ev.preventDefault();
    const n = clean(nombre);
    if (nombreCambia && (n.length < 2 || n.length > 120)) return setStatus({ ok: false, msg: tx(locale, 'El nombre debe tener entre 2 y 120 caracteres.', 'The name must have 2 to 120 characters.') });
    if (nombreCambia) return setConfirmar(true);
    enviar(false);
  };

  return (
    <div className="space-y-5">
      <form onSubmit={guardar} className="space-y-5" noValidate>
        <Block title={dispatcher ? tx(locale, 'Nombre de tu operación de dispatch', 'Your dispatch business name') : tx(locale, 'Nombre de la empresa', 'Company name')}
          desc={dispatcher
            ? tx(locale, 'El nombre de tu cuenta. La empresa de cada perfil, con su MC y DOT, se configura en el bloque de abajo.', 'Your account name. Each profile\'s company, with its MC and DOT, is set in the block below.')
            : tx(locale, 'Debe coincidir con el de tus documentos: el verificador compara contra este nombre.', 'It must match your documents: the verifier compares against this name.')}>
          <input className={inputCls} value={nombre} disabled={!canEdit} onChange={(e) => { setStatus(null); setNombre(e.target.value); }} maxLength={120} />
          {!canEdit && <p className="text-xs text-muted-foreground">{tx(locale, 'Solo el dueño o un administrador de la empresa puede cambiar estos datos.', 'Only the company owner or an admin can change these details.')}</p>}
        </Block>

        <Block title={tx(locale, 'Tipo de camión', 'Truck type')} desc={tx(locale, 'Elige el equipo que maneja tu empresa (solo uno).', 'Choose the equipment your company runs (only one).')}>
          <div role="radiogroup" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {TRUCKS.map((t) => {
              const on = tipos.includes(t.id);
              return (
                <button key={t.id} type="button" disabled={!canEdit} onClick={() => toggle(t.id)} role="radio" aria-checked={on}
                  className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${on ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-card hover:bg-muted text-muted-foreground'}`}>
                  {t.label}{on && <Check className="w-4 h-4 text-t-text-accent" />}
                </button>
              );
            })}
          </div>
        </Block>

        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            {status && <span className={`text-sm flex items-center gap-1 ${status.ok ? 'text-t-success' : 'text-t-danger'}`}>{status.ok && <CheckCircle2 className="w-4 h-4" />}{status.msg}</span>}
            <button type="submit" disabled={busy || !hayCambios} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {tx(locale, 'Guardar', 'Save')}
            </button>
          </div>
        )}
      </form>

      {confirmar && <ConfirmName locale={locale} anterior={org.name} nuevo={clean(nombre)} busy={busy} onCancel={() => setConfirmar(false)} onConfirm={() => enviar(true)} />}

      {dispatcher && <ProfileCompany locale={locale} orgId={orgId} />}
    </div>
  );
}

// Empresa del perfil activo (solo dispatcher): nombre legal, MC y DOT.
function ProfileCompany({ locale, orgId }) {
  const { activeProfileId, profiles, setUnsavedChanges } = useProfile();
  const perfil = (profiles || []).find((p) => p.id === activeProfileId)?.name || '';
  const [carriers, setCarriers] = useState(null);
  const [form, setForm] = useState({ company_name: '', mc_number: '', dot_number: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const [status, setStatus] = useState(null);

  useEffect(() => {
    let active = true;
    filterByOrg(base44.entities.CarrierProfile, orgId)
      .then((rows) => { if (active) setCarriers(rows || []); })
      .catch(() => { if (active) setCarriers([]); });
    return () => { active = false; };
  }, [orgId]);

  const actual = carrierForProfile(carriers, activeProfileId);
  // Al cambiar de perfil (o al cargar), el formulario muestra la empresa de ese perfil.
  useEffect(() => {
    setForm({ company_name: actual?.company_name || '', mc_number: actual?.mc_number || '', dot_number: actual?.dot_number || '' });
    setErrors({}); setStatus(null);
  }, [activeProfileId, actual?.id, carriers]); // eslint-disable-line react-hooks/exhaustive-deps

  const data = normalizeCompany(form);
  const cambios = data.company_name !== clean(actual?.company_name) || data.mc_number !== String(actual?.mc_number || '') || data.dot_number !== String(actual?.dot_number || '');
  // Cambiar de perfil con cambios sin guardar pide confirmación (igual que la Calculadora).
  useEffect(() => {
    setUnsavedChanges?.('ProfileCompany', cambios);
    return () => setUnsavedChanges?.('ProfileCompany', false);
  }, [cambios]); // eslint-disable-line react-hooks/exhaustive-deps

  if (carriers === null) return <Loading locale={locale} />;

  const set = (k, v) => { setStatus(null); setForm((f) => ({ ...f, [k]: v })); };

  const enviar = async () => {
    setBusy(true); setStatus(null);
    try {
      const campos = { company_name: data.company_name, mc_number: data.mc_number || null, dot_number: data.dot_number || null };
      const guardado = actual
        ? await base44.entities.CarrierProfile.update(actual.id, campos)
        : await base44.entities.CarrierProfile.create({ organization_id: orgId, profile_key: String(activeProfileId), active: true, ...campos });
      const fila = { ...(actual || {}), ...(guardado || {}), ...campos, profile_key: String(activeProfileId) };
      setCarriers((rows) => [...(rows || []).filter((r) => r.id !== fila.id), fila]);
      setConfirmar(false);
      setStatus({ ok: true, msg: tx(locale, 'Empresa del perfil guardada.', 'Profile company saved.') });
    } catch (e) {
      setConfirmar(false);
      setStatus({ ok: false, msg: errMsg(e) || tx(locale, 'No se pudo guardar la empresa del perfil.', 'The profile company could not be saved.') });
    } finally { setBusy(false); }
  };

  const guardar = (ev) => {
    ev.preventDefault();
    const errs = validateCompany(data, locale);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    // Cambiar el nombre de una empresa ya registrada pide confirmación.
    if (actual && data.company_name !== clean(actual.company_name)) return setConfirmar(true);
    enviar();
  };

  const err = (k) => errors[k] && <p className="text-xs text-t-danger mt-1">{errors[k]}</p>;

  return (
    <form onSubmit={guardar} className="space-y-5" noValidate>
      <Block title={tx(locale, `Empresa del perfil: ${perfil}`, `Company of the profile: ${perfil}`)}
        desc={tx(locale, 'Cada perfil tiene su propia empresa. El verificador compara los documentos de este perfil contra este nombre, MC y DOT. Cambia de perfil arriba para editar otra.',
          'Each profile has its own company. The verifier compares this profile\'s documents against this name, MC and DOT. Switch profile at the top to edit another one.')}>
        {!actual && <p className="text-xs text-t-warning">{tx(locale, 'Este perfil aún no tiene empresa registrada.', 'This profile has no company registered yet.')}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="sm:col-span-3 text-xs text-muted-foreground space-y-1 block">
            <span>{tx(locale, 'Nombre legal de la empresa', 'Legal company name')}</span>
            <input className={inputCls} value={form.company_name} onChange={(e) => set('company_name', e.target.value)} maxLength={120} placeholder="ABC Trucking LLC" />
            {err('company_name')}
          </label>
          <label className="text-xs text-muted-foreground space-y-1 block">
            <span>MC</span>
            <input className={inputCls} value={form.mc_number} onChange={(e) => set('mc_number', e.target.value)} inputMode="numeric" placeholder={tx(locale, 'Solo números', 'Numbers only')} />
            {err('mc_number')}
          </label>
          <label className="text-xs text-muted-foreground space-y-1 block">
            <span>DOT</span>
            <input className={inputCls} value={form.dot_number} onChange={(e) => set('dot_number', e.target.value)} inputMode="numeric" placeholder={tx(locale, 'Solo números', 'Numbers only')} />
            {err('dot_number')}
          </label>
        </div>
      </Block>
      <div className="flex items-center justify-end gap-3">
        {status && <span className={`text-sm flex items-center gap-1 ${status.ok ? 'text-t-success' : 'text-t-danger'}`}>{status.ok && <CheckCircle2 className="w-4 h-4" />}{status.msg}</span>}
        <button type="submit" disabled={busy || !cambios} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover disabled:opacity-50">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {tx(locale, 'Guardar empresa del perfil', 'Save profile company')}
        </button>
      </div>
      {confirmar && <ConfirmName locale={locale} perfil={perfil} anterior={actual?.company_name} nuevo={data.company_name} busy={busy} onCancel={() => setConfirmar(false)} onConfirm={enviar} />}
    </form>
  );
}

function Loading({ locale }) {
  return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> {tx(locale, 'Cargando…', 'Loading…')}</div>;
}
