export const specificationLimits = {
  "category": 120,
  "material": 200,
  "finish": 200,
  "care": 1200
} as const;
export type SpecificationField = keyof typeof specificationLimits;
export const specificationFields = Object.keys(specificationLimits) as SpecificationField[];
export const specificationLanguages = ['pt', 'en', 'fr'] as const;
export const basicSpecificationFields = ['category', 'material', 'finish', 'care'] as const;
export const visibleSpecificationFields = basicSpecificationFields;


export const specificationColumns = 'category_pt,category_en,material_pt,material_en,finish_pt,finish_en,care_pt,care_en,width_cm,height_cm,depth_cm,weight_g,stock_quantity' as const;
// Added by 20261212_product_french. Read separately so the site keeps working (in English) on a
// database that has not received that migration yet.
export const frenchColumns = 'name_fr,description_fr,category_fr,material_fr,finish_fr,care_fr' as const;
