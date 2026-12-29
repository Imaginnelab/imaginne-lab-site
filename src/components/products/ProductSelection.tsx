'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ProductColorOption } from '@/lib/products/colors';

// `attempted` turns on once a purchase was tried, so the colour list can say a colour is missing.
// `custom` is the buyer's choice of describing colours of their own (only where the product allows it).
type Selection = {
  colors: ProductColorOption[]; selected: ProductColorOption | null; choose: (id: string) => void;
  customAllowed: boolean; custom: boolean; chooseCustom: () => void; customText: string; setCustomText: (text: string) => void;
  attempted: boolean; attempt: () => void;
};
const Context = createContext<Selection | null>(null);
export function ProductSelection({ colors, customColors = false, children }: { colors: ProductColorOption[]; customColors?: boolean; children: ReactNode }) {
  const [colorId, setColorId] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [customText, setCustomText] = useState('');
  const [attempted, setAttempted] = useState(false);
  const selected = custom ? null : colors.find((color) => color.id === colorId) ?? null;
  return <Context value={{
    colors, selected, choose: (id) => { setCustom(false); setColorId(id); },
    customAllowed: customColors, custom: customColors && custom, chooseCustom: () => setCustom(true), customText, setCustomText,
    attempted, attempt: () => setAttempted(true),
  }}>{children}</Context>;
}
export function useProductSelection() {
  const selection = useContext(Context);
  if (!selection) throw new Error('ProductSelection is required');
  return selection;
}
