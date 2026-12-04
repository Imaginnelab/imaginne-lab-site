'use client';

import { useEffect } from 'react';
import type { CartPurchase } from '@/lib/cart/state';
import { removePurchasedFromCart } from '@/lib/cart/store';

export function RemovePurchasedItems({ purchase }: { purchase: CartPurchase }) {
  useEffect(() => { void removePurchasedFromCart(purchase); }, [purchase]);
  return null;
}
