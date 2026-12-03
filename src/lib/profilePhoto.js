// C6 (plan 3-dic): foto de perfil. JPG, PNG o WebP de hasta 5 MB; se muestra
// recortada en círculo en la barra lateral y en Configuración.
export const FOTO_EVENT = 'trucky-foto-perfil';
export const FOTO_TIPOS = ['image/jpeg', 'image/png', 'image/webp'];
export const FOTO_MAX_BYTES = 5 * 1024 * 1024;

// Devuelve null si la foto sirve, o el motivo si no.
export function validarFoto(file) {
  if (!file) return 'sin_archivo';
  if (!FOTO_TIPOS.includes(file.type)) return 'tipo';
  if (file.size > FOTO_MAX_BYTES) return 'tamano';
  return null;
}

export function avisarFoto(url) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(FOTO_EVENT, { detail: { url: url || null } }));
}

// Ajuste 3-dic: copia en este navegador, para que la foto aparezca de inmediato
// en todas las pantallas aunque el perfil tarde en recargarse.
const llaveLocal = (email) => `trucky_foto_${String(email || '').toLowerCase().trim()}`;
export function guardarFotoLocal(email, url) {
  if (!email || typeof window === 'undefined') return;
  try { url ? localStorage.setItem(llaveLocal(email), url) : localStorage.removeItem(llaveLocal(email)); } catch (_) {}
}
export function leerFotoLocal(email) {
  if (!email || typeof window === 'undefined') return null;
  try { return localStorage.getItem(llaveLocal(email)); } catch (_) { return null; }
}
