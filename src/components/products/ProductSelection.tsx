'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import type { ProductColorOption } from '@/lib/products/colors';
import type { FilamentOption } from '@/lib/products/filaments';
import { MAX_CUSTOM_FILAMENTS } from '@/lib/products/input';

// `attempted` turns on once a purchase was tried, so the colour list can say a colour is missing.
// `custom` is the buyer's choice of the studio's filaments instead of one of the product's colours
// (only where the product allows it): up to four, in the order picked, and an optional note.
type Selection = {
  colors: ProductColorOption[]; selected: ProductColorOption | null; choose: (id: string) => void;
  filaments: FilamentOption[]; custom: boolean; chooseCustom: () => void;
  customFilaments: string[]; toggleFilament: (id: string) => void; customNote: string; setCustomNote: (text: string) => void;
  attempted: boolean; attempt: () => void;
};
const Context = createContext<Selection | null>(null);
export function ProductSelection({ colors, filaments = [], children }: { colors: ProductColorOption[]; filaments?: FilamentOption[]; children: ReactNode }) {
  const [colorId, setColorId] = useState<string | null>(null);
  const [custom, setCustom] = useState(false);
  const [customFilaments, setCustomFilaments] = useState<string[]>([]);
  const [customNote, setCustomNote] = useState('');
  const [attempted, setAttempted] = useState(false);
  const allowed = filaments.length > 0;
  const selected = custom && allowed ? null : colors.find((color) => color.id === colorId) ?? null;
  return <Context value={{
    colors, selected, choose: (id) => { setCustom(false); setColorId(id); },
    filaments, custom: allowed && custom, chooseCustom: () => setCustom(true),
    customFilaments: customFilaments.filter((id) => filaments.some((filament) => filament.id === id)),
    toggleFilament: (id) => setCustomFilaments((chosen) => chosen.includes(id) ? chosen.filter((value) => value !== id)
      : chosen.length < MAX_CUSTOM_FILAMENTS ? [...chosen, id] : chosen),
    customNote, setCustomNote,
    attempted, attempt: () => setAttempted(true),
  }}>{children}</Context>;
}
export function useProductSelection() {
  const selection = useContext(Context);
  if (!selection) throw new Error('ProductSelection is required');
  return selection;
}
