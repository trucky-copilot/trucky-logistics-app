// PM-03 · Código de referido: enlace de invitación personal.
// Quien invita comparte `https://www.trucky-ai.com/?invita=CODIGO`. La web de pago
// envía el código a Stripe y, al activarse el plan, Base44 marca la empresa del
// invitado como referida (Organization.referido_por). El enlace no da acceso ni
// descuento: el primer mes gratis sigue siendo solo el código ACADEMY en el pago.
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I/L para que no se confundan
export const CODIGO_VALIDO = /^[A-HJKMNP-Z2-9]{8}$/;
export const WEB_PAGO = 'https://www.trucky-ai.com';

/** Normaliza un código; devuelve null si no tiene la forma esperada. */
export function normalizarCodigo(valor) {
  const c = String(valor || '').trim().toUpperCase();
  return CODIGO_VALIDO.test(c) ? c : null;
}

/** Código personal nuevo de 8 caracteres. */
export function nuevoCodigo(random = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  return Array.from(random(8), (x) => ABC[x % ABC.length]).join('');
}

export const enlaceInvitacion = (codigo) => `${WEB_PAGO}/?invita=${codigo}`;

// PM-03 · Bono para quien invita: 1 mes del plan de $29 por cada referido que paga
// (el crédito lo hace getMyReferrals en Stripe). Textos de la lista "Mis referidos".
const T = (locale, es, en) => (locale === 'en' ? en : es);
export function etiquetaEstado(estado, locale) {
  switch (estado) {
    case 'prueba': return T(locale, 'En su mes gratis', 'On free month');
    case 'pago': return T(locale, 'Pagó su plan', 'Paid plan');
    case 'cancelado': return T(locale, 'Canceló', 'Canceled');
    default: return T(locale, 'Pendiente', 'Pending');
  }
}
export function etiquetaBono(bono, locale) {
  switch (bono) {
    case 'aplicado': return T(locale, 'Ganaste 1 mes (−$29)', 'You earned 1 month (−$29)');
    case 'sin_plan': return T(locale, 'Tu mes gratis se aplica cuando actives tu plan', 'Your free month applies when you activate your plan');
    case 'esperando_pago': return T(locale, 'Ganas 1 mes cuando pague', 'You earn 1 month when they pay');
    default: return T(locale, 'Bono en proceso', 'Bonus in progress');
  }
}
export function resumenReferidos(datos, locale) {
  const n = Array.isArray(datos?.referidos) ? datos.referidos.length : 0;
  const b = Number(datos?.bonos) || 0;
  return T(locale,
    `${n} ${n === 1 ? 'referido' : 'referidos'} · ${b} ${b === 1 ? 'mes ganado' : 'meses ganados'}`,
    `${n} ${n === 1 ? 'referral' : 'referrals'} · ${b} ${b === 1 ? 'month earned' : 'months earned'}`);
}
