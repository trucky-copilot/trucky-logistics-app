import { base44 } from '@/api/base44Client';

export const GOOGLE_CLIENT_ID = '940005071153-h3ec1g6i15qo8nkabvrlgijbsas8g9ks.apps.googleusercontent.com';
export const GOOGLE_SCOPES = 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/userinfo.email';

// ── Almacenamiento del token ────────────────────────────────────────────────
// El access token de Google permite leer y enviar desde el buzón personal del
// usuario. Nunca se guarda en localStorage (persistente y legible por cualquier
// script de la página): vive solo en sessionStorage, que se borra al cerrar la
// pestaña y al cerrar sesión.
const TOKEN_PREFIX = 'trucky_oauth_token_';
const EMAIL_PREFIX = 'trucky_oauth_email_';

// Borra las claves que versiones anteriores dejaban en localStorage.
function purgeLegacyGoogleStorage() {
  try {
    const legacyKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith(TOKEN_PREFIX) ||
        key.startsWith(EMAIL_PREFIX) ||
        key === 'trucky_google_token' ||
        key === 'trucky_google_email'
      ) {
        legacyKeys.push(key);
      }
    }
    legacyKeys.forEach((key) => localStorage.removeItem(key));
  } catch (_) {}
}

if (typeof window !== 'undefined') {
  purgeLegacyGoogleStorage();
}

// La CUENTA de Gmail del perfil se recuerda en localStorage (sobrevive a cerrar
// la pestaña). El token sigue en sessionStorage porque caduca en ~1 hora.
// Antes la cuenta también se perdía al cerrar la pestaña: desaparecía el correo
// junto a "filter active" y la bandeja dejaba de filtrar por cuenta.
const ACCOUNT_PREFIX = 'trucky_gmail_account_';

// E7 (plan 3-dic): vencimiento del permiso de una hora. Vencido = se pide uno nuevo
// al servidor, que guarda la conexión de larga duración (gmailToken).
const EXP_PREFIX = 'trucky_gmail_exp_';
const MARGEN_MS = 60 * 1000;
// Perfil de la última consulta, para las llamadas que no lo pasan.
let ultimoPerfil = '1';

export function getStoredGoogleAuth(profileId = '1') {
  if (typeof window === 'undefined') return { token: null, email: null };
  ultimoPerfil = profileId || ultimoPerfil;
  const vence = Number(sessionStorage.getItem(`${EXP_PREFIX}${profileId}`) || 0);
  const vigente = !vence || vence - MARGEN_MS > Date.now();
  const token = vigente ? (sessionStorage.getItem(`${TOKEN_PREFIX}${profileId}`) || null) : null;
  let email = sessionStorage.getItem(`${EMAIL_PREFIX}${profileId}`) || null;
  if (!email) {
    try { email = localStorage.getItem(`${ACCOUNT_PREFIX}${profileId}`) || null; } catch (_) {}
  }
  return { token, email };
}

export function saveStoredGoogleAuth(token, email, profileId = '1', expiresAt = Date.now() + 55 * 60 * 1000) {
  if (!token) return;
  ultimoPerfil = profileId || ultimoPerfil;
  sessionStorage.setItem(`${TOKEN_PREFIX}${profileId}`, token);
  sessionStorage.setItem(`${EXP_PREFIX}${profileId}`, String(expiresAt));
  if (email) sessionStorage.setItem(`${EMAIL_PREFIX}${profileId}`, email);
  if (email && String(email).includes('@')) {
    try { localStorage.setItem(`${ACCOUNT_PREFIX}${profileId}`, String(email).toLowerCase().trim()); } catch (_) {}
  }
}

export function clearStoredGoogleAuth(profileId = '1') {
  if (typeof window === 'undefined') return;
  sessionStorage.removeItem(`${TOKEN_PREFIX}${profileId}`);
  sessionStorage.removeItem(`${EMAIL_PREFIX}${profileId}`);
  sessionStorage.removeItem(`${EXP_PREFIX}${profileId}`);
}

/**
 * E7: pide al servidor un permiso nuevo con la conexión guardada. No abre ninguna
 * ventana. Devuelve { token, email } o null si el perfil no tiene Gmail conectado.
 */
export async function obtenerPermisoGuardado(profileId = ultimoPerfil, gmailEmail = null) {
  try {
    const res = await base44.functions.invoke('gmailToken', { profile_id: profileId, ...(gmailEmail ? { gmail_email: gmailEmail } : {}) });
    const d = res?.data;
    if (d?.accessToken) {
      // G1: el permiso de una cuenta que no es la principal no reemplaza al del perfil.
      if (!gmailEmail) saveStoredGoogleAuth(d.accessToken, d.email, profileId, d.expiresAt);
      return { token: d.accessToken, email: d.email || gmailEmail || null };
    }
  } catch (_) { /* sin conexión guardada, vencida o servicio no configurado */ }
  return null;
}

/**
 * QA 2-dic: ¿la conexión de Gmail del perfil venció? Hay una cuenta recordada pero
 * no hay permiso vigente ni el servidor pudo dar uno. Las pantallas muestran
 * "Reconectar Gmail" en vez de "Conectado".
 */
export async function gmailVencido(profileId = ultimoPerfil) {
  const { token, email } = getStoredGoogleAuth(profileId);
  if (token || !email) return false;
  return !(await obtenerPermisoGuardado(profileId));
}

// E7: popup de Google en modo "código" (no vence cada hora: el servidor lo canjea).
function pedirCodigoGoogle(loginHint = '') {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.google?.accounts?.oauth2?.initCodeClient) {
      return reject(new Error('El servicio de autenticación de Google se está inicializando. Por favor intenta en unos segundos.'));
    }
    const timer = setTimeout(() => reject(new Error(GMAIL_NOT_CONNECTED)), GOOGLE_POPUP_TIMEOUT_MS);
    try {
      const hint = loginHint && String(loginHint).includes('@') ? String(loginHint) : '';
      const client = window.google.accounts.oauth2.initCodeClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: GOOGLE_SCOPES,
        ux_mode: 'popup',
        select_account: true,
        ...(hint ? { login_hint: hint } : {}),
        callback: (resp) => {
          clearTimeout(timer);
          if (resp?.code) resolve(resp.code);
          else reject(new Error(resp?.error_description || resp?.error || GMAIL_NOT_CONNECTED));
        },
        error_callback: () => { clearTimeout(timer); reject(new Error(GMAIL_NOT_CONNECTED)); },
      });
      client.requestCode();
    } catch (err) {
      clearTimeout(timer);
      reject(err);
    }
  });
}

/**
 * E7: conecta Gmail una sola vez (desde un clic del usuario). El servidor guarda la
 * conexión y, de ahí en adelante, los permisos se renuevan solos. Si el servidor aún
 * no tiene configurado el secreto de Google, se usa el permiso de una hora de antes.
 */
export async function conectarGmail(profileId = ultimoPerfil, loginHint = '', { permitirTemporal = true } = {}) {
  ultimoPerfil = profileId || ultimoPerfil;
  const code = await pedirCodigoGoogle(loginHint);
  try {
    const res = await base44.functions.invoke('gmailConnect', { code, profile_id: profileId });
    const d = res?.data;
    if (d?.accessToken) {
      // G1: solo la cuenta principal ocupa el lugar del perfil.
      if (d.principal !== false) saveStoredGoogleAuth(d.accessToken, d.email, profileId, d.expiresAt);
      return { token: d.accessToken, email: d.email || null, principal: d.principal !== false };
    }
  } catch (err) {
    const codigo = err?.response?.data?.code || err?.data?.code || '';
    if (!permitirTemporal) throw new Error(codigo || err?.message || 'GMAIL_CONNECT_FAILED');
    if (codigo !== 'GMAIL_NOT_CONFIGURED' && codigo !== 'GMAIL_NO_REFRESH') throw err;
  }
  const r = await pedirPermisoTemporal('select_account', loginHint);
  saveStoredGoogleAuth(r.token, r.email, profileId);
  return r;
}

/**
 * Solicita o renueva un token de Google OAuth 2.0.
 * Si ya se otorgaron permisos previos, Google renueva sin interrupciones.
 */
// loginHint: sugiere a Google la cuenta del perfil para no cambiarla por error.
export const GMAIL_NOT_CONNECTED = 'GMAIL_NOT_CONNECTED';
export const GOOGLE_POPUP_TIMEOUT_MS = 60000;
// QA 2-dic: la renovación en silencio no puede dejar el envío 30 s en "Enviando…".
const SILENCIO_TIMEOUT_MS = 8000;

// G1 (plan 3-dic): cuentas de Gmail del perfil (sin tokens).
export async function listarCuentasGmail(profileId = ultimoPerfil) {
  const res = await base44.functions.invoke('gmailAccounts', { profile_id: profileId });
  return Array.isArray(res?.data?.cuentas) ? res.data.cuentas : [];
}

export async function hacerPrincipalGmail(profileId, email) {
  const res = await base44.functions.invoke('gmailAccounts', { profile_id: profileId, principal: email });
  clearStoredGoogleAuth(profileId);
  try { localStorage.setItem(`${ACCOUNT_PREFIX}${profileId}`, String(email).toLowerCase().trim()); } catch (_) {}
  await obtenerPermisoGuardado(profileId);
  return Array.isArray(res?.data?.cuentas) ? res.data.cuentas : [];
}

export async function desconectarGmail(profileId, email) {
  await base44.functions.invoke('gmailDisconnect', { profile_id: profileId, gmail_email: email });
  const actual = getStoredGoogleAuth(profileId).email;
  if (!actual || String(actual).toLowerCase() === String(email).toLowerCase()) {
    clearStoredGoogleAuth(profileId);
    try { localStorage.removeItem(`${ACCOUNT_PREFIX}${profileId}`); } catch (_) {}
    await obtenerPermisoGuardado(profileId);
  }
}

// Permiso de una hora (flujo anterior). Queda como respaldo.
function pedirPermisoTemporal(promptMode = '', loginHint = '') {
  return new Promise((_resolve, _reject) => {
    // QA 13-nov: si la ventana de Google se cerraba o se bloqueaba, la promesa no
    // terminaba nunca y el envío quedaba en "Enviando…". Ahora se corta siempre.
    let done = false;
    const timer = setTimeout(() => reject(new Error(GMAIL_NOT_CONNECTED)), promptMode ? GOOGLE_POPUP_TIMEOUT_MS : SILENCIO_TIMEOUT_MS);
    const resolve = (v) => { if (!done) { done = true; clearTimeout(timer); _resolve(v); } };
    const reject = (e) => { if (!done) { done = true; clearTimeout(timer); _reject(e); } };
    if (typeof window === 'undefined' || !window.google?.accounts?.oauth2) {
      return reject(new Error('El servicio de autenticación de Google se está inicializando. Por favor intenta en unos segundos.'));
    }

    try {
      const client = window.google.accounts.oauth2.initTokenClient({
        client_id: GOOGLE_CLIENT_ID,
        scope: GOOGLE_SCOPES,
        callback: async (tokenResponse) => {
          if (tokenResponse?.error) {
            return reject(new Error(tokenResponse.error_description || tokenResponse.error));
          }
          if (tokenResponse?.access_token) {
            const token = tokenResponse.access_token;
            let email = null;
            try {
              const infoRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                headers: { Authorization: `Bearer ${token}` }
              });
              const info = await infoRes.json();
              email = info.email || null;
            } catch (_) {}
            resolve({ token, email });
          } else {
            reject(new Error('No se recibió token de acceso de Google.'));
          }
        },
        // Ventana cerrada o bloqueada por el navegador.
        error_callback: () => reject(new Error(GMAIL_NOT_CONNECTED)),
      });

      const hint = loginHint && String(loginHint).includes('@') ? String(loginHint) : '';
      client.requestAccessToken(hint ? { prompt: promptMode, login_hint: hint, hint } : { prompt: promptMode });
    } catch (err) {
      reject(err);
    }
  });
}

/**
 * E7: primero pide el permiso al servidor (sin ventanas). Si el perfil no tiene la
 * conexión guardada: en modo silencioso intenta el permiso de antes; si se pide
 * elegir cuenta, conecta Gmail con el flujo que no vence.
 */
export async function requestGoogleToken(promptMode = '', loginHint = '') {
  const guardado = await obtenerPermisoGuardado(ultimoPerfil);
  if (guardado) return guardado;
  if (!promptMode) return pedirPermisoTemporal('', loginHint);
  return conectarGmail(ultimoPerfil, loginHint);
}

/**
 * Obtiene un token válido sin obligar al usuario a pasar por "Sincronizar":
 * primero intenta en silencio (permisos ya otorgados) y, si Google exige que el
 * usuario confirme la cuenta, abre la ventana de selección desde el mismo envío.
 */
async function obtainGoogleToken(loginHint = '') {
  try {
    return await requestGoogleToken('', loginHint);
  } catch (_) {
    try {
      return await conectarGmail(ultimoPerfil, loginHint);
    } catch (err) {
      throw new Error(
        err?.message ||
        'No se pudo conectar con Google. Autoriza el acceso a Gmail para enviar el correo.'
      );
    }
  }
}

/**
 * Despacho transparente de correo:
 * Si el token no existe o expiró (401/403/scope), renueva internamente sin necesidad de
 * ir manualmente a la sección de correos ni hacer clic en sincronizar.
 */
/**
 * ¿El error es de token vencido o inválido? Google responde en inglés
 * ("Request had invalid authentication credentials", "UNAUTHENTICATED"…) y
 * antes solo se buscaba "401" o "autenticación", así que no se renovaba el token.
 */
export function isGoogleAuthError(text = '') {
  const t = String(text).toLowerCase();
  return [
    '401', '403', 'autenticación', 'autenticacion', 'authentication', 'credentials',
    'unauthenticated', 'unauthorized', 'invalid_grant', 'invalid_token',
    'expected oauth', 'insufficient permission', 'scope', 'token expired',
  ].some(k => t.includes(k));
}

/**
 * Guarda el token nuevo SOLO si es de la misma cuenta que ya tiene el perfil.
 * Antes, al enviar con otra cuenta, se sobrescribía la cuenta del perfil y la
 * bandeja (sincronizada con otra) empezaba a mezclar correos.
 */
function keepProfileAccount(fresh, profileEmail, profileId) {
  const same = !profileEmail || !fresh.email ||
    String(fresh.email).toLowerCase() === String(profileEmail).toLowerCase();
  if (same) saveStoredGoogleAuth(fresh.token, fresh.email || profileEmail, profileId);
  return fresh.email || profileEmail;
}

/** Conecta Gmail desde la ventana de envío (clic del usuario). Devuelve la cuenta conectada. */
export async function connectGmail(profileId = '1', loginHint = '') {
  ultimoPerfil = profileId || ultimoPerfil;
  const result = await obtainGoogleToken(loginHint);
  if (!result?.token) throw new Error(GMAIL_NOT_CONNECTED);
  saveStoredGoogleAuth(result.token, result.email, profileId);
  return result.email || '';
}

export async function sendEmailWithAutoAuth({
  to,
  subject,
  content,
  organization_id,
  profile_id = '1',
  remitente_nombre = 'Trucky User',
  categoria = 'cargas',
  load_id = null,
  threadId = null,
  inReplyTo = null,
  references = null,
  etiquetas = null,
  es_importante = false,
  autoConnect = true,
  cuenta = null,
}) {
  let { token, email } = getStoredGoogleAuth(profile_id);
  // G1/G2: la plantilla puede indicar desde qué cuenta se envía.
  if (cuenta && String(cuenta).toLowerCase() !== String(email || '').toLowerCase()) {
    const enviarDesde = async () => {
      const permiso = await obtenerPermisoGuardado(profile_id, cuenta);
      if (!permiso?.token) throw new Error(GMAIL_NOT_CONNECTED);
      return base44.functions.invoke('sendGmail', {
        accessToken: permiso.token, gmailUser: cuenta, to, subject, content, categoria, organization_id, profile_id,
        remitente_nombre, load_id, threadId, inReplyTo: threadId ? inReplyTo : null, references: threadId ? references : null,
        etiquetas, es_importante,
      });
    };
    return enviarDesde();
  }
  // E7: permiso vencido o pestaña nueva → se pide al servidor sin abrir ventanas.
  if (!token) {
    const guardado = await obtenerPermisoGuardado(profile_id);
    if (guardado) { token = guardado.token; email = email || guardado.email; }
  }

  if (!token) {
    // Chat (opción 3, QA 13-nov): la conexión se hace antes, desde la ventana de
    // envío ("Conectar Gmail"), para que el usuario vea desde qué cuenta sale.
    if (!autoConnect) throw new Error(GMAIL_NOT_CONNECTED);
    // Bandeja de Emails: se conecta al enviar (ahora con corte si la ventana se cierra).
    const authResult = await obtainGoogleToken(email);
    token = authResult.token;
    email = keepProfileAccount(authResult, email, profile_id);
  }

  const callSend = async (authToken, senderEmail, overrideThreadId = threadId) => {
    return await base44.functions.invoke('sendGmail', {
      accessToken: authToken,
      gmailUser: senderEmail || undefined,
      to,
      subject,
      content,
      categoria,
      organization_id,
      profile_id,
      remitente_nombre,
      load_id,
      threadId: overrideThreadId,
      inReplyTo: overrideThreadId ? inReplyTo : null,
      references: overrideThreadId ? references : null,
      etiquetas,
      es_importante,
    });
  };

  try {
    const res = await callSend(token, email);
    if (res?.data?.error) {
      const errorText = String(res.data.error).toLowerCase();
      if (errorText.includes('404') && threadId) {
        console.warn('[googleAuthHelper] threadId no existe (404), reintentando sin threadId...');
        return await callSend(token, email, null);
      }
      if (isGoogleAuthError(errorText)) {
        // Renovar automáticamente y reintentar de inmediato
        const fresh = await obtainGoogleToken(email);
        const sender = keepProfileAccount(fresh, email, profile_id);
        return await callSend(fresh.token, sender);
      }
    }
    return res;
  } catch (err) {
    const status = err?.status || err?.response?.status;
    const msg = String(err?.response?.data?.error || err?.message || '').toLowerCase();
    if ((status === 404 || msg.includes('404')) && threadId) {
      console.warn('[googleAuthHelper] Error 404 con threadId, reintentando como nuevo mensaje sin threadId...');
      return await callSend(token, email, null);
    }
    if (status === 401 || status === 403 || isGoogleAuthError(msg)) {
      // Renovar automáticamente y reintentar
      const fresh = await obtainGoogleToken(email);
      const sender = keepProfileAccount(fresh, email, profile_id);
      return await callSend(fresh.token, sender);
    }
    throw err;
  }
}