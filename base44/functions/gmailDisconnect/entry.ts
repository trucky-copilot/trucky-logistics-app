// E7 (plan 3-dic): desconecta Gmail del perfil: revoca el permiso en Google y
// borra lo guardado.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { revocar, descifrar, perfilValido } from '../../shared/gmailTokens.ts';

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
    const conexiones = await db.GmailConnection.filter({ usuario, profile_id });
    for (const c of conexiones) {
      try { await revocar(await descifrar(c.refresh_token_cifrado, Deno.env.get('TRUCKY_SERVER_SECRET') || '')); } catch (_) { /* ya no servía */ }
      await db.GmailConnection.delete(c.id).catch(() => {});
    }
    return json({ ok: true });
  } catch (error) {
    console.error('[gmailDisconnect]', error instanceof Error ? error.message : 'error');
    return json({ code: 'GMAIL_DISCONNECT_FAILED' }, 500);
  }
});
