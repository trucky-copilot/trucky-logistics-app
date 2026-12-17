// Plan B contra cuentas duplicadas (17-dic-2026).
import { assertEquals } from 'jsr:@std/assert@1';
import { releaseDuplicates, livePaid } from '../../base44/shared/duplicateAccounts.ts';
import { alertAdmins, paidCompanyForEmail } from '../../base44/shared/paidLinkAlert.ts';

const PAGADA = { id: 'org_pagada', active: true, created_by_user: 'a@x.com', stripe_live_subscription_id: 'sub_1', stripe_live_subscription_status: 'active' };
const DEMO = { id: 'org_demo', active: true, created_by_user: 'a@x.com', subscription_status: 'demo' };
function setup(o: any = {}) {
  const orgs: any[] = (o.orgs ?? [PAGADA, DEMO]).map((x: any) => ({ ...x }));
  const members: any[] = o.members ?? [
    { id: 'm1', organization_id: 'org_pagada', user_email: 'a@x.com', role: 'owner', active: true },
    { id: 'm2', organization_id: 'org_demo', user_email: 'a@x.com', role: 'owner', active: true },
  ];
  const kv: string[] = [];
  const d = {
    redis: async (c: any[]) => { if (c[0] === 'RPUSH') kv.push(c[2]); return 1; },
    members: async (q: any) => members.filter((m) => m.active === q.active && (q.user_email ? m.user_email === q.user_email : true) && (q.organization_id ? m.organization_id === q.organization_id : true)),
    orgs: async (q: any) => orgs.filter((x) => (q.id ? x.id === q.id : true) && (q.created_by_user ? x.created_by_user === q.created_by_user : true)),
    update: async (q: any, f: any) => { for (const m of members) if (m.id === q.id) Object.assign(m, f); },
    disableOrg: async (id: string) => { Object.assign(orgs.find((x) => x.id === id), { active: false }); },
    now: () => 0,
  };
  return { d, orgs, members, kv };
}

Deno.test('una sola empresa: no hace nada', async () => {
  const s = setup({ orgs: [PAGADA], members: [{ id: 'm1', organization_id: 'org_pagada', user_email: 'a@x.com', role: 'owner', active: true }] });
  assertEquals((await releaseDuplicates('a@x.com', s.d)).code, 'NO_DUPLICATES');
});

Deno.test('pagada + demo propia sin pago ni equipo → se desactiva la demo (sin borrar) y queda auditado', async () => {
  const s = setup();
  const r = await releaseDuplicates('A@x.com', s.d);
  assertEquals(r, { code: 'DUPLICATES_RELEASED', paidOrgId: 'org_pagada', disabled: ['org_demo'] });
  assertEquals(s.orgs.find((x) => x.id === 'org_demo').active, false);
  assertEquals(s.members.find((m) => m.id === 'm2').active, false);
  assertEquals(s.members.find((m) => m.id === 'm1').active, true);
  assertEquals(s.kv.length, 1);
});

Deno.test('demo sin membresía pero creada por el mismo correo (caso Claudia) → también se desactiva', async () => {
  const s = setup({ members: [{ id: 'm1', organization_id: 'org_pagada', user_email: 'a@x.com', role: 'owner', active: true }] });
  assertEquals((await releaseDuplicates('a@x.com', s.d)).code, 'DUPLICATES_RELEASED');
  assertEquals(s.orgs.find((x) => x.id === 'org_demo').active, false);
});

Deno.test('no decide solo: dos pagadas, ninguna pagada, la otra tiene equipo, la creó otro correo o tiene pago', async () => {
  const casos = [
    setup({ orgs: [PAGADA, { ...DEMO, stripe_live_subscription_id: 'sub_2', stripe_live_subscription_status: 'active' }] }),
    setup({ orgs: [{ ...PAGADA, stripe_live_subscription_id: '', stripe_live_subscription_status: '' }, DEMO] }),
    setup({ members: [
      { id: 'm1', organization_id: 'org_pagada', user_email: 'a@x.com', role: 'owner', active: true },
      { id: 'm2', organization_id: 'org_demo', user_email: 'a@x.com', role: 'owner', active: true },
      { id: 'm3', organization_id: 'org_demo', user_email: 'b@x.com', role: 'member', active: true },
    ] }),
    setup({ orgs: [PAGADA, { ...DEMO, created_by_user: 'otro@x.com' }] }),
    setup({ orgs: [PAGADA, { ...DEMO, subscription_status: 'active' }] }),
  ];
  for (const s of casos) {
    assertEquals((await releaseDuplicates('a@x.com', s.d)).code, 'DUPLICATE_REQUIRES_REVIEW');
    assertEquals(s.orgs.every((x) => x.active !== false), true);
  }
});

Deno.test('ser parte del equipo de otra empresa pagada no cuenta como duplicado', async () => {
  const otra = { ...PAGADA, id: 'org_jefe', created_by_user: 'jefe@x.com' };
  const s = setup({ orgs: [otra, DEMO], members: [
    { id: 'm1', organization_id: 'org_jefe', user_email: 'a@x.com', role: 'member', active: true },
    { id: 'm2', organization_id: 'org_demo', user_email: 'a@x.com', role: 'owner', active: true },
  ] });
  assertEquals((await releaseDuplicates('a@x.com', s.d)).code, 'NO_DUPLICATES');
  assertEquals(await paidCompanyForEmail('a@x.com', s.d), false);
});

Deno.test('pago real vigente: active/trialing/past_due con suscripción en vivo', () => {
  assertEquals(livePaid(PAGADA), true);
  assertEquals(livePaid({ ...PAGADA, stripe_live_subscription_status: 'canceled' }), false);
  assertEquals(livePaid(DEMO), false);
});

Deno.test('aviso a administradores: una vez al día por cuenta', async () => {
  const sets = new Set<string>();
  const redis = async (c: any[]) => { if (c[0] === 'SET') { if (sets.has(c[1])) return null; sets.add(c[1]); return 'OK'; } return null; };
  const creadas: any[] = [];
  const db = {
    OrganizationMember: { filter: async (q: any) => q.user_email === 'luis.bermudez@ogm.com.co' ? [{ organization_id: 'org_admin' }] : [] },
    Notification: { create: async (n: any) => { creadas.push(n); } },
  };
  assertEquals(await alertAdmins(redis, db, 'A@x.com', 'NO_UNIQUE_PUBLIC_ACCOUNT'), 1);
  assertEquals(await alertAdmins(redis, db, 'a@x.com', 'NO_UNIQUE_PUBLIC_ACCOUNT'), 0);
  assertEquals(creadas[0].organization_id, 'org_admin');
  assertEquals(creadas[0].prioridad, 'alta');
});
