// Empresa del perfil activo de un dispatcher (CarrierProfile.profile_key).
// Misma regla que src/lib/profileCompany.js; el id llega del navegador, así que
// solo sirve para ELEGIR entre empresas que ya son de la organización del usuario.
export const PROFILE_KEY = /^[A-Za-z0-9_-]{1,64}$/;

export function safeProfileKey(value: unknown): string | null {
  const key = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return PROFILE_KEY.test(key) ? key : null;
}

export function carrierForProfile(carriers: any[], profileKey: string | null) {
  if (!profileKey) return null;
  return (carriers || []).find((c) => String(c?.profile_key ?? '') === profileKey) || null;
}
