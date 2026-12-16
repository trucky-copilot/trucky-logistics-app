// PM-03 · Bono para quien invita: 1 mes del plan de $29 por cada empresa referida que
// PAGA su plan (el mes gratis de ACADEMY no cuenta como pago). El bono es un crédito
// en Stripe al cliente de quien invitó: su próximo cobro baja $29. Se revisa al abrir
// "Invita y gana" (la app no recibe avisos de Stripe en vivo) y se aplica una sola vez
// por empresa referida.
export const BONO_REFERIDO_CENTAVOS = 2900;

export type EstadoReferido = 'prueba' | 'pago' | 'cancelado' | 'pendiente';
export type EstadoBono = 'aplicado' | 'esperando_pago' | 'sin_plan' | 'pendiente';

export interface ReferidoVista {
  empresa: string;
  desde: string | null;
  estado: EstadoReferido;
  bono: EstadoBono;
}

export interface BonoDeps {
  /** Empresas con referido_por = correo de quien invita. */
  referidas: (email: string) => Promise<any[]>;
  /** Estado real en Stripe de la empresa referida; "pago" solo si tiene una factura pagada con monto > 0. */
  estado: (org: any) => Promise<EstadoReferido>;
  /** Cliente de Stripe de quien invita, en el mismo modo (vivo o prueba) que la empresa referida. */
  cliente: (email: string, live: boolean) => Promise<string | null>;
  /** Crea el crédito (idempotente por empresa referida) y devuelve su ID. */
  acreditar: (customer: string, live: boolean, orgId: string) => Promise<string>;
  marcarBono: (orgId: string, fields: Record<string, unknown>) => Promise<unknown>;
  now?: () => number;
}

export const esLive = (org: any) => Boolean(org?.stripe_live_subscription_id);

export async function misReferidos(email: string, d: BonoDeps): Promise<{ referidos: ReferidoVista[]; bonos: number }> {
  const correo = String(email || '').toLowerCase().trim();
  if (!correo) return { referidos: [], bonos: 0 };
  const orgs = (await d.referidas(correo)).filter((o) => String(o?.referido_por || '').toLowerCase() === correo);
  const referidos: ReferidoVista[] = [];
  for (const org of orgs) {
    let estado: EstadoReferido = 'pendiente';
    try { estado = await d.estado(org); } catch { /* Stripe no respondió: se muestra pendiente */ }
    let bono: EstadoBono = org.referido_bono_en ? 'aplicado' : estado === 'pago' ? 'pendiente' : 'esperando_pago';
    if (estado === 'pago' && !org.referido_bono_en) {
      try {
        const live = esLive(org);
        const customer = await d.cliente(correo, live);
        if (!customer) bono = 'sin_plan';
        else {
          const id = await d.acreditar(customer, live, org.id);
          await d.marcarBono(org.id, { referido_bono_en: new Date((d.now ?? Date.now)()).toISOString(), referido_bono_id: id });
          bono = 'aplicado';
        }
      } catch { bono = 'pendiente'; /* se reintenta la próxima vez */ }
    }
    referidos.push({ empresa: String(org.name || 'Empresa').slice(0, 80), desde: org.referido_en || null, estado, bono });
  }
  referidos.sort((a, b) => String(b.desde || '').localeCompare(String(a.desde || '')));
  return { referidos, bonos: referidos.filter((r) => r.bono === 'aplicado').length };
}

/** Estado a partir de lo que devuelve Stripe (suscripción + facturas pagadas). */
export function estadoDesdeStripe(sub: any, facturasPagadas: any[]): EstadoReferido {
  if ((facturasPagadas || []).some((f) => Number(f?.amount_paid) > 0)) return 'pago';
  if (sub?.status === 'trialing') return 'prueba';
  if (['canceled', 'unpaid', 'incomplete_expired'].includes(sub?.status)) return 'cancelado';
  return 'pendiente';
}
