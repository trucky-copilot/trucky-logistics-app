// PM-03: bono de 1 mes para quien invita y lista "Mis referidos".
import test from 'node:test';
import assert from 'node:assert/strict';
import { misReferidos, estadoDesdeStripe, BONO_REFERIDO_CENTAVOS } from '../base44/shared/referralBonus.ts';
import { etiquetaBono, etiquetaEstado, resumenReferidos } from '../src/lib/invite.js';

const org = (m = {}) => ({ id: 'org_b', name: 'Beta Freight', referido_por: 'a@x.com', referido_en: '2026-12-01T00:00:00.000Z', stripe_live_subscription_id: 'sub_1', ...m });
function deps({ orgs = [org()], estado = 'pago', cliente = 'cus_A', falla = false } = {}) {
  const creditos = [], marcas = [];
  return { creditos, marcas, d: {
    referidas: async () => orgs,
    estado: async () => estado,
    cliente: async () => cliente,
    acreditar: async (c, live, id) => { if (falla) throw Error('STRIPE_500'); creditos.push([c, live, id]); return 'cbtxn_1'; },
    marcarBono: async (id, f) => { marcas.push([id, f]); },
    now: () => 0,
  } };
}

test('el bono es de 1 mes del plan de $29', () => assert.equal(BONO_REFERIDO_CENTAVOS, 2900));

test('referido que pagó: se acredita una vez a quien invitó y queda marcado', async () => {
  const { d, creditos, marcas } = deps();
  const r = await misReferidos('A@x.com', d);
  assert.deepEqual(creditos, [['cus_A', true, 'org_b']]);
  assert.deepEqual(marcas, [['org_b', { referido_bono_en: '1970-01-01T00:00:00.000Z', referido_bono_id: 'cbtxn_1' }]]);
  assert.deepEqual(r, { referidos: [{ empresa: 'Beta Freight', desde: '2026-12-01T00:00:00.000Z', estado: 'pago', bono: 'aplicado' }], bonos: 1 });
});

test('bono ya aplicado: no se vuelve a acreditar', async () => {
  const { d, creditos } = deps({ orgs: [org({ referido_bono_en: '2026-12-02T00:00:00.000Z' })] });
  const r = await misReferidos('a@x.com', d);
  assert.equal(creditos.length, 0);
  assert.equal(r.referidos[0].bono, 'aplicado');
});

test('en su mes gratis (ACADEMY) o cancelado sin pagar: no hay bono todavía', async () => {
  for (const estado of ['prueba', 'cancelado', 'pendiente']) {
    const { d, creditos } = deps({ estado });
    const r = await misReferidos('a@x.com', d);
    assert.equal(creditos.length, 0);
    assert.equal(r.referidos[0].bono, 'esperando_pago');
    assert.equal(r.bonos, 0);
  }
});

test('quien invita no tiene plan con Stripe: el bono espera', async () => {
  const { d, creditos } = deps({ cliente: null });
  assert.equal((await misReferidos('a@x.com', d)).referidos[0].bono, 'sin_plan');
  assert.equal(creditos.length, 0);
});

test('si Stripe falla, queda pendiente y no se marca', async () => {
  const { d, marcas } = deps({ falla: true });
  assert.equal((await misReferidos('a@x.com', d)).referidos[0].bono, 'pendiente');
  assert.equal(marcas.length, 0);
});

test('solo cuenta las empresas referidas por este correo', async () => {
  const { d } = deps({ orgs: [org(), org({ id: 'org_c', referido_por: 'otro@x.com' })] });
  assert.equal((await misReferidos('a@x.com', d)).referidos.length, 1);
  assert.deepEqual(await misReferidos('', d), { referidos: [], bonos: 0 });
});

test('estado desde Stripe: pagó solo con factura pagada mayor a $0', () => {
  assert.equal(estadoDesdeStripe({ status: 'trialing' }, [{ amount_paid: 0 }]), 'prueba');
  assert.equal(estadoDesdeStripe({ status: 'active' }, [{ amount_paid: 2900 }]), 'pago');
  assert.equal(estadoDesdeStripe({ status: 'canceled' }, [{ amount_paid: 2900 }]), 'pago');
  assert.equal(estadoDesdeStripe({ status: 'canceled' }, []), 'cancelado');
  assert.equal(estadoDesdeStripe({ status: 'active' }, []), 'pendiente');
});

test('textos de la lista en español e inglés', () => {
  assert.equal(etiquetaEstado('prueba', 'es'), 'En su mes gratis');
  assert.equal(etiquetaBono('aplicado', 'en'), 'You earned 1 month (−$29)');
  assert.equal(resumenReferidos({ referidos: [{}], bonos: 1 }, 'es'), '1 referido · 1 mes ganado');
  assert.equal(resumenReferidos({ referidos: [{}, {}], bonos: 0 }, 'en'), '2 referrals · 0 months earned');
});
