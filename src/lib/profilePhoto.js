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
