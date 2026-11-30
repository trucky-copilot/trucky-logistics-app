// F5 (pruebas de seguridad 30-nov): un contracargo suspende el acceso.
// Mientras el cliente tenga una disputa abierta (o perdida) en Stripe, el plan no
// da acceso. Si la disputa se gana, el acceso vuelve solo. No cancela la suscripción.
// Solo lee de Stripe; el dato nunca viene del navegador.
export const DISPUTA_BLOQUEA = new Set(['warning_needs_response', 'warning_under_review', 'needs_response', 'under_review', 'lost']);

export async function hasOpenDispute(get: (url: URL) => Promise<any>, customer: unknown): Promise<boolean> {
  if (typeof customer !== 'string' || !/^cus_[A-Za-z0-9]+$/.test(customer)) return false;
  const charges = new URL('https://api.stripe.com/v1/charges');
  charges.searchParams.set('customer', customer);
  charges.searchParams.set('limit', '100');
  const lista = await get(charges);
  // Casi siempre no hay ninguno: una sola consulta a Stripe.
  const disputados = (lista?.data || []).filter((c: any) => c?.disputed === true && /^ch_[A-Za-z0-9]+$/.test(c?.id || '')).slice(0, 5);
  for (const c of disputados) {
    const url = new URL('https://api.stripe.com/v1/disputes');
    url.searchParams.set('charge', c.id);
    url.searchParams.set('limit', '10');
    const d = await get(url);
    if ((d?.data || []).some((x: any) => DISPUTA_BLOQUEA.has(x?.status))) return true;
  }
  return false;
}
