import { assertEquals } from 'jsr:@std/assert@1';
import { creationHash, repairLandingProvenance } from '../../base44/shared/landingRepair.ts';
import { publicLandingAccount } from '../../base44/shared/publicLandingAccount.ts';

const ORG = '6aac0718ff3a5154cb001234';
function setup(o: any = {}) {
  const kv = new Map<string, string>();
  const redis = async (c: any[]) => {
    const [cmd, ...a] = c;
    if (cmd === 'GET') return kv.get(a[0]) ?? null;
    if (cmd === 'SET') { kv.set(a[0], a[1]); return 'OK'; }
    if (cmd === 'EVAL') { const [, , k1, k2, v1, v2] = a; if (!kv.has(k1) && !kv.has(k2)) { kv.set(k1, v1); kv.set(k2, v2); return 1; } return 0; }
    return null;
  };
  const org = { id: ORG, name: 'Mi Empresa', active: true, ...o.org };
  const member = { id: 'mem_1', organization_id: ORG, google_sub: 'sub1', role: 'owner', active: true, ...o.member };
  const db = {
    OrganizationMember: { filter: async (q: any) => q.organization_id ? (o.members ?? [member]) : [member] },
    Organization: { filter: async () => [org] },
  };
  return { kv, redis, db, org, member };
}

Deno.test('recupera la empresa de la landing sin procedencia y la elegibilidad la acepta', async () => {
  const s = setup();
  s.kv.set(`trucky:billing:create:v1:attempt:${await creationHash('sub1', 'Mi Empresa')}`, 'owner-uuid-pendiente');
  const r = await repairLandingProvenance(s.redis, s.db, 'sub1', ORG);
  assertEquals(r.repaired, true);
  assertEquals(await publicLandingAccount(s.redis, s.org, s.member, async () => [s.member]), true);
});

Deno.test('también con la llave de creación del modo demo de la landing', async () => {
  const s = setup();
  s.kv.set(`trucky:demo:test:create:${await creationHash('sub1', 'Mi Empresa')}`, ORG);
  assertEquals((await repairLandingProvenance(s.redis, s.db, 'sub1')).repaired, true);
});

// 17-dic-2026: cualquier dueño verificado puede pagar (decisión de producto).
Deno.test('dueño verificado sin evidencia de la landing (empresa de la app) → se recupera como verified_owner y puede pagar', async () => {
  const s = setup();
  assertEquals((await repairLandingProvenance(s.redis, s.db, 'sub1', ORG)).repaired, true);
  assertEquals(JSON.parse(s.kv.get(`trucky:billing:enrollment:v1:org:${ORG}`)!).origin, 'verified_owner');
  assertEquals(await publicLandingAccount(s.redis, s.org, s.member, async () => [s.member]), true);
});

Deno.test('con equipo pero un solo dueño → se recupera', async () => {
  const s = setup({ members: [{ id: 'mem_1', role: 'owner' }, { id: 'mem_2', role: 'member' }] });
  assertEquals((await repairLandingProvenance(s.redis, s.db, 'sub1', ORG)).repaired, true);
});

Deno.test('otro dueño activo, empresa creada por otra cuenta o ya pagada → no se toca', async () => {
  const dos = setup({ members: [{ id: 'mem_1', role: 'owner' }, { id: 'mem_2', role: 'owner' }] });
  assertEquals(await repairLandingProvenance(dos.redis, dos.db, 'sub1', ORG), { repaired: false, reason: 'OTHER_OWNERS' });
  const otro = setup({ org: { created_by_user: 'otra@x.com' }, member: { user_email: 'yo@x.com' } });
  assertEquals(await repairLandingProvenance(otro.redis, otro.db, 'sub1', ORG), { repaired: false, reason: 'CREATOR_MISMATCH' });
  const pagada = setup({ org: { stripe_live_customer_id: 'cus_1' } });
  assertEquals(await repairLandingProvenance(pagada.redis, pagada.db, 'sub1', ORG), { repaired: false, reason: 'ALREADY_LIVE' });
});

Deno.test('cuenta de la app ya vinculada: registra el vínculo y no pisa uno distinto', async () => {
  const s = setup({ member: { base44_user_id: 'usr_1' } });
  assertEquals((await repairLandingProvenance(s.redis, s.db, 'sub1', ORG)).repaired, true);
  assertEquals(s.kv.get('trucky:billing:identity:v1:sub1'), 'usr_1');
  assertEquals(s.kv.get('trucky:billing:native:v1:usr_1'), 'sub1');
  const c = setup({ member: { base44_user_id: 'usr_1' } });
  c.kv.set('trucky:billing:identity:v1:sub1', 'usr_otro');
  assertEquals(await repairLandingProvenance(c.redis, c.db, 'sub1', ORG), { repaired: false, reason: 'IDENTITY_CONFLICT' });
  assertEquals(c.kv.has(`trucky:billing:member:v1:${ORG}:sub1`), false);
});
