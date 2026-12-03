// G1 (plan 3-dic): varias cuentas de Google por perfil. Se conecta cada una una
// sola vez; la principal es la que usan Correos, el chat y las plantillas sin cuenta.
import React, { useCallback, useEffect, useState } from 'react';
import { Mail, Plus, Star, Trash2, Loader2 } from 'lucide-react';
import { useProfile } from '@/lib/ProfileContext';
import { useEffectivePlan as useDemo } from '@/lib/LivePlanProvider';
import { listarCuentasGmail, hacerPrincipalGmail, desconectarGmail, conectarGmail, GMAIL_NOT_CONNECTED } from '@/lib/googleAuthHelper';
import { Card } from './PreferenceControls';

const tx = (locale, es, en) => (locale === 'en' ? en : es);

const motivo = (locale, codigo) => {
  if (codigo === 'GMAIL_NOT_CONFIGURED') return tx(locale, 'Falta configurar la conexión de Google en el servidor (secreto GMAIL_CLIENT_SECRET en Base44).', 'The Google connection is not configured on the server (GMAIL_CLIENT_SECRET secret in Base44).');
  if (codigo === 'GMAIL_NO_REFRESH') return tx(locale, 'Google no entregó el permiso permanente. Quita el acceso de Trucky en myaccount.google.com/permissions y vuelve a conectar.', 'Google did not return a permanent permission. Remove Trucky access at myaccount.google.com/permissions and connect again.');
  return tx(locale, 'No se pudo completar. Intenta de nuevo.', 'Could not complete. Please try again.');
};

export default function GmailAccountsSection({ locale }) {
  const { activeProfileId, profiles } = useProfile();
  const { isDemoUser } = useDemo();
  const perfil = activeProfileId || '1';
  const nombrePerfil = (profiles || []).find((p) => p.id === perfil)?.name || `${tx(locale, 'Perfil', 'Profile')} ${perfil}`;
  const [cuentas, setCuentas] = useState(null);
  const [ocupado, setOcupado] = useState('');
  const [msg, setMsg] = useState(null);

  const cargar = useCallback(async () => {
    try { setCuentas(await listarCuentasGmail(perfil)); }
    catch { setCuentas([]); }
  }, [perfil]);
  useEffect(() => { setCuentas(null); cargar(); }, [cargar]);

  const conectar = async () => {
    setOcupado('conectar'); setMsg(null);
    try {
      const r = await conectarGmail(perfil, '', { permitirTemporal: false });
      setMsg({ ok: true, texto: tx(locale, `Conectada ${r.email}.`, `${r.email} connected.`) });
      await cargar();
    } catch (err) {
      if (String(err?.message) !== GMAIL_NOT_CONNECTED) setMsg({ ok: false, texto: motivo(locale, err?.message) });
    } finally { setOcupado(''); }
  };
  const principal = async (email) => {
    setOcupado(email); setMsg(null);
    try { setCuentas(await hacerPrincipalGmail(perfil, email)); }
    catch { setMsg({ ok: false, texto: motivo(locale) }); }
    finally { setOcupado(''); }
  };
  const quitar = async (email) => {
    if (!window.confirm(tx(locale, `¿Quitar ${email} de este perfil?`, `Remove ${email} from this profile?`))) return;
    setOcupado(email); setMsg(null);
    try { await desconectarGmail(perfil, email); await cargar(); }
    catch { setMsg({ ok: false, texto: motivo(locale) }); }
    finally { setOcupado(''); }
  };

  if (isDemoUser) {
    return <Card><p className="text-sm text-muted-foreground">{tx(locale, 'Conectar correos no está disponible en la versión demo.', 'Connecting email accounts is not available in the demo.')}</p></Card>;
  }

  return (
    <div className="space-y-5">
      <Card
        title={tx(locale, `Correos conectados · ${nombrePerfil}`, `Connected email · ${nombrePerfil}`)}
        desc={tx(locale, 'Conecta cada cuenta una sola vez. La principal es la que usan Correos y el chat; en cada plantilla puedes elegir otra.', 'Connect each account once. The main one is used by Email and the chat; each template can pick another.')}
      >
        {cuentas === null ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> {tx(locale, 'Cargando…', 'Loading…')}</div>
        ) : cuentas.length === 0 ? (
          <p className="text-sm text-muted-foreground">{tx(locale, 'Este perfil aún no tiene cuentas de Google conectadas.', 'This profile has no Google accounts connected yet.')}</p>
        ) : (
          <ul className="space-y-2">
            {cuentas.map((c) => (
              <li key={c.email} className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${c.principal ? 'border-primary bg-primary/10' : 'border-border'}`}>
                <Mail className="w-4 h-4 text-t-text-accent flex-shrink-0" />
                <span className="flex-1 min-w-0 text-sm text-foreground truncate">{c.email}</span>
                {c.principal ? (
                  <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-primary/20 text-t-text-accent">{tx(locale, 'Principal', 'Main')}</span>
                ) : (
                  <button type="button" onClick={() => principal(c.email)} disabled={!!ocupado}
                    className="inline-flex items-center gap-1 text-xs px-3 py-1.5 rounded-full border border-border text-foreground hover:bg-muted disabled:opacity-50">
                    {ocupado === c.email ? <Loader2 className="w-3 h-3 animate-spin" /> : <Star className="w-3 h-3" />} {tx(locale, 'Hacer principal', 'Make main')}
                  </button>
                )}
                <button type="button" onClick={() => quitar(c.email)} disabled={!!ocupado} title={tx(locale, 'Quitar', 'Remove')}
                  className="p-2 rounded-full text-muted-foreground hover:text-t-danger hover:bg-muted disabled:opacity-50">
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={conectar} disabled={!!ocupado}
            className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-t-action-primary-hover disabled:opacity-60">
            {ocupado === 'conectar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {cuentas?.length ? tx(locale, 'Conectar otra cuenta', 'Connect another account') : tx(locale, 'Conectar cuenta de Google', 'Connect Google account')}
          </button>
          {msg && <span className={`text-sm ${msg.ok ? 'text-t-success' : 'text-t-danger'}`}>{msg.texto}</span>}
        </div>
      </Card>
    </div>
  );
}
