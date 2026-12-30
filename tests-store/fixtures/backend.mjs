import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const product = {
  id: '10000000-0000-4000-8000-000000000001',
  name_en: 'Sculptural vase', name_pt: 'Vaso escultural', name_fr: 'Vase sculptural', name_es: 'Florero escultórico',
  description_en: 'A sculptural piece for your space.\nPrinted layer by layer, with a distinctive finish.',
  description_pt: 'Uma peça escultural para o seu espaço.\nImpressa camada por camada, com acabamento único.',
  description_fr: 'Une pièce sculpturale pour votre espace.\nImprimée couche par couche, avec une finition unique.',
  description_es: 'Una pieza escultórica para tu espacio.\nImpresa capa por capa, con un acabado único.',
  price_cad_cents: 4990, image_path: 'vase.jpg', extra_image_paths: ['vase-detail.jpg'],
  model_path: 'vase.glb', model_bytes: 1024, view_count: 0, is_active: true, sort_order: 0,
  category_pt: 'Decoração', category_en: 'Home decor', category_fr: 'Décoration', category_es: 'Decoración',
  material_pt: 'PLA', material_en: 'PLA', material_fr: 'PLA', material_es: 'PLA',
  finish_pt: 'Texturizado', finish_en: 'Textured', finish_fr: 'Texturé', finish_es: 'Texturizado',
  care_pt: 'Limpar com pano úmido.', care_en: 'Clean with a damp cloth.', care_fr: 'Nettoyer avec un chiffon humide.', care_es: 'Limpiar con un paño húmedo.',
  colors: [{ id: '30000000-0000-4000-8000-000000000001', name: 'Rosa', hex: '#FFC0CB', locale: 'pt', sort_order: 0 }, { id: '30000000-0000-4000-8000-000000000002', name: 'branco', hex: '#FFFFFF', locale: 'pt', sort_order: 1 },
    { id: '30000000-0000-4000-8000-000000000003', name: 'Pink', hex: '#FFC0CB', locale: 'en', sort_order: 0 }, { id: '30000000-0000-4000-8000-000000000004', name: 'White', hex: '#FFFFFF', locale: 'en', sort_order: 1 },
    { id: '30000000-0000-4000-8000-000000000005', name: 'Rose', hex: '#FFC0CB', locale: 'fr', sort_order: 0 }, { id: '30000000-0000-4000-8000-000000000006', name: 'Blanc', hex: '#FFFFFF', locale: 'fr', sort_order: 1 },
    // A retired Spanish row still in the database must not show anywhere.
    { id: '30000000-0000-4000-8000-000000000007', name: 'Blanco', hex: '#FFFFFF', locale: 'es', sort_order: 0 }],
  width_cm: 12.5, height_cm: 20, depth_cm: 12.5, weight_g: 180, stock_quantity: 8,
};
const quote = { ...product, id: '10000000-0000-4000-8000-000000000002', price_cad_cents: null, model_path: null, model_bytes: null,
  name_en: 'Custom vase', name_pt: 'Vaso personalizado', name_fr: 'Vase personnalisé', name_es: 'Florero personalizado', extra_image_paths: [], stock_quantity: 0 };
// A picture frame: the buyer sends their photo, may pick the studio's filaments, and has a colour
// of two tones. Each colour has its photos. Only read by its id, so no list or count changes.
const frame = { ...product, id: '10000000-0000-4000-8000-000000000006', model_path: null, model_bytes: null, stock_quantity: null,
  name_en: 'Photo frame', name_pt: 'Quadro com foto', name_fr: 'Cadre photo', name_es: 'Cuadro con foto',
  image_path: 'frame.jpg', extra_image_paths: ['frame-blue.jpg', 'frame-black.jpg'],
  customer_photo: true, custom_colors: true, photo_colors: { 'frame-blue.jpg': ['#0000FF+#FFFFFF'], 'frame-black.jpg': ['#000000'] },
  colors: [['Preto', 'Black', 'Noir', '#000000', []], ['Azul e branco', 'Blue and white', 'Bleu et blanc', '#0000FF', ['#FFFFFF']]].flatMap(([pt, en, fr, hex, extra], order) =>
    [['pt', pt], ['en', en], ['fr', fr]].map(([locale, name], index) => ({ id: '30000000-0000-4000-8000-0000000001' + order + index, name, hex, extra_hexes: extra, locale, sort_order: order }))) };
// A product whose model is Draco-compressed (as real exports often are): the viewer needs the
// Draco decoder, which the site serves itself (the CSP refuses Google's CDN).
const dracoBox = { ...product, id: '10000000-0000-4000-8000-000000000007', model_path: 'draco-cube.glb', model_bytes: 800,
  name_en: 'Compressed box', name_pt: 'Caixa comprimida', name_fr: 'Boîte compressée', name_es: 'Caja comprimida', extra_image_paths: [] };
// The studio's filaments (public.filaments): buyers see only the active ones; the admin sees all.
// The same green exists in two materials.
const filaments = [
  ['Vermelho', 'Red', 'Rouge', '#D62828', 0, true, 'PLA'], ['Verde', 'Green', 'Vert', '#2A9D3F', 1, true, 'PLA'],
  ['Amarelo', 'Yellow', '', '#F4C430', 2, true, 'MATTE'], ['Roxo', 'Purple', 'Violet', '#6A2C91', 3, false, 'PLA'],
  ['Verde', 'Green', 'Vert', '#2A9D3F', 0, true, 'PETG'],
].map(([name_pt, name_en, name_fr, hex, sort_order, is_active, material], index) => ({ id: '60000000-0000-4000-8000-00000000000' + (index + 1), name_pt, name_en, name_fr, hex, sort_order, is_active, material }));
// The buyers' photos (bucket order-photos): upload tickets handed out, and the files stored.
const photoTickets = new Map();
const orderPhotos = new Map();
const writes = [];
const rpcCalls = [];
const mfaFactors = [];
// The database answers this buyer that the last unit is already held by someone else.
const SOLD_OUT_BUYER = '20000000-0000-4000-8000-000000000009';
// Whether administrators must pass the second factor (site_settings.admin_mfa_required). Off by default.
let adminMfaRequired = false;
const claimsOf = (request) => { try { return JSON.parse(Buffer.from(request.headers.authorization.slice(7).split('.')[1], 'base64url').toString()); } catch { return {}; } };
// Contact messages sent through the RPC, as the database would keep them.
const contactMessages = [];
// Saved delivery addresses, per account.
const savedAddresses = new Map();
const archiveProducts = Array.from({ length: 21 }, (_, index) => ({ ...product, id: '10000000-0000-4000-8000-1' + String(index).padStart(11, '0'),
  name_pt: 'Peça arquivada ' + String(index + 1).padStart(2, '0'), name_en: 'Archived piece ' + String(index + 1).padStart(2, '0'), name_fr: 'Pièce archivée ' + String(index + 1).padStart(2, '0'),
  is_active: false, sort_order: 100 + index, view_count: 0, model_path: null, model_bytes: null }));
// Older rows, so every admin list has more than one page of twenty. Handled and dated in
// January, they sit after anything a test creates and never count as new or recent.
const archiveMessages = Array.from({ length: 24 }, (_, index) => ({ id: '40000000-0000-4000-8000-1' + String(index).padStart(11, '0'),
  name: 'Arquivo ' + String(index + 1).padStart(2, '0'), email: 'archive' + index + '@isolated.test', phone: '', message: 'Mensagem antiga número ' + (index + 1) + '.',
  locale: 'pt', sender_hash: 'archive', handled: true, created_at: new Date(Date.UTC(2026, 0, 28 - index)).toISOString() }));
const archiveAudit = Array.from({ length: 22 }, (_, index) => ({ id: -index, at: new Date(Date.UTC(2026, 0, 28 - index)).toISOString(), actor: '20000000-0000-4000-8000-000000000001',
  action: 'coupon_update', target: 'ARQUIVO' + index, details: {} }));
// supabase-js sends .range(from, to) as offset and limit; the answer says which rows and how many in all.
function pageOf(url, response, rows) {
  const offset = Number(url.searchParams.get('offset') ?? 0), limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : rows.length;
  const page = rows.slice(offset, offset + limit);
  response.setHeader('Content-Range', (page.length ? offset + '-' + (offset + page.length - 1) : '*') + '/' + rows.length);
  return page;
}
const checkoutSessions = new Map();
// What the site asked Resend to send, and the password resets it asked the auth server for.
const sentEmails = [];
let resendQuotaUsed = false;
const recoveries = [];
const signups = [];
const checkoutAttempts = new Map();
const checkoutItems = new Map();
const billingCustomers = new Map();
const billingAttempts = new Map();
const image = await readFile(new URL('../../public/assets/img/hero-vase.jpg', import.meta.url));
// A real 3D model, so the viewer can be exercised under the site's Content Security Policy.
const model = await readFile(new URL('../../public/assets/3d/lion-head/lion_head.glb', import.meta.url));
const dracoModel = await readFile(new URL('./draco-cube.glb', import.meta.url));
// A customer with a very long name and e-mail, for the layouts that must hold any length.
// The second id sees the site in maintenance (the sign-in window then shows the account card).
const LONG_IDENTITY = { id: '20000000-0000-4000-8000-0000000000ee', maintenanceId: '20000000-0000-4000-8000-0000000000ed', name: 'Maria Guilhermina de Albuquerque Farinela Montenegro dos Santos Oliveira',
  email: 'guilherme_farinela.compras-importadas+pedidos.especiais@hotmail-empresarial-internacional.example.com' };
const user = { id: '20000000-0000-4000-8000-000000000001', email: 'admin@isolated.test', aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const readBody = async (request) => { let body = ''; for await (const chunk of request) body += chunk; return JSON.parse(body); };
createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1:4312');
  response.setHeader('Access-Control-Allow-Origin', 'http://localhost:4311');
  response.setHeader('Access-Control-Allow-Headers', 'apikey, authorization, content-type, x-client-info, x-supabase-api-version');
  response.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PATCH, OPTIONS');
  if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
  let currentUserId = user.id;
  try { if (request.headers.authorization?.endsWith('.isolated')) currentUserId = JSON.parse(Buffer.from(request.headers.authorization.slice(7).split('.')[1], 'base64url').toString()).sub; } catch { /* Synthetic auth only. */ }
  // Synthetic carrier endpoints. No requests leave this loopback server.
  if (url.pathname === '/canada-post/cpc-api-native-oauth-provider/oauth2/token' && request.method === 'POST') {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const form = new URLSearchParams(raw);
    const valid = form.get('client_id') === 'isolated-carrier-client' && form.get('client_secret') === 'isolated-carrier-secret';
    response.writeHead(valid ? 200 : 401, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(valid ? { access_token: 'isolated-carrier-token', expires_in: 3600 } : { error: 'unauthorized_client' })); return;
  }
  if (url.pathname === '/canada-post/rating/v1/prices' && request.method === 'POST') {
    const body = await readBody(request);
    const postalCode = body.destination?.domestic?.postalCode;
    const valid = request.headers.authorization === 'Bearer isolated-carrier-token';
    response.writeHead(valid ? 200 : 401, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(!valid ? {} : postalCode === 'X0A0H0' ? [] : [
      { serviceCode: 'DOM.EP', serviceName: 'Expedited Parcel', priceDetails: { due: 5 }, serviceStandard: { expectedTransitTime: 3 } },
      { serviceCode: 'DOM.XP', serviceName: 'Xpresspost', priceDetails: { due: 12.95 }, serviceStandard: { expectedTransitTime: 1 } },
    ])); return;
  }
  // Synthetic Stripe endpoints. This server never forwards requests to Stripe or Supabase.
  if (request.method === 'POST' && url.pathname === '/v1/customers') {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const form = new URLSearchParams(raw);
    const attempt = request.headers['idempotency-key'];
    const previous = billingAttempts.get(attempt);
    const customer = previous ?? { id: 'cus_isolated' + (billingCustomers.size + 1), object: 'customer', livemode: false,
      email: form.get('email'), name: form.get('name'),
      address: Object.fromEntries(['line1', 'line2', 'city', 'state', 'postal_code', 'country'].map((field) => [field, form.get(`address[${field}]`)])) };
    billingCustomers.set(customer.id, customer); billingAttempts.set(attempt, customer);
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(customer)); return;
  }
  if (request.method === 'POST' && url.pathname === '/v1/checkout/sessions') {
    let raw = ''; for await (const chunk of request) raw += chunk;
    const form = new URLSearchParams(raw);
    const idempotency = request.headers['idempotency-key'];
    const previous = checkoutAttempts.get(idempotency);
    if (previous) { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(previous)); return; }
    const id = 'cs_test_isolated' + (checkoutSessions.size + 1);
    let subtotal = 0;
    const items = [];
    for (let i = 0; form.has(`line_items[${i}][quantity]`); i++) {
      const quantity = Number(form.get(`line_items[${i}][quantity]`)), unitAmount = Number(form.get(`line_items[${i}][price_data][unit_amount]`));
      subtotal += quantity * unitAmount;
      items.push({ id: 'li_' + id + i, object: 'item', quantity, currency: 'cad', description: form.get(`line_items[${i}][price_data][product_data][name]`),
        amount_total: quantity * unitAmount, price: { unit_amount: unitAmount, product: { id: 'prod_' + id + i, object: 'product',
          images: [], metadata: { product_id: form.get(`line_items[${i}][price_data][product_data][metadata][product_id]`),
            color_id: form.get(`line_items[${i}][price_data][product_data][metadata][color_id]`),
            custom_colors: form.get(`line_items[${i}][price_data][product_data][metadata][custom_colors]`),
            custom_filaments: form.get(`line_items[${i}][price_data][product_data][metadata][custom_filaments]`),
            custom_note: form.get(`line_items[${i}][price_data][product_data][metadata][custom_note]`),
            customer_photos: form.get(`line_items[${i}][price_data][product_data][metadata][customer_photos]`),
            product_image: form.get(`line_items[${i}][price_data][product_data][metadata][product_image]`) } } } });
    }
    checkoutItems.set(id, items);
    const shipping = Number(form.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'));
    const tax = form.get('automatic_tax[enabled]') === 'true' ? Math.round((subtotal + shipping) * .13) : 0;
    const customer = billingCustomers.get(form.get('customer'));
    const session = { id, object: 'checkout.session', livemode: false, mode: 'payment', status: 'open', payment_status: 'unpaid', currency: 'cad',
      // Backdated sessions are only available to this isolated test fixture.
      created: request.headers['x-fixture-created'] ? Number(request.headers['x-fixture-created']) : Math.floor(Date.now() / 1000),
      customer: customer?.id ?? null, customer_details: { email: customer?.email ?? form.get('customer_email'), name: customer?.name ?? null, address: customer?.address ?? null },
      locale: form.get('locale'), client_reference_id: form.get('client_reference_id'), metadata: Object.fromEntries([...form.entries()].filter(([key]) => /^metadata\[/.test(key)).map(([key, value]) => [key.slice(9, -1), value])),
      amount_subtotal: subtotal, amount_total: subtotal + shipping + tax, shipping_cost: { amount_subtotal: shipping, amount_total: shipping, amount_tax: 0 }, total_details: { amount_tax: tax, amount_shipping: shipping, amount_discount: 0 },
      collected_information: { shipping_details: { name: 'Cliente Teste', address: { line1: '123 Test Street', line2: '', city: 'Vancouver', state: 'BC', postal_code: 'V6B1A1', country: 'CA' } } },
      url: `http://localhost:4312/checkout/${id}`, success_url: form.get('success_url').replace('{CHECKOUT_SESSION_ID}', id), cancel_url: form.get('cancel_url') };
    checkoutSessions.set(id, session); checkoutAttempts.set(idempotency, session);
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(session)); return;
  }
  if (url.pathname === '/v1/checkout/sessions' && request.method === 'GET') {
    let sessions = [...checkoutSessions.values()].reverse().sort((a, b) => b.created - a.created);
    if (url.searchParams.has('status')) sessions = sessions.filter((session) => session.status === url.searchParams.get('status'));
    if (url.searchParams.has('customer_details[email]')) sessions = sessions.filter((session) => session.customer_details.email === url.searchParams.get('customer_details[email]'));
    if (url.searchParams.has('created[gte]')) sessions = sessions.filter((session) => session.created >= Number(url.searchParams.get('created[gte]')));
    if (url.searchParams.has('created[lt]')) sessions = sessions.filter((session) => session.created < Number(url.searchParams.get('created[lt]')));
    const cursor = url.searchParams.get('starting_after');
    if (cursor) sessions = sessions.slice(sessions.findIndex((session) => session.id === cursor) + 1);
    const limit = Number(url.searchParams.get('limit') ?? 10);
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ object: 'list', data: sessions.slice(0, limit), has_more: sessions.length > limit })); return;
  }
  if (url.pathname.startsWith('/checkout/')) {
    const [, , id, action] = url.pathname.split('/');
    const session = checkoutSessions.get(id);
    if (!session) { response.writeHead(404); response.end(); return; }
    if (['complete', 'pending', 'cancel'].includes(action)) {
      if (action !== 'cancel') { session.status = 'complete'; session.payment_status = action === 'complete' ? 'paid' : 'unpaid'; }
      response.writeHead(303, { Location: action === 'cancel' ? session.cancel_url : session.success_url }); response.end(); return;
    }
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    response.end(`<html><head><title>Isolated Stripe test</title></head><body><h1>Simulated Stripe Checkout</h1><p>CAD ${(session.amount_total / 100).toFixed(2)}</p>
      <form action="/checkout/${id}/complete"><button>Complete test payment</button></form>
      <form action="/checkout/${id}/pending"><button>Simulate delayed payment</button></form>
      <a href="/checkout/${id}/cancel">Cancel test payment</a></body></html>`); return;
  }
  if (url.pathname.startsWith('/v1/checkout/sessions/')) {
    const id = url.pathname.split('/')[4];
    const session = checkoutSessions.get(id);
    if (session && url.pathname.endsWith('/line_items')) {
      const items = checkoutItems.get(id) ?? [];
      const limit = Number(url.searchParams.get('limit') ?? 10);
      response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ object: 'list', data: items.slice(0, limit), has_more: items.length > limit })); return;
    }
    if (session && request.method === 'POST' && url.pathname.endsWith('/expire')) session.status = 'expired';
    else if (session && request.method === 'POST') {
      let raw = ''; for await (const chunk of request) raw += chunk;
      for (const [key, value] of new URLSearchParams(raw)) if (/^metadata\[/.test(key)) {
        if (value) session.metadata[key.slice(9, -1)] = value; else delete session.metadata[key.slice(9, -1)];
      }
    }
    response.writeHead(session ? 200 : 404, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(session ?? { error: { type: 'invalid_request_error', message: 'No such test session' } })); return;
  }
  if (url.pathname === '/v1/tax/settings') {
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ status: 'active' })); return;
  }
  if (url.pathname === '/v1/tax/registrations') {
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ object: 'list', data: [{ country: 'CA', status: 'active' }], has_more: false })); return;
  }
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/save_product_with_colors' && request.headers.authorization?.endsWith('.isolated')) {
    const body = await readBody(request);
    if (Object.keys(body.p_product).some((key) => key.startsWith('colors'))) {
      response.writeHead(400, { 'Content-Type': 'application/json' }); response.end('{"code":"42703"}'); return;
    }
    writes.push({ ...body.p_product, colors: body.p_colors, product_id: body.p_id });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(body.p_id ?? product.id)); return;
  }
  // Synthetic second factor (TOTP). The isolated code is 123456; the session it returns is at aal2.
  const factorPath = url.pathname.match(/^\/auth\/v1\/factors(?:\/([0-9a-f-]{36})(?:\/(challenge|verify))?)?$/);
  if (factorPath && ['POST', 'DELETE'].includes(request.method)) {
    const [, factorId, step] = factorPath;
    const body = request.method === 'POST' ? await readBody(request) : {};
    let answer = {}, status = 200;
    if (!factorId) {
      // A real enrollment takes a moment: long enough for a test to see the wait.
      await new Promise((resolve) => setTimeout(resolve, 700));
      const factor = { id: '60000000-0000-4000-8000-' + String(mfaFactors.length + 1).padStart(12, '0'), friendly_name: body.friendly_name,
        factor_type: 'totp', status: 'unverified', created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
      mfaFactors.push(factor);
      answer = { id: factor.id, type: 'totp', friendly_name: factor.friendly_name,
        totp: { qr_code: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>', secret: 'ISOLATEDSECRET23', uri: 'otpauth://totp/isolated' } };
    } else if (request.method === 'DELETE') {
      mfaFactors.splice(mfaFactors.findIndex((factor) => factor.id === factorId), 1); answer = { id: factorId };
    } else if (step === 'challenge') answer = { id: '70000000-0000-4000-8000-000000000001', type: 'totp', expires_at: Math.floor(Date.now() / 1000) + 300 };
    else if (body.code !== '123456') { status = 422; answer = { code: 'mfa_verification_failed', msg: 'Invalid TOTP code entered' }; }
    else {
      mfaFactors.find((factor) => factor.id === factorId).status = 'verified';
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const jwt = [Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url'),
        Buffer.from(JSON.stringify({ sub: currentUserId, aud: 'authenticated', role: 'authenticated', aal: 'aal2', exp, iat: exp - 3600 })).toString('base64url'), 'isolated'].join('.');
      answer = { access_token: jwt, refresh_token: 'isolated-refresh', expires_in: 3600, token_type: 'bearer', user: { ...user, factors: mfaFactors } };
    }
    response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(answer)); return;
  }
  // The switch of admin → Security, with the database's rules: administrators only, aal2 to turn it on
  // (and, while it is on, to do anything as an administrator).
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/set_admin_mfa_required') {
    const body = await readBody(request);
    const claims = claimsOf(request);
    const admin = request.headers.authorization?.endsWith('.isolated') && claims.sub === user.id && (claims.aal === 'aal2' || !adminMfaRequired);
    if (!admin || typeof body.p_on !== 'boolean' || (body.p_on && claims.aal !== 'aal2')) {
      response.writeHead(403, { 'Content-Type': 'application/json' }); response.end('{"code":"42501","message":"Not allowed"}'); return;
    }
    adminMfaRequired = body.p_on;
    rpcCalls.push({ name: 'set_admin_mfa_required', body });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(adminMfaRequired)); return;
  }
  // Store-integrity RPCs (stock holds, fulfillment, order lease, audit and security events).
  // The isolated backend records each call so specs can check what the server asked for.
  const integrity = url.pathname.match(/^\/rest\/v1\/rpc\/(reserve_stock|extend_reservation|release_reservation|fulfill_checkout|record_refund|take_order_lock|release_order_lock|log_admin_action|note_security_event)$/);
  if (request.method === 'POST' && integrity) {
    const body = await readBody(request);
    rpcCalls.push({ name: integrity[1], body });
    const answers = { reserve_stock: currentUserId !== SOLD_OUT_BUYER, fulfill_checkout: 'fulfilled', record_refund: 'partial',
      take_order_lock: '50000000-0000-4000-8000-000000000001', log_admin_action: true };
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(answers[integrity[1]] ?? null)); return;
  }
  // The buyers' photos, with the database's rules: a signed-in buyer and the server's token get a
  // ticket; the file must sit in their own folder under that ticket; each ticket serves one file.
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/create_order_photo_ticket') {
    const body = await readBody(request);
    const signedIn = request.headers.authorization?.endsWith('.isolated');
    // No token configured here (local development): the database accepts that while contact_gate is empty.
    if (!signedIn || ('p_token' in body && typeof body.p_token !== 'string')) { response.writeHead(403, { 'Content-Type': 'application/json' }); response.end('{"code":"42501","message":"Not allowed"}'); return; }
    const ticket = crypto.randomUUID();
    photoTickets.set(ticket, { owner: currentUserId, spent: false });
    rpcCalls.push({ name: 'create_order_photo_ticket', body: {} });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(ticket)); return;
  }
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/finish_order_photo_ticket') {
    const body = await readBody(request);
    const ticket = photoTickets.get(body.p_ticket);
    if (ticket?.owner === currentUserId) ticket.spent = true;
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(ticket?.owner === currentUserId)); return;
  }
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/order_photos_owned') {
    const body = await readBody(request);
    const count = (Array.isArray(body.p_paths) ? body.p_paths : []).filter((path) => orderPhotos.get(path)?.owner === currentUserId).length;
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(count)); return;
  }
  const photoUpload = url.pathname.match(/^\/storage\/v1\/object\/order-photos\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(jpg|png|webp)$/);
  if (request.method === 'POST' && photoUpload) {
    const chunks = []; for await (const chunk of request) chunks.push(chunk);
    const ticket = photoTickets.get(photoUpload[2]);
    const path = photoUpload[1] + '/' + photoUpload[2] + '.' + photoUpload[3];
    if (!request.headers.authorization?.endsWith('.isolated') || photoUpload[1] !== currentUserId || ticket?.owner !== currentUserId || ticket.spent || orderPhotos.has(path)) {
      response.writeHead(403, { 'Content-Type': 'application/json' }); response.end('{"statusCode":"403","error":"Unauthorized","message":"new row violates row-level security policy"}'); return;
    }
    orderPhotos.set(path, { owner: currentUserId, bytes: Buffer.concat(chunks).length });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ Key: 'order-photos/' + path, Id: photoUpload[2] })); return;
  }
  if (request.method === 'POST' && url.pathname === '/storage/v1/object/sign/order-photos') {
    // Signed links only for files the caller may read: their own folder, or any for the administrator.
    const body = await readBody(request);
    const readable = (path) => orderPhotos.has(path) && (orderPhotos.get(path).owner === currentUserId || currentUserId === user.id);
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify((body.paths ?? []).map((path) => readable(path)
      ? { path, signedURL: '/object/sign/order-photos/' + path + '?token=isolated', error: null } : { path, signedURL: null, error: 'Object not found' }))); return;
  }
  if (url.pathname === '/__order_photos') {
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify([...orderPhotos].map(([path, value]) => ({ path, ...value })))); return;
  }
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/take_action_slot') {
    // Per-account provider limits are checked in the database; the isolated backend always allows.
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('true'); return;
  }
  if (request.method === 'POST' && url.pathname === '/rest/v1/rpc/submit_contact_message') {
    const body = await readBody(request);
    const recent = contactMessages.filter((message) => message.sender_hash === body.p_sender_hash).length;
    if (recent >= 5) { response.writeHead(400, { 'Content-Type': 'application/json' }); response.end('{"code":"54000","message":"Too many messages"}'); return; }
    const id = '40000000-0000-4000-8000-' + String(contactMessages.length + 1).padStart(12, '0');
    contactMessages.unshift({ id, name: body.p_name, email: body.p_email, phone: body.p_phone, message: body.p_message, locale: body.p_locale,
      sender_hash: body.p_sender_hash, handled: false, created_at: new Date().toISOString() });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(id)); return;
  }
  if (url.pathname === '/rest/v1/contact_messages' && ['PATCH', 'DELETE'].includes(request.method)) {
    const admin = request.headers.authorization?.endsWith('.isolated') && currentUserId === user.id;
    const id = url.searchParams.get('id')?.slice(3);
    const index = contactMessages.findIndex((message) => message.id === id);
    if (!admin || index < 0) { response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('[]'); return; }
    if (request.method === 'DELETE') contactMessages.splice(index, 1);
    else Object.assign(contactMessages[index], { handled: (await readBody(request)).handled === true });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify([{ id }])); return;
  }
  if (request.method === 'PATCH' && url.pathname === '/rest/v1/products' && request.headers.authorization?.endsWith('.isolated')) {
    const body = await readBody(request);
    writes.push(body);
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify([{ id: product.id, ...body }])); return;
  }
  if (url.pathname === '/rest/v1/filaments' && ['POST', 'PATCH', 'DELETE'].includes(request.method)) {
    // RLS: only the administrator writes.
    const admin = request.headers.authorization?.endsWith('.isolated') && currentUserId === user.id;
    const body = request.method === 'DELETE' ? {} : await readBody(request);
    const id = url.searchParams.get('id')?.slice(3);
    const index = filaments.findIndex((row) => row.id === id);
    let rows = [];
    if (admin && request.method === 'POST') {
      // Unique Portuguese name within one material (filaments_name_pt_material_key).
      if (filaments.some((row) => row.material === body.material && row.name_pt.trim().toLowerCase() === String(body.name_pt).trim().toLowerCase())) {
        response.writeHead(409, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ code: '23505', message: 'duplicate' })); return;
      }
      const row = { id: crypto.randomUUID(), name_fr: '', is_active: true, sort_order: 0, ...body };
      filaments.push(row); rows = [{ id: row.id }];
    } else if (admin && index >= 0 && request.method === 'PATCH') { Object.assign(filaments[index], body); rows = [{ id }]; }
    else if (admin && index >= 0) { filaments.splice(index, 1); rows = [{ id }]; }
    if (admin) writes.push({ table: 'filaments', method: request.method, id: id ?? rows[0]?.id, ...body });
    response.writeHead(admin ? 200 : 403, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(admin ? rows : { code: '42501', message: 'permission denied' })); return;
  }
  if (url.pathname === '/rest/v1/saved_addresses') {
    // RLS: each account reads and writes only its own rows; signed-out callers see none.
    const signedIn = request.headers.authorization?.endsWith('.isolated');
    const mine = savedAddresses.get(currentUserId) ?? [];
    if (signedIn) savedAddresses.set(currentUserId, mine);
    const id = url.searchParams.get('id')?.slice(3);
    const single = request.headers.accept?.includes('vnd.pgrst.object');
    const send = (status, body) => { response.writeHead(status, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(body)); };
    const columns = (row) => ({ id: row.id, name: row.name, line1: row.line1, line2: row.line2, city: row.city, province: row.province, postal_code: row.postal_code });
    if (!signedIn && request.method !== 'GET') { send(401, { code: '42501', message: 'permission denied' }); return; }
    if (request.method === 'GET') { send(200, [...mine].sort((a, b) => b.updated_at - a.updated_at).map(columns)); return; }
    if (request.method === 'POST') {
      if (mine.length >= 10) { send(400, { code: '54000', message: 'Too many saved addresses' }); return; }
      const row = { ...(await readBody(request)), id: crypto.randomUUID(), updated_at: Date.now() + mine.length };
      mine.push(row); send(201, single ? columns(row) : [columns(row)]); return;
    }
    const row = mine.find((item) => item.id === id);
    if (request.method === 'PATCH') {
      if (row) Object.assign(row, await readBody(request), { id: row.id, updated_at: Date.now() + 100 });
      send(200, single ? (row ? columns(row) : null) : row ? [columns(row)] : []); return;
    }
    if (request.method === 'DELETE') { if (row) mine.splice(mine.indexOf(row), 1); send(200, []); return; }
  }
  if (url.pathname === '/__saved_addresses' && request.method === 'POST') {
    // Lets a test start with addresses already saved for an account.
    const body = await readBody(request);
    savedAddresses.set(body.userId, body.rows.map((row, index) => ({ ...row, id: row.id ?? crypto.randomUUID(), updated_at: Date.now() - index })));
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('true'); return;
  }
  if (request.method === 'POST' && url.pathname === '/__resend_quota') {
    // Lets a test play Resend's free plan after its 100 e-mails of the day.
    resendQuotaUsed = (await readBody(request)).used === true;
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('true'); return;
  }
  if (request.method === 'POST' && url.pathname === '/resend/emails') {
    const body = await readBody(request);
    const key = request.headers['idempotency-key'];
    if (resendQuotaUsed) {
      // Resend's answer once the plan's daily quota is used: nothing sent, nothing billed.
      response.writeHead(429, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ statusCode: 429, name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' })); return;
    }
    // Resend's idempotency: the same key within 24 hours sends nothing new.
    if (!sentEmails.some((mail) => mail.key === key)) sentEmails.push({ key, authorization: request.headers.authorization, ...body });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify({ id: 'email_' + sentEmails.length })); return;
  }
  if (request.method === 'PUT' && url.pathname === '/auth/v1/user') {
    // A new password (the reset page): the signed-in account, unchanged otherwise.
    const body = await readBody(request);
    if (!request.headers.authorization?.endsWith('.isolated') || typeof body.password !== 'string') { response.writeHead(401, { 'Content-Type': 'application/json' }); response.end('{"code":"session_not_found"}'); return; }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ ...user, id: currentUserId, email: 'customer-' + currentUserId.slice(-1) + '@isolated.test' })); return;
  }
  if (request.method === 'POST' && url.pathname === '/auth/v1/signup') {
    // As in production, the address must be confirmed: an account and no session yet.
    const body = await readBody(request);
    signups.push({ email: body.email, data: body.data, redirect_to: url.searchParams.get('redirect_to') });
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({ id: crypto.randomUUID(), aud: 'authenticated', role: '', email: body.email, user_metadata: body.data ?? {}, identities: [] })); return;
  }
  if (request.method === 'POST' && url.pathname === '/auth/v1/recover') {
    recoveries.push({ ...(await readBody(request)), redirect_to: url.searchParams.get('redirect_to') });
    response.writeHead(200, { 'Content-Type': 'application/json' }); response.end('{}'); return;
  }
  if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405); response.end(); return; }
  if (url.pathname.startsWith('/storage/v1/object/sign/order-photos/') && !orderPhotos.has(url.pathname.slice('/storage/v1/object/sign/order-photos/'.length))) {
    response.writeHead(404); response.end(); return;
  }
  if (url.pathname.startsWith('/storage/') && url.pathname.endsWith('.jpg')) {
    response.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': image.length }); response.end(request.method === 'HEAD' ? undefined : image); return;
  }
  if (url.pathname === '/storage/v1/object/public/product-models/draco-cube.glb') {
    response.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': dracoModel.length }); response.end(request.method === 'HEAD' ? undefined : dracoModel); return;
  }
  if (url.pathname.startsWith('/storage/v1/object/public/product-models/') && url.pathname.endsWith('.glb')) {
    response.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': model.length }); response.end(request.method === 'HEAD' ? undefined : model); return;
  }
  let data;
  if (url.pathname === '/health') data = { ok: true };
  else if (url.pathname === '/__emails') data = sentEmails;
  else if (url.pathname === '/__recoveries') data = recoveries;
  else if (url.pathname === '/__signups') data = signups;
  else if (url.pathname === '/__writes') data = writes;
  else if (url.pathname === '/__rpc') data = rpcCalls;
  else if (['/rest/v1/security_events', '/rest/v1/admin_audit'].includes(url.pathname)) {
    // Only an administrator session at the second factor may read these (RLS is_admin()).
    let claims = {};
    try { claims = JSON.parse(Buffer.from(request.headers.authorization.slice(7).split('.')[1], 'base64url').toString()); } catch { /* anonymous */ }
    const admin = request.headers.authorization?.endsWith('.isolated') && claims.sub === user.id && (claims.aal === 'aal2' || !adminMfaRequired);
    data = !admin ? [] : url.pathname.endsWith('security_events')
      ? [{ id: 2, at: new Date().toISOString(), kind: 'payment_mismatch', details: { session_id: 'cs_test_isolated_mismatch', amount_total: 100 } },
        { id: 1, at: new Date().toISOString(), kind: 'login_throttled', details: {} }]
      : [{ id: 1, at: new Date().toISOString(), actor: user.id, action: 'product_update', target: product.id, details: { name: '<b>Vaso</b>' } }, ...archiveAudit];
    // E-mails that did not go out: asked for on their own by the dashboard warning (kind=eq.email_unsent).
    if (url.searchParams.get('kind') === 'eq.email_unsent') data = admin ? [{ id: 3, at: new Date().toISOString(), kind: 'email_unsent', details: { email: 'order_paid', reason: 'limit', order: 'cs_test_isolated_mail' } }] : [];
    if (url.searchParams.has('at')) data = data.filter((row) => Date.parse(row.at) >= Date.parse(url.searchParams.get('at').slice(4)));
    data = pageOf(url, response, data);
    if (request.method === 'HEAD') data = undefined;
  }
  else if (url.pathname === '/auth/v1/user') data = { ...user, factors: currentUserId === user.id ? mfaFactors : [], id: currentUserId, email: currentUserId === user.id ? user.email : [LONG_IDENTITY.id, LONG_IDENTITY.maintenanceId].includes(currentUserId) ? LONG_IDENTITY.email : 'customer-' + currentUserId.slice(-1) + '@isolated.test' };
  else if (url.pathname === '/rest/v1/users') data = { full_name: currentUserId === user.id ? 'Isolated Admin' : [LONG_IDENTITY.id, LONG_IDENTITY.maintenanceId].includes(currentUserId) ? LONG_IDENTITY.name : 'Cliente Teste', is_admin: currentUserId === user.id };
  else if (url.pathname === '/rest/v1/coupons') data = [];
  else if (url.pathname === '/rest/v1/filaments') {
    // RLS: everybody reads the active ones; the administrator reads them all.
    const admin = request.headers.authorization?.endsWith('.isolated') && currentUserId === user.id;
    let rows = filaments.filter((row) => row.is_active || admin);
    if (url.searchParams.get('is_active') === 'eq.true') rows = rows.filter((row) => row.is_active);
    const material = url.searchParams.get('material');
    if (material) rows = rows.filter((row) => 'eq.' + row.material === material);
    rows = [...rows].sort((a, b) => a.material.localeCompare(b.material) || a.sort_order - b.sort_order || a.name_pt.localeCompare(b.name_pt));
    data = request.headers.prefer?.includes('count=exact') ? pageOf(url, response, rows) : rows;
  }
  else if (url.pathname === '/__contact') data = contactMessages;
  else if (url.pathname === '/rest/v1/contact_messages') {
    // RLS: only the administrator reads; everybody else sees nothing.
    const admin = request.headers.authorization?.endsWith('.isolated') && currentUserId === user.id;
    let rows = admin ? [...contactMessages, ...archiveMessages] : [];
    if (url.searchParams.get('handled') === 'eq.false') rows = rows.filter((message) => !message.handled);
    rows = pageOf(url, response, rows);
    data = request.method === 'HEAD' ? undefined : rows;
  }
  else if (url.pathname === '/rest/v1/site_settings') data = { maintenance_mode: currentUserId === LONG_IDENTITY.maintenanceId, admin_mfa_required: adminMfaRequired };
  else if (url.pathname === '/rest/v1/products') {
    const legacy = url.searchParams.get('id')?.includes('10000000-0000-4000-8000-000000000005');
    if (legacy && url.searchParams.get('select')?.includes('category_pt')) {
      response.writeHead(400, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify({ code: '42703', message: 'column products.category_pt does not exist' })); return;
    }
    if (url.searchParams.get('id')?.includes('10000000-0000-4000-8000-000000000003')) {
      response.writeHead(503, { 'Content-Type': 'application/json' }); response.end('{"message":"Simulated unavailable backend"}'); return;
    }
    data = [product, quote];
    const ids = url.searchParams.get('id');
    if (ids?.includes(frame.id)) data.push(frame);
    if (ids?.includes(dracoBox.id)) data.push(dracoBox);
    if (ids?.startsWith('in.')) data = data.filter((row) => ids.includes(row.id));
    if (ids?.startsWith('eq.')) data = data.filter((row) => ids.slice(3) === row.id);
    if (legacy) data = [{ id: '10000000-0000-4000-8000-000000000005', name_pt: 'Vaso anterior à migração', name_en: 'Legacy vase',
      description_pt: product.description_pt, description_en: product.description_en,
      price_cad_cents: 4990, image_path: 'vase.jpg', extra_image_paths: [], model_path: null, model_bytes: null, view_count: 0 }];
    if (url.searchParams.has('view_count')) data = [];
    // The admin list (every product, counted, never filtered by state) also shows older inactive ones.
    const adminList = !ids && !url.searchParams.has('is_active') && request.headers.prefer?.includes('count=exact') && !url.searchParams.has('or');
    if (adminList) data = [...data, ...archiveProducts];
    if (adminList || url.searchParams.has('offset')) data = pageOf(url, response, data);
    else response.setHeader('Content-Range', '0-' + Math.max(0, data.length - 1) + '/' + data.length);
    // Single-object queries are used by admin updates.
    if (request.headers.accept?.includes('vnd.pgrst.object')) data = data[0] ?? null;
  } else { response.writeHead(404); response.end(); return; }
  response.writeHead(200, { 'Content-Type': 'application/json' }); response.end(JSON.stringify(data));
}).listen(4312, '127.0.0.1');
