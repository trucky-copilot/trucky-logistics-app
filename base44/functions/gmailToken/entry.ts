// E7/G1 (plan 3-dic): entrega un permiso nuevo de Gmail (una hora) sin volver a
// preguntar al usuario: de la cuenta pedida (gmail_email) o de la principal del perfil.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { renovarPermiso, descifrar, configGoogle, perfilValido, elegirCuenta, correoValido } from '../../shared/gmailTokens.ts';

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
    const conexion = elegirCuenta(await db.GmailConnection.filter({ usuario, profile_id }), correoValido(body?.gmail_email));
    if (!conexion) return json({ code: 'GMAIL_NOT_CONNECTED' }, 404);

    let cfg;
    try { cfg = configGoogle((k) => Deno.env.get(k)); } catch { return json({ code: 'GMAIL_NOT_CONFIGURED' }, 503); }
    const refresh = await descifrar(conexion.refresh_token_cifrado, Deno.env.get('TRUCKY_SERVER_SECRET') || '');
    try {
      const permiso = await renovarPermiso(refresh, cfg);
      await db.GmailConnection.update(conexion.id, { ultimo_uso: new Date().toISOString() }).catch(() => {});
      return json({ email: conexion.gmail_email, accessToken: permiso.accessToken, expiresAt: Date.now() + permiso.expiresIn * 1000 });
    } catch (e) {
      if (e instanceof Error && e.message === 'GMAIL_RECONNECT') {
        // El usuario quitó el permiso en Google: se borra para pedir conectar de nuevo.
        await db.GmailConnection.delete(conexion.id).catch(() => {});
        // Si era la principal, otra cuenta del perfil pasa a serlo.
        const siguiente = elegirCuenta(await db.GmailConnection.filter({ usuario, profile_id }));
        if (conexion.principal && siguiente) await db.GmailConnection.update(siguiente.id, { principal: true }).catch(() => {});
        return json({ code: 'GMAIL_NOT_CONNECTED', email: conexion.gmail_email }, 404);
      }
      throw e;
    }
  } catch (error) {
    console.error('[gmailToken]', error instanceof Error ? error.message : 'error');
    return json({ code: 'GMAIL_TOKEN_FAILED' }, 500);
  }
});
