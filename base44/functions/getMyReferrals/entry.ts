// PM-03 · "Mis referidos": empresas que pagaron con el enlace de invitación de este usuario,
// su estado y el bono de 1 mes ($29) para quien invitó (ver shared/referralBonus.ts).
// Solo devuelve nombre de la empresa, fecha y estado; nunca correos ni datos de pago.
import { createClientFromRequest } from 'npm:@base44/sdk@0.8.54';
import { BONO_REFERIDO_CENTAVOS, estadoDesdeStripe, esLive, misReferidos } from '../../shared/referralBonus.ts';

const llave = (live: boolean) => {
  const k = live ? Deno.env.get('STRIPE_LIVE_SECRET_KEY') : Deno.env.get('STRIPE_SECRET_KEY');
  if (!k || !(live ? /^(sk|rk)_live_.+/ : /^(sk|rk)_test_.+/).test(k)) throw Error('STRIPE_KEY_REQUIRED');
  return k;
};

async function stripe(live: boolean, path: string, init: { method?: string; body?: URLSearchParams; idem?: string } = {}) {
  const headers: Record<string, string> = { Authorization: `Bearer ${llave(live)}` };
  if (init.idem) headers['Idempotency-Key'] = init.idem;
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: init.method || 'GET', headers, body: init.body, redirect: 'manual', signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw Error(`STRIPE_${r.status}`);
  return await r.json();
}

export default async function getMyReferrals(req: Request, _ctx: unknown) {
  const reply = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (req.method !== 'POST') return reply({ code: 'METHOD_NOT_ALLOWED' }, 405);
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me();
    const email = String(user?.email || '').toLowerCase().trim();
    if (!email) return reply({ code: 'SESSION_REQUIRED' }, 401);
    const db = client.asServiceRole.entities;

    const resultado = await misReferidos(email, {
      referidas: (correo) => db.Organization.filter({ referido_por: correo }),
      estado: async (org) => {
        const live = esLive(org);
        const subId = live ? org.stripe_live_subscription_id : org.stripe_subscription_id;
        if (!/^sub_[A-Za-z0-9]+$/.test(String(subId || ''))) return 'pendiente';
        const sub = await stripe(live, `subscriptions/${subId}`);
        const facturas = await stripe(live, `invoices?subscription=${subId}&status=paid&limit=10`);
        return estadoDesdeStripe(sub, facturas?.data || []);
      },
      cliente: async (correo, live) => {
        const miembros = await db.OrganizationMember.filter({ user_email: correo, active: true });
        for (const m of Array.isArray(miembros) ? miembros : []) {
          const org = (await db.Organization.filter({ id: m.organization_id }))?.[0];
          const cus = live ? org?.stripe_live_customer_id : org?.stripe_customer_id;
          if (/^cus_[A-Za-z0-9]+$/.test(String(cus || ''))) return cus;
        }
        return null;
      },
      acreditar: async (customer, live, orgId) => {
        // Antes de crear, se busca un crédito ya hecho para esta empresa (por si falló la escritura en Base44).
        const hechos = await stripe(live, `customers/${customer}/balance_transactions?limit=100`);
        const previo = (hechos?.data || []).find((t: any) => t?.metadata?.trucky_referred_org === orgId);
        if (previo?.id) return previo.id;
        const body = new URLSearchParams({
          amount: String(-BONO_REFERIDO_CENTAVOS), currency: 'usd',
          description: 'Trucky: bono por referido (1 mes del plan de $29)',
          'metadata[trucky_referred_org]': orgId,
        });
        const t = await stripe(live, `customers/${customer}/balance_transactions`, { method: 'POST', body, idem: `trucky-referral-bonus-${orgId}` });
        return t.id;
      },
      marcarBono: (orgId, fields) => db.Organization.update(orgId, fields),
    });
    return reply(resultado);
  } catch (e) {
    console.warn('[getMyReferrals]', JSON.stringify({ code: 'REFERRALS_UNAVAILABLE', reason: e instanceof Error ? e.message : 'unknown' }));
    return reply({ code: 'REFERRALS_UNAVAILABLE' }, 503);
  }
}
