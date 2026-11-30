// Empresa por perfil (dispatcher): cada perfil tiene su propia empresa (nombre
// legal, MC y DOT) en CarrierProfile, marcada con profile_key = id del perfil.
// El verificador compara los documentos de un perfil contra esa empresa.
// Funciones puras: las usan Onboarding, Configuración → Empresa, el verificador y las pruebas.
import { onlyDigits } from './profileValidation.js';

export const esCarrier = (rol) => rol === 'carrier';

/** La empresa del perfil (o null). Sin profile_key no es de ningún perfil. */
export function carrierForProfile(carriers, profileKey) {
  const key = String(profileKey ?? '');
  if (!key) return null;
  return (carriers || []).find((c) => String(c?.profile_key ?? '') === key) || null;
}

export function normalizeCompany(input) {
  return {
    company_name: String(input?.company_name ?? '').replace(/\s+/g, ' ').trim(),
    mc_number: onlyDigits(input?.mc_number),
    dot_number: onlyDigits(input?.dot_number),
  };
}

/** { campo: mensaje } con los errores; vacío = todo bien. */
export function validateCompany(data, locale = 'es') {
  const en = locale === 'en';
  const e = {};
  if (data.company_name.length < 2 || data.company_name.length > 120) {
    e.company_name = en ? 'Legal name: 2 to 120 characters.' : 'Nombre legal: de 2 a 120 caracteres.';
  }
  if (data.mc_number && (data.mc_number.length < 4 || data.mc_number.length > 8)) {
    e.mc_number = en ? 'MC: 4 to 8 digits.' : 'MC: de 4 a 8 dígitos.';
  }
  if (data.dot_number && (data.dot_number.length < 5 || data.dot_number.length > 8)) {
    e.dot_number = en ? 'DOT: 5 to 8 digits.' : 'DOT: de 5 a 8 dígitos.';
  }
  return e;
}

/**
 * Empresas escritas en el registro → perfiles a crear. El primero es el perfil
 * "1" (el que ya existe por defecto); los demás reciben una clave nueva.
 * Respeta el tope de perfiles del plan y descarta filas vacías.
 */
export function onboardingProfiles(empresas, maxPerfiles, newKey = (i) => `${Date.now()}${i}`) {
  const limpias = (empresas || [])
    .map((e) => ({ ...normalizeCompany({ company_name: e?.nombre, mc_number: e?.mc }) }))
    .filter((e) => e.company_name);
  return limpias.slice(0, Math.max(1, Number(maxPerfiles) || 1))
    .map((e, i) => ({ key: i === 0 ? '1' : newKey(i), ...e }));
}
