// E7 (plan 3-dic): conexión de Gmail que no vence cada hora.
//
// Antes el navegador recibía de Google un permiso de 60 minutos y, al vencer,
// había que volver a conectar Gmail. Ahora la conexión se hace una vez con el
// flujo de "código de autorización": el servidor guarda el permiso de larga
// duración (refresh token) CIFRADO y entrega permisos nuevos de una hora cada vez
// que el navegador los pide, sin volver a preguntar al usuario.
//
// El refresh token nunca sale del servidor ni se guarda en claro.

export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
export const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';

type Fetch = typeof fetch;

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function llave(secreto: string): Promise<CryptoKey> {
  if (!secreto || secreto.length < 16) throw new Error('GMAIL_KEY_MISSING');
  const hash = await crypto.subtle.digest('SHA-256', enc.encode(`gmail-refresh:${secreto}`));
  return crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/** Cifra con AES-GCM; devuelve "v1.<iv>.<datos>" en base64. */
export async function cifrar(texto: string, secreto: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const datos = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await llave(secreto), enc.encode(texto)));
  return `v1.${b64(iv)}.${b64(datos)}`;
}

export async function descifrar(cifrado: string, secreto: string): Promise<string> {
  const [v, iv, datos] = String(cifrado || '').split('.');
  if (v !== 'v1' || !iv || !datos) throw new Error('GMAIL_TOKEN_CORRUPT');
  const plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await llave(secreto), unb64(datos));
  return dec.decode(plano);
}

export interface GoogleConfig { clientId: string; clientSecret: string }

/** Cambia el código del popup de Google por los permisos. redirect_uri "postmessage" = popup. */
export async function canjearCodigo(code: string, cfg: GoogleConfig, f: Fetch = fetch) {
  const res = await f(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: cfg.clientId, client_secret: cfg.clientSecret,
      redirect_uri: 'postmessage', grant_type: 'authorization_code',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw new Error(data.error || 'GMAIL_EXCHANGE_FAILED');
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : null,
    expiresIn: Number(data.expires_in) || 3600,
  };
}

/** Pide a Google un permiso nuevo de una hora con el refresh token guardado. */
export async function renovarPermiso(refreshToken: string, cfg: GoogleConfig, f: Fetch = fetch) {
  const res = await f(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret,
      grant_type: 'refresh_token',
    }),
  });
  const data = await res.json().catch(() => ({}));
  // invalid_grant = el usuario quitó el permiso en Google o el token caducó: hay que reconectar.
  if (!res.ok || !data.access_token) throw new Error(data.error === 'invalid_grant' ? 'GMAIL_RECONNECT' : (data.error || 'GMAIL_REFRESH_FAILED'));
  return { accessToken: String(data.access_token), expiresIn: Number(data.expires_in) || 3600 };
}

export async function correoDeLaCuenta(accessToken: string, f: Fetch = fetch): Promise<string | null> {
  const res = await f(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${accessToken}` } });
  const data = await res.json().catch(() => ({}));
  return data?.email ? String(data.email).toLowerCase().trim() : null;
}

export async function revocar(token: string, f: Fetch = fetch): Promise<void> {
  try {
    await f(`${GOOGLE_REVOKE_URL}?token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  } catch (_) { /* si falla, igual se borra la conexión */ }
}

export const perfilValido = (v: unknown): string => {
  const s = String(v ?? '1').trim();
  return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? s : '1';
};

// Mismo cliente OAuth que usa la pantalla (src/lib/googleAuthHelper.js); es público.
export const GMAIL_CLIENT_ID_DEFAULT = '940005071153-h3ec1g6i15qo8nkabvrlgijbsas8g9ks.apps.googleusercontent.com';

export function configGoogle(env: (k: string) => string | undefined): GoogleConfig {
  const clientId = env('GMAIL_CLIENT_ID') || GMAIL_CLIENT_ID_DEFAULT;
  // El secreto puede estar guardado con cualquiera de los dos nombres en Base44.
  const clientSecret = env('GMAIL_CLIENT_SECRET') || env('GOOGLE_CLIENT_SECRET') || '';
  if (!clientId || !clientSecret) throw new Error('GMAIL_NOT_CONFIGURED');
  return { clientId, clientSecret };
}

// G1 (plan 3-dic): varias cuentas por perfil. La principal es la que se usa si no se
// pide una en particular; si no hay ninguna marcada, la más antigua.
export function elegirCuenta<T extends { gmail_email?: string; principal?: boolean; conectado_en?: string }>(
  conexiones: T[], gmail?: string | null,
): T | null {
  const lista = Array.isArray(conexiones) ? conexiones : [];
  if (gmail) {
    const g = String(gmail).toLowerCase().trim();
    return lista.find((c) => String(c.gmail_email || '').toLowerCase() === g) || null;
  }
  return lista.find((c) => c.principal) ||
    [...lista].sort((a, b) => String(a.conectado_en || '').localeCompare(String(b.conectado_en || '')))[0] || null;
}

export const correoValido = (v: unknown): string | null => {
  const s = String(v ?? '').toLowerCase().trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 254 ? s : null;
};
