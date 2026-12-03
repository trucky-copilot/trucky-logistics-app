// E7/G1 (plan 3-dic): desconecta una cuenta de Gmail del perfil (o todas si no se
// indica cuál): revoca el permiso en Google y borra lo guardado.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { revocar, descifrar, perfilValido, correoValido, elegirCuenta } from '../../shared/gmailTokens.ts';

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
    const todas = await db.GmailConnection.filter({ usuario, profile_id });
    const gmail = correoValido(body?.gmail_email);
    const conexiones = gmail ? todas.filter((c: any) => c.gmail_email === gmail) : todas;
    for (const c of conexiones) {
      try { await revocar(await descifrar(c.refresh_token_cifrado, Deno.env.get('TRUCKY_SERVER_SECRET') || '')); } catch (_) { /* ya no servía */ }
      await db.GmailConnection.delete(c.id).catch(() => {});
    }
    // Si se quitó la principal, otra cuenta del perfil pasa a serlo.
    const quedan = await db.GmailConnection.filter({ usuario, profile_id });
    if (quedan.length && !quedan.some((c: any) => c.principal)) {
      const siguiente = elegirCuenta(quedan);
      if (siguiente) await db.GmailConnection.update(siguiente.id, { principal: true }).catch(() => {});
    }
    return json({ ok: true });
  } catch (error) {
    console.error('[gmailDisconnect]', error instanceof Error ? error.message : 'error');
    return json({ code: 'GMAIL_DISCONNECT_FAILED' }, 500);
  }
});
