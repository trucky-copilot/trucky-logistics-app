// E7 (plan 3-dic): la conexión de Gmail se guarda en el servidor y no vence cada hora.
import { assertEquals, assertRejects, assert } from 'jsr:@std/assert@1';
import { cifrar, descifrar, canjearCodigo, renovarPermiso, configGoogle, perfilValido } from '../base44/shared/gmailTokens.ts';

const SECRETO = 'secreto-de-prueba-largo-123456';
const cfg = { clientId: 'cid', clientSecret: 'csecret' };
const respuesta = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

Deno.test('el refresh token se guarda cifrado y se recupera igual', async () => {
  const c = await cifrar('1//refresh-abc', SECRETO);
  assert(c.startsWith('v1.') && !c.includes('refresh-abc'));
  assertEquals(await descifrar(c, SECRETO), '1//refresh-abc');
  await assertRejects(() => descifrar(c, 'otro-secreto-distinto-123456'));
  await assertRejects(() => cifrar('x', 'corto'), Error, 'GMAIL_KEY_MISSING');
});

Deno.test('canjea el código del popup con redirect postmessage', async () => {
  let enviado = '';
  const f = ((_u: string, init: RequestInit) => { enviado = String(init.body); return respuesta(200, { access_token: 'at', refresh_token: 'rt', expires_in: 3599 }); }) as typeof fetch;
  const r = await canjearCodigo('code-1', cfg, f);
  assertEquals(r, { accessToken: 'at', refreshToken: 'rt', expiresIn: 3599 });
  assert(enviado.includes('redirect_uri=postmessage') && enviado.includes('grant_type=authorization_code'));
});

Deno.test('renueva el permiso; si Google lo revocó pide reconectar', async () => {
  const ok = (() => respuesta(200, { access_token: 'nuevo', expires_in: 3600 })) as typeof fetch;
  assertEquals((await renovarPermiso('rt', cfg, ok)).accessToken, 'nuevo');
  const revocado = (() => respuesta(400, { error: 'invalid_grant' })) as typeof fetch;
  await assertRejects(() => renovarPermiso('rt', cfg, revocado), Error, 'GMAIL_RECONNECT');
});

Deno.test('sin el secreto de Google el servicio queda sin configurar', () => {
  let err = '';
  try { configGoogle(() => undefined); } catch (e) { err = (e as Error).message; }
  assertEquals(err, 'GMAIL_NOT_CONFIGURED');
  assertEquals(configGoogle((k) => (k === 'GMAIL_CLIENT_SECRET' ? 's' : undefined)).clientSecret, 's');
});

Deno.test('perfil válido', () => {
  assertEquals(perfilValido('2'), '2');
  assertEquals(perfilValido('../x'), '1');
});

Deno.test('la pantalla pide el permiso al servidor antes de abrir ventanas', async () => {
  const helper = await Deno.readTextFile(new URL('../src/lib/googleAuthHelper.js', import.meta.url));
  assert(helper.includes("base44.functions.invoke('gmailToken'"));
  assert(helper.includes('initCodeClient'));
  const entidad = JSON.parse(await Deno.readTextFile(new URL('../base44/entities/GmailConnection.jsonc', import.meta.url)));
  assertEquals(entidad.rls.read, { user_condition: { role: 'admin' } });
});
