// Plan B contra cuentas duplicadas (17-dic-2026).
// Si un correo quedó con más de una empresa (por ejemplo, la demo de la app y otra
// creada al pagar), la app no sabe cuál usar y bloquea. Aquí:
//  1) Si exactamente UNA de sus empresas tiene un pago real activo en Stripe, esa es
//     la suya. Las demás se desactivan (active=false, NUNCA se borran) solo si son
//     propias y abandonables: creadas por ese mismo correo, sin pago (real ni de
//     prueba) y sin otras personas. Queda constancia en Redis para auditoría.
//  2) Si no se puede decidir sola, se devuelve DUPLICATE_REQUIRES_REVIEW: la app le
//     muestra "Estamos activando tu cuenta" y se avisa a los administradores.
type Redis = (c: unknown[]) => Promise<any>;
export interface DuplicateDeps {
  redis: Redis;
  members: (q: any) => Promise<any[]>;
  orgs: (q: any) => Promise<any[]>;
  update: (q: any, f: any) => Promise<any>;
  disableOrg?: (id: string) => Promise<any>;
  now?: () => number;
}
const PAID = new Set(['active', 'trialing', 'past_due']);
const norm = (v: unknown) => String(v || '').toLowerCase().trim();

/** Empresa con pago real (Stripe en vivo) vigente. */
export const livePaid = (o: any) =>
  !!o && o.active !== false && /^sub_[A-Za-z0-9]+$/.test(String(o.stripe_live_subscription_id || '')) && PAID.has(o.stripe_live_subscription_status);

/** Empresas activas de las que este correo es DUEÑO (membresía owner activa) o que creó.
 *  Las empresas donde solo es parte del equipo (dispatcher invitado) no cuentan. */
export async function companiesForEmail(email: string, d: Pick<DuplicateDeps, 'members' | 'orgs'>) {
  const correo = norm(email);
  const members = ((await d.members({ user_email: correo, active: true })) || []).filter((m: any) => m.role === 'owner');
  const owned = ((await d.orgs({ created_by_user: correo })) || []).filter((o: any) => o.active !== false);
  const ids = new Set<string>([...members.map((m: any) => String(m.organization_id)), ...owned.map((o: any) => String(o.id))]);
  const orgs: any[] = [];
  for (const id of ids) {
    const o = owned.find((x: any) => String(x.id) === id) ?? (await d.orgs({ id }))?.[0];
    if (o && o.active !== false) orgs.push(o);
  }
  return { members, orgs };
}

export async function releaseDuplicates(email: string, d: DuplicateDeps): Promise<{ code: string; paidOrgId?: string; disabled?: string[] }> {
  const correo = norm(email);
  if (!correo.includes('@')) return { code: 'INVALID_EMAIL' };
  const { orgs } = await companiesForEmail(correo, d);
  if (orgs.length <= 1) return { code: 'NO_DUPLICATES' };
  const pagadas = orgs.filter(livePaid);
  if (pagadas.length !== 1 || !d.disableOrg) return { code: 'DUPLICATE_REQUIRES_REVIEW' };
  const pagada = pagadas[0];
  const sobrantes: { org: any; mios: any[] }[] = [];
  for (const o of orgs) {
    if (o.id === pagada.id) continue;
    if (norm(o.created_by_user) !== correo) return { code: 'DUPLICATE_REQUIRES_REVIEW' };
    if (PAID.has(o.subscription_status) || o.stripe_live_subscription_id || o.stripe_live_customer_id || o.stripe_live_subscription_status) return { code: 'DUPLICATE_REQUIRES_REVIEW' };
    const equipo = (await d.members({ organization_id: o.id, active: true })) || [];
    if (equipo.some((x: any) => norm(x.user_email) !== correo)) return { code: 'DUPLICATE_REQUIRES_REVIEW' };
    sobrantes.push({ org: o, mios: equipo });
  }
  const disabled: string[] = [];
  for (const { org, mios } of sobrantes) {
    for (const m of mios) await d.update({ id: m.id, organization_id: org.id }, { active: false });
    await d.disableOrg(String(org.id));
    disabled.push(String(org.id));
  }
  try {
    await d.redis(['RPUSH', 'trucky:billing:duplicates:v1:audit',
      JSON.stringify({ at: (d.now ?? Date.now)(), paidOrgId: pagada.id, disabledOrgIds: disabled })]);
  } catch { /* la auditoría no bloquea */ }
  return { code: 'DUPLICATES_RELEASED', paidOrgId: String(pagada.id), disabled };
}
