// 1-dic: una suscripción ACADEMY cancelada (solo factura de $0) dejaba la app en
// "Verificando tu plan…" sin fin. Ahora la política responde LIVE_PAYMENT_REQUIRED.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateLivePlan } from '../../base44/shared/livePlanPolicy.ts';

const org = { id: 'org_1', active: true, stripe_live_subscription_id: 'sub_1', stripe_live_customer_id: 'cus_1' };
const prices = { owner_op: 'price_a', fleet: 'price_b' };

test('suscripción cancelada o impaga: pago requerido, sin error', () => {
  for (const status of ['canceled', 'past_due', 'unpaid', 'incomplete_expired']) {
    const sub = { id: 'sub_1', livemode: true, status, customer: 'cus_1', metadata: { org_id: 'org_1', academy_offer: 'ACADEMY' }, verifiedPaidCredit: null };
    assert.equal(validateLivePlan(org, sub, prices).code, 'LIVE_PAYMENT_REQUIRED', status);
  }
});

test('la lectura de Stripe no calcula crédito de una suscripción no activa', () => {
  const src = readFileSync('base44/shared/livePlanRuntime.ts', 'utf8');
  const corte = src.indexOf("if(sub.status!=='active')return {...sub,verifiedPaidCredit:null");
  assert.ok(corte > 0 && corte < src.indexOf('academyPlanCredit(sub'), 'el corte va antes de revisar ACADEMY');
});
