import type { Locale } from '@/i18n/config';
import type { FilamentOption } from './filaments';
import type { SpecificationField } from './specifications';
import type { ProductColorOption } from './colors';

export type ProductDTO = {
  id: string;
  name: string;
  description: string;
  price: string | null;
  priceCents: number | null;
  photos: string[];
  modelUrl: string | null;
  modelBytes: number | null;
  featured: boolean;
};
export type ProductPage = {
  items: ProductDTO[];
  offset: number;
  hasMore: boolean;
  featuredId: string | null;
  term: string;
};
export type PageInput = { locale: Locale; term?: string; offset?: number; featuredId?: string | null };
export type PageResult = { ok: true; page: ProductPage } | { ok: false };
// customerPhoto: the buyer sends their own photo before paying. customColors: the buyer may
// pick up to four of the studio's filaments (filaments) instead of one of the product's colours;
// only true when there are active filaments to pick.
export type CartProductDTO = ProductDTO & { colors: ProductColorOption[]; stockQuantity: number | null;
  customerPhoto: boolean; customColors: boolean; filaments: FilamentOption[];
  widthCm?: number | null; heightCm?: number | null; depthCm?: number | null; weightGrams?: number | null };
export type ProductsResult = { ok: true; products: CartProductDTO[] } | { ok: false };
export type ProductDetailDTO = ProductDTO & {
  colors: ProductColorOption[];
  customerPhoto: boolean; customColors: boolean; filaments: FilamentOption[];
  // Per photo (same order as photos): the tone sets it shows; empty when it shows every colour.
  photoTones: string[][];
  specifications: Record<SpecificationField, string>;
  widthCm: number | null; heightCm: number | null; depthCm: number | null;
  weightGrams: number | null; stockQuantity: number | null;
};
export type ProductResult = { ok: true; product: ProductDetailDTO | null } | { ok: false };
