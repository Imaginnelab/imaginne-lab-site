'use client';

import { createContext, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/config';
import { addToCart, cartSnapshot, serverCartSnapshot, subscribeCart } from '@/lib/cart/store';
import type { CartLine, CustomChoice } from '@/lib/cart/state';

const loadDrawer = () => import('./CartDrawer');
const CartDrawer = dynamic(loadDrawer, { ssr: false });
// Fetches the drawer's code ahead (pointer over the cart, focus, or idle time), so it opens at once.
export const preloadCartDrawer = () => { void loadDrawer().catch(() => undefined); };
type CartContextValue = { lines: CartLine[]; open: () => void; opening: boolean; add: (id: string, quantity: number, colorId?: string | null, custom?: CustomChoice | null) => boolean };
const CartContext = createContext<CartContextValue | null>(null);
export function useCart() {
  const cart = useContext(CartContext);
  if (!cart) throw new Error('CartProvider is required');
  return cart;
}
export function CartProvider({ children, locale, copy }: { children: ReactNode; locale: Locale; copy: Dictionary['store']['cart'] }) {
  const lines = useSyncExternalStore(subscribeCart, cartSnapshot, serverCartSnapshot);
  const [opened, setOpened] = useState(false);
  // Between the click and the drawer on screen (its code may still be on its way): the cart button spins.
  const [shown, setShown] = useState(false);
  const open = () => setOpened(true);
  useEffect(() => {
    const idle = window.requestIdleCallback ?? ((run: () => void) => window.setTimeout(run, 2000));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const handle = idle(preloadCartDrawer);
    return () => cancel(handle);
  }, []);
  const add = (id: string, quantity: number, colorId: string | null = null, custom: CustomChoice | null = null) => {
    const added = addToCart(id, quantity, colorId, custom);
    if (added) open();
    return added;
  };
  return <CartContext value={{ lines, open, opening: opened && !shown, add }}>
    {children}
    {opened ? <CartDrawer locale={locale} copy={copy} lines={lines} onShown={() => setShown(true)}
      close={() => { setOpened(false); setShown(false); }} /> : null}
  </CartContext>;
}
