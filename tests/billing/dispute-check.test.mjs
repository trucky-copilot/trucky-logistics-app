// F5: un contracargo abierto o perdido suspende el acceso; ganado lo devuelve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hasOpenDispute } from '../../base44/shared/disputeCheck.ts';
import { validateLivePlan } from '../../base44/shared/livePlanPolicy.ts';

const stripe = (charges, disputes = {}) => { const calls = []; return { calls, get: async (u) => {
  calls.push(u.pathname + u.search);
  if (u.pathname === '/v1/charges') return { data: charges };
  return { data: disputes[u.searchParams.get('charge')] || [] };
} }; };

test('sin cobros disputados: una sola consulta y no bloquea', async () => {
  const s = stripe([{ id: 'ch_1', disputed: false }]);
  assert.equal(await hasOpenDispute(s.get, 'cus_1'), false);
  assert.equal(s.calls.length, 1);
});

test('disputa abierta o perdida bloquea; ganada o cerrada no', async () => {
  for (const status of ['needs_response', 'under_review', 'warning_needs_response', 'lost'])
    assert.equal(await hasOpenDispute(stripe([{ id: 'ch_1', disputed: true }], { ch_1: [{ status }] }).get, 'cus_1'), true, status);
  for (const status of ['won', 'warning_closed'])
    assert.equal(await hasOpenDispute(stripe([{ id: 'ch_1', disputed: true }], { ch_1: [{ status }] }).get, 'cus_1'), false, status);
});

test('cliente inválido no consulta a Stripe', async () => {
  const s = stripe([]);
  assert.equal(await hasOpenDispute(s.get, 'x'), false);
  assert.equal(s.calls.length, 0);
});

test('la política responde LIVE_PAYMENT_DISPUTED con una suscripción activa disputada', () => {
  const org = { id: 'org_1', active: true, stripe_live_subscription_id: 'sub_1', stripe_live_customer_id: 'cus_1' };
  const sub = { id: 'sub_1', livemode: true, status: 'active', customer: 'cus_1', metadata: { org_id: 'org_1' }, paymentDisputed: true };
  assert.equal(validateLivePlan(org, sub, { owner_op: 'price_a', fleet: 'price_b' }).code, 'LIVE_PAYMENT_DISPUTED');
});
