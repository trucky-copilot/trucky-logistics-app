// E7/G1 (plan 3-dic): conecta una cuenta de Gmail UNA vez (puede haber varias por perfil). Recibe el código del popup de Google,
// lo canjea en el servidor, guarda el refresh token cifrado y devuelve un permiso
// de una hora para usar ya.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { canjearCodigo, correoDeLaCuenta, cifrar, configGoogle, perfilValido } from '../../shared/gmailTokens.ts';

const json = (body: unknown, status = 200) => Response.json(body, { status });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ code: 'METHOD_NOT_ALLOWED' }, 405);
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user?.email) return json({ code: 'UNAUTHORIZED' }, 401);
    const usuario = String(user.email).toLowerCase().trim();

    const body = await req.json().catch(() => null);
    const code = typeof body?.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > 2048) return json({ code: 'INVALID_CODE' }, 400);
    const profile_id = perfilValido(body?.profile_id);

    let cfg;
    try { cfg = configGoogle((k) => Deno.env.get(k)); } catch { return json({ code: 'GMAIL_NOT_CONFIGURED' }, 503); }
    const secreto = Deno.env.get('TRUCKY_SERVER_SECRET') || '';

    const permiso = await canjearCodigo(code, cfg);
    const gmail = await correoDeLaCuenta(permiso.accessToken);
    if (!gmail) return json({ code: 'GMAIL_NO_EMAIL' }, 400);

    const db = base44.asServiceRole.entities;
    const existentes = await db.GmailConnection.filter({ usuario, profile_id });
    const actual = existentes.find((c: any) => c.gmail_email === gmail) || null;
    // Google solo entrega el refresh token la primera vez que se da el permiso; si no
    // llega, se conserva el que ya estaba guardado para esa misma cuenta.
    let refreshCifrado: string | null = permiso.refreshToken ? await cifrar(permiso.refreshToken, secreto) : null;
    if (!refreshCifrado && actual) refreshCifrado = actual.refresh_token_cifrado;
    if (!refreshCifrado) return json({ code: 'GMAIL_NO_REFRESH' }, 409);

    const ahora = new Date().toISOString();
    // G1: la primera cuenta del perfil queda como principal; las demás se suman.
    const hayPrincipal = existentes.some((c: any) => c.principal && c.gmail_email !== gmail);
    const principal = actual ? Boolean(actual.principal) || !hayPrincipal : !hayPrincipal;
    const datos = { usuario, profile_id, gmail_email: gmail, refresh_token_cifrado: refreshCifrado, conectado_en: actual?.conectado_en || ahora, ultimo_uso: ahora, principal };
    if (actual) await db.GmailConnection.update(actual.id, datos);
    else await db.GmailConnection.create(datos);

    return json({ email: gmail, principal, accessToken: permiso.accessToken, expiresAt: Date.now() + permiso.expiresIn * 1000 });
  } catch (error) {
    console.error('[gmailConnect]', error instanceof Error ? error.message : 'error');
    return json({ code: 'GMAIL_CONNECT_FAILED' }, 500);
  }
});
