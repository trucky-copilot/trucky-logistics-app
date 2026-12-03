// F3-15 · Fase 2 — Perfil personal: nombre, teléfono, MC y DOT (se guardan en
// el UserProfile propio; Base44 solo deja leer/editar el registro del mismo
// usuario). Cambiar correo queda inhabilitado (limitación de Base44). El cambio
// de contraseña no se muestra: Base44 no deja distinguir las cuentas de Google
// (que no tienen contraseña en Trucky) hasta resolver esa limitación.
import React, { useEffect, useState } from 'react';
import { Loader2, Lock, Save, CheckCircle2, Mail, Camera, Trash2 } from 'lucide-react';
import ProfileAvatar from '@/components/ProfileAvatar';
import { validarFoto, avisarFoto, FOTO_TIPOS, guardarFotoLocal } from '@/lib/profilePhoto';
import { base44 } from '@/api/base44Client';
import { useAuth } from '@/lib/AuthContext';
import { useAppState } from '@/lib/AppStateContext';
import { normalizeProfile, validateProfile } from '@/lib/profileValidation';

const tx = (locale, es, en) => (locale === 'en' ? en : es);
const inputCls = 'w-full bg-t-bg-input border border-border rounded-xl px-3 py-2 text-sm text-foreground focus:outline-none focus:border-t-border-focus focus:shadow-focus disabled:opacity-50';

function Field({ label, hint, error, children }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
      {error ? <span className="block text-xs text-t-danger">{error}</span> : hint ? <span className="block text-[11px] text-muted-foreground/70">{hint}</span> : null}
    </label>
  );
}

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

export default function PersonalSection({ locale }) {
  const { user } = useAuth();
  const { userProfile, organization } = useAppState();
  const email = String(user?.email || '').toLowerCase();

  const [record, setRecord] = useState(null);       // UserProfile propio
  const [carrier, setCarrier] = useState(null);     // CarrierProfile de la empresa (si es carrier)
  const [form, setForm] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);       // { ok: boolean, msg }

  useEffect(() => {
    let active = true;
    if (!email) return;
    (async () => {
      const rows = await base44.entities.UserProfile.filter({ usuario: email }).catch(() => []);
      const rec = rows?.[0] || null;
      let cp = null;
      if (organization?.id) {
        const cps = await base44.entities.CarrierProfile.filter({ organization_id: organization.id }).catch(() => []);
        cp = cps?.[0] || null;
      }
      if (!active) return;
      setRecord(rec);
      setCarrier(cp);
      setForm({
        nombre_completo: rec?.nombre_completo || user?.full_name || '',
        telefono: rec?.telefono || '',
        mc_number: rec?.mc_number || cp?.mc_number || '',
        dot_number: rec?.dot_number || cp?.dot_number || '',
      });
    })();
    return () => { active = false; };
  }, [email, organization?.id]);

  // C6 (plan 3-dic): foto de perfil
  const [subiendo, setSubiendo] = useState(false);
  const [fotoMsg, setFotoMsg] = useState(null);
  const guardarFotoUrl = async (url) => {
    if (record) {
      await base44.entities.UserProfile.update(record.id, { foto_url: url });
      setRecord({ ...record, foto_url: url });
    } else {
      setRecord(await base44.entities.UserProfile.create({ usuario: email, foto_url: url }));
    }
    guardarFotoLocal(email, url);
    avisarFoto(url);
    // Ajuste 3-dic: se confirma que el perfil sí guardó la foto (si la tabla no tiene
    // el campo publicado, Base44 lo descarta sin avisar).
    const [guardado] = await base44.entities.UserProfile.filter({ usuario: email }).catch(() => []);
    return (guardado?.foto_url || null) === (url || null);
  };
  const subirFoto = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    const motivo = validarFoto(file);
    if (motivo) {
      if (motivo !== 'sin_archivo') setFotoMsg({ ok: false, msg: motivo === 'tipo' ? tx(locale, 'Usa una imagen JPG, PNG o WebP.', 'Use a JPG, PNG or WebP image.') : tx(locale, 'La foto pesa más de 5 MB.', 'The photo is larger than 5 MB.') });
      return;
    }
    setSubiendo(true); setFotoMsg(null);
    try {
      const { file_url } = await base44.integrations.Core.UploadFile({ file });
      const quedo = await guardarFotoUrl(file_url);
      setFotoMsg(quedo
        ? { ok: true, msg: tx(locale, 'Foto actualizada.', 'Photo updated.') }
        : { ok: false, msg: tx(locale, 'La foto se ve en este navegador, pero tu perfil no la guardó. Hay que publicar en Base44 el campo foto_url de UserProfile.', 'The photo shows in this browser, but your profile did not save it. The UserProfile foto_url field must be published in Base44.') });
    } catch {
      setFotoMsg({ ok: false, msg: tx(locale, 'No se pudo subir la foto. Intenta de nuevo.', 'The photo could not be uploaded. Please try again.') });
    } finally { setSubiendo(false); }
  };
  const quitarFoto = async () => {
    setSubiendo(true); setFotoMsg(null);
    try { await guardarFotoUrl(null); setFotoMsg({ ok: true, msg: tx(locale, 'Foto quitada.', 'Photo removed.') }); }
    catch { setFotoMsg({ ok: false, msg: tx(locale, 'No se pudo quitar la foto.', 'The photo could not be removed.') }); }
    finally { setSubiendo(false); }
  };
  const inicialPerfil = (String(form?.nombre_completo || email || '?').trim()[0] || '?').toUpperCase();

  const set = (k, v) => { setStatus(null); setErrors((e) => ({ ...e, [k]: undefined })); setForm((f) => ({ ...f, [k]: v })); };

  const guardar = async (ev) => {
    ev.preventDefault();
    const data = normalizeProfile(form);
    const errs = validateProfile(data, locale);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true); setStatus(null);
    try {
      if (record) await base44.entities.UserProfile.update(record.id, data);
      else setRecord(await base44.entities.UserProfile.create({ usuario: email, ...data }));
      // Nombre visible en la cuenta (mejor esfuerzo: si la plataforma no lo permite, queda en el perfil).
      try { await base44.auth.updateMe({ full_name: data.nombre_completo }); } catch { /* sin efecto */ }
      // Carriers: el MC/DOT también es el de su empresa (lo usa la firma de los correos).
      const esCarrier = (userProfile?.rol || record?.rol) === 'carrier';
      if (esCarrier && carrier) {
        try { await base44.entities.CarrierProfile.update(carrier.id, { mc_number: data.mc_number || null, dot_number: data.dot_number || null }); } catch { /* sin permiso: queda en el perfil */ }
      }
      setForm(data);
      setStatus({ ok: true, msg: tx(locale, 'Cambios guardados.', 'Changes saved.') });
    } catch {
      setStatus({ ok: false, msg: tx(locale, 'No se pudieron guardar los cambios. Intenta de nuevo.', 'Changes could not be saved. Please try again.') });
    } finally { setSaving(false); }
  };

  if (!form) return <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> {tx(locale, 'Cargando…', 'Loading…')}</div>;

  return (
    <div className="space-y-5">
      <Block title={tx(locale, 'Foto de perfil', 'Profile photo')} desc={tx(locale, 'JPG, PNG o WebP de hasta 5 MB. Se muestra en círculo en el menú.', 'JPG, PNG or WebP up to 5 MB. Shown as a circle in the menu.')}>
        <div className="flex flex-wrap items-center gap-4">
          <ProfileAvatar inicial={inicialPerfil} className="w-20 h-20" textClass="text-2xl" />
          <label className={`inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover cursor-pointer ${subiendo ? 'opacity-60 pointer-events-none' : ''}`}>
            {subiendo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
            {tx(locale, 'Subir foto', 'Upload photo')}
            <input type="file" accept={FOTO_TIPOS.join(',')} className="hidden" onChange={subirFoto} disabled={subiendo} />
          </label>
          {record?.foto_url && (
            <button type="button" onClick={quitarFoto} disabled={subiendo} className="inline-flex items-center gap-2 rounded-full border border-border px-4 py-2 text-sm text-foreground hover:bg-muted disabled:opacity-60">
              <Trash2 className="w-4 h-4" /> {tx(locale, 'Quitar foto', 'Remove photo')}
            </button>
          )}
          {fotoMsg && <span className={`text-sm ${fotoMsg.ok ? 'text-t-success' : 'text-t-danger'}`}>{fotoMsg.msg}</span>}
        </div>
      </Block>
      <Block title={tx(locale, 'Datos personales', 'Personal details')} desc={tx(locale, 'Se usan en tu cuenta y en la firma de tus correos.', 'Used in your account and in your email signature.')}>
        <form onSubmit={guardar} className="space-y-4" noValidate>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label={tx(locale, 'Nombre completo', 'Full name')} error={errors.nombre_completo}>
              <input className={inputCls} value={form.nombre_completo} onChange={(e) => set('nombre_completo', e.target.value)} autoComplete="name" />
            </Field>
            <Field label={tx(locale, 'Teléfono', 'Phone')} hint={tx(locale, 'Ej. +1 305 555 0101', 'E.g. +1 305 555 0101')} error={errors.telefono}>
              <input className={inputCls} value={form.telefono} onChange={(e) => set('telefono', e.target.value)} autoComplete="tel" inputMode="tel" />
            </Field>
            {/* Dispatcher: el MC y el DOT van por perfil, en Empresa y equipos. */}
            {(userProfile?.rol || record?.rol) === 'carrier' && <>
            <Field label="MC" hint={tx(locale, 'Solo números.', 'Numbers only.')} error={errors.mc_number}>
              <input className={inputCls} value={form.mc_number} onChange={(e) => set('mc_number', e.target.value)} inputMode="numeric" />
            </Field>
            <Field label="DOT" hint={tx(locale, 'Solo números.', 'Numbers only.')} error={errors.dot_number}>
              <input className={inputCls} value={form.dot_number} onChange={(e) => set('dot_number', e.target.value)} inputMode="numeric" />
            </Field>
            </>}
          </div>
          <div className="flex items-center justify-end gap-3">
            {status && <span className={`text-sm flex items-center gap-1 ${status.ok ? 'text-t-success' : 'text-t-danger'}`}>{status.ok && <CheckCircle2 className="w-4 h-4" />}{status.msg}</span>}
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover disabled:opacity-60">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {tx(locale, 'Guardar', 'Save')}
            </button>
          </div>
        </form>
      </Block>

      <Block title={tx(locale, 'Correo de la cuenta', 'Account email')}>
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1 flex items-center gap-2 text-sm text-foreground"><Mail className="w-4 h-4 text-muted-foreground" /> {email}</div>
          <button type="button" disabled className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground opacity-60 cursor-not-allowed">
            <Lock className="w-3.5 h-3.5" /> {tx(locale, 'Cambiar correo · Próximamente', 'Change email · Coming soon')}
          </button>
        </div>
      </Block>

    </div>
  );
}
