'use client';

import { addLine, CART_KEY, cartLineKey, parseCart, setLinePhotos, setLineQuantity, subtractPurchasedLines, type CartLine, type CartLineRef, type CartPurchase, type CustomChoice } from './state';

const empty: CartLine[] = [];
let lines: CartLine[] = empty;
let memoryOnly = false;
const listeners = new Set<() => void>();
const purchases = new Map<string, 'pending' | 'done'>();
const purchaseKey = (id: string) => 'imaginne-cart-purchase-v1:' + id;
const notify = () => listeners.forEach((listener) => listener());
function read() {
  if (memoryOnly) return;
  try {
    const next = parseCart(localStorage.getItem(CART_KEY));
    if (JSON.stringify(next) !== JSON.stringify(lines)) { lines = next; notify(); }
  } catch { /* Storage may be blocked; the in-memory cart remains usable. */ }
}
function onStorage(event: StorageEvent) {
  if (event.key === CART_KEY || event.key === null) read();
}
export function subscribeCart(listener: () => void) {
  if (!listeners.size) { window.addEventListener('storage', onStorage); read(); }
  listeners.add(listener);
  return () => { listeners.delete(listener); if (!listeners.size) window.removeEventListener('storage', onStorage); };
}
export const cartSnapshot = () => lines;
export const serverCartSnapshot = () => empty;

function save(next: CartLine[]) {
  lines = next;
  try { localStorage.setItem(CART_KEY, JSON.stringify(lines)); } catch { memoryOnly = true; }
  notify();
}
export function addToCart(id: string, quantity: number, colorId: string | null = null, custom: CustomChoice | null = null): boolean {
  read();
  const next = addLine(lines, id, quantity, colorId, custom);
  if (next === lines) return false;
  save(next);
  return true;
}
export function updateCartQuantity(line: CartLineRef, quantity: number) {
  read();
  save(setLineQuantity(lines, line, quantity));
}
export function updateCartPhotos(line: CartLineRef, photos: string[]) {
  read();
  save(setLinePhotos(lines, line, photos));
}
// From the latest stored state, so photos sent one after the other all stay on the line.
export function addCartPhoto(line: CartLineRef, path: string): boolean {
  read();
  const current = lines.find((item) => cartLineKey(item) === cartLineKey(line));
  if (!current) return false;
  const next = setLinePhotos(lines, line, [...(current.photos ?? []), path]);
  if (next === lines) return false;
  save(next);
  return true;
}
export function removeCartPhoto(line: CartLineRef, path: string) {
  read();
  const current = lines.find((item) => cartLineKey(item) === cartLineKey(line));
  if (current) save(setLinePhotos(lines, line, (current.photos ?? []).filter((photo) => photo !== path)));
}

// Track only checkouts started by this browser. Visiting an old receipt must not
// remove newly added items from an unrelated shopping session.
export function rememberCartCheckout(id: string) {
  purchases.set(id, 'pending');
  try { localStorage.setItem(purchaseKey(id), 'pending'); } catch { /* Memory-only fallback. */ }
}

// Called only with a purchase verified on the server. The browser marker prevents
// repeats after refresh, back navigation, Strict Mode and returns in another tab.
export async function removePurchasedFromCart(purchase: CartPurchase) {
  const apply = () => {
    let status = purchases.get(purchase.id);
    try {
      const saved = localStorage.getItem(purchaseKey(purchase.id));
      if (saved === 'pending' || saved === 'done') status = saved;
    } catch { /* Memory-only fallback. */ }
    if (status !== 'pending') return;
    read();
    purchases.set(purchase.id, 'done');
    // Mark first: a failed storage write must not remove later additions twice.
    try { localStorage.setItem(purchaseKey(purchase.id), 'done'); } catch { /* Memory-only fallback. */ }
    save(subtractPurchasedLines(lines, purchase.lines));
  };
  if (navigator.locks) await navigator.locks.request('imaginne-cart-payment', apply).catch(apply);
  else apply();
}
