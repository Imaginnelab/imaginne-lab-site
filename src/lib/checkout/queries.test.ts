import { beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({
  user: { id: 'owner' } as { id: string } | null,
  retrieve: vi.fn(), items: vi.fn(),
}));
vi.mock('@/lib/dal', () => ({ getCurrentUser: async () => state.user }));
vi.mock('./stripe', () => ({ CHECKOUT_SOURCE: 'imaginne-lab-test', checkoutSettings: () => ({}), stripeClient: () => ({ checkout: { sessions: { retrieve: state.retrieve, listLineItems: state.items } } }) }));
import { getCheckoutReceipt } from './queries';
const session = { id: 'cs_test_receipt', livemode: false, mode: 'payment', client_reference_id: 'owner', metadata: { source: 'imaginne-lab-test' },
  status: 'complete', payment_status: 'paid', currency: 'cad', amount_total: 6204, total_details: { amount_tax: 714, amount_shipping: 500 } };

beforeEach(() => { state.user = { id: 'owner' }; vi.clearAllMocks(); state.retrieve.mockResolvedValue(session); state.items.mockResolvedValue({ has_more: false, data: [{ quantity: 2, price: { product: { metadata: { product_id: '10000000-0000-4000-8000-000000000001', color_id: '30000000-0000-4000-8000-000000000001' } } } }] }); });

test('receipt requires the same verified user and a test Session created by this integration', async () => {
  expect(await getCheckoutReceipt('cs_test_receipt')).toEqual({ status: 'paid', amountCents: 6204, taxCents: 714, shippingCents: 500, cartPurchase: { id: session.id, lines: [{ id: '10000000-0000-4000-8000-000000000001', quantity: 2, colorId: '30000000-0000-4000-8000-000000000001' }] } });
  for (const changed of [{ client_reference_id: 'other' }, { livemode: true }, { metadata: {} }, { currency: 'usd' }]) {
    state.retrieve.mockResolvedValueOnce({ ...session, ...changed }); expect(await getCheckoutReceipt('cs_test_receipt')).toBeNull();
  }
  state.user = null; expect(await getCheckoutReceipt('cs_test_receipt')).toBeNull();
});

test('invalid session IDs cause no Stripe request and a completed but unpaid session stays pending', async () => {
  for (const id of ['cs_live_forged', null, ['cs_test_receipt'], 'x'.repeat(1000)]) expect(await getCheckoutReceipt(id)).toBeNull();
  expect(state.retrieve).not.toHaveBeenCalled();
  state.retrieve.mockResolvedValueOnce({ ...session, payment_status: 'unpaid' });
  expect(await getCheckoutReceipt('cs_test_receipt')).toMatchObject({ status: 'pending' });
});


test('unpaid, expired and foreign sessions cannot supply cart-removal instructions', async () => {
  for (const changed of [{ payment_status: 'unpaid' }, { status: 'expired' }, { status: 'open' }]) {
    state.retrieve.mockResolvedValueOnce({ ...session, ...changed });
    expect(await getCheckoutReceipt(session.id)).toMatchObject({ cartPurchase: null });
  }
  state.retrieve.mockResolvedValueOnce({ ...session, client_reference_id: 'someone-else' });
  expect(await getCheckoutReceipt(session.id)).toBeNull();
  expect(state.items).not.toHaveBeenCalled();
});

test('missing or invalid item snapshots keep the cart without hiding payment confirmation', async () => {
  for (const items of [
    { data: [], has_more: false },
    { data: [{ quantity: 1, price: { product: { metadata: { product_id: 'forged', color_id: '' } } } }], has_more: false },
    { data: [{ quantity: 1, price: { product: { metadata: { product_id: '10000000-0000-4000-8000-000000000001' } } } }], has_more: false },
    { data: [], has_more: true },
  ]) {
    state.items.mockResolvedValueOnce(items);
    expect(await getCheckoutReceipt(session.id)).toMatchObject({ status: 'paid', cartPurchase: null });
  }
  state.items.mockRejectedValueOnce(new Error('Provider temporarily unavailable'));
  expect(await getCheckoutReceipt(session.id)).toMatchObject({ status: 'paid', cartPurchase: null });
});
