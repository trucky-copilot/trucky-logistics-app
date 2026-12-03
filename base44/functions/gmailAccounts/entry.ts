// G1 (plan 3-dic): cuentas de Gmail conectadas al perfil. Sin permisos ni tokens:
// solo el correo, si es la principal y desde cuándo está conectada. Con
// `principal` en el cuerpo, marca esa cuenta como la principal.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { perfilValido, correoValido } from '../../shared/gmailTokens.ts';

const json = (body: unknown, status = 200) => Response.json(body, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ code: 'METHOD_NOT_ALLOWED' }, 405);
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user?.email) return json({ code: 'UNAUTHORIZED' }, 401);
    const usuario = String(user.email).toLowerCase().trim();
    const body = await req.json().catch(() => ({}));
    const profile_id = perfilValido(body?.profile_id);
    const db = base44.asServiceRole.entities;
    let cuentas = await db.GmailConnection.filter({ usuario, profile_id });

    const nueva = correoValido(body?.principal);
    if (nueva) {
      if (!cuentas.some((c: any) => c.gmail_email === nueva)) return json({ code: 'GMAIL_ACCOUNT_NOT_FOUND' }, 404);
      for (const c of cuentas) {
        const debe = c.gmail_email === nueva;
        if (Boolean(c.principal) !== debe) await db.GmailConnection.update(c.id, { principal: debe });
      }
      cuentas = await db.GmailConnection.filter({ usuario, profile_id });
    }

    const lista = cuentas
      .map((c: any) => ({ email: c.gmail_email, principal: Boolean(c.principal), conectado_en: c.conectado_en || null }))
      .sort((a: any, b: any) => Number(b.principal) - Number(a.principal) || String(a.email).localeCompare(String(b.email)));
    if (lista.length && !lista.some((c: any) => c.principal)) lista[0].principal = true;
    return json({ cuentas: lista });
  } catch (error) {
    console.error('[gmailAccounts]', error instanceof Error ? error.message : 'error');
    return json({ code: 'GMAIL_ACCOUNTS_FAILED' }, 500);
  }
});
