import { frenchColumns, specificationColumns } from './specifications';

const optional = [...specificationColumns.split(','), ...frenchColumns.split(',')];

// Retry only when an optional product column is absent. Authorization and network errors
// must keep failing, with the same session and RLS on every request.
export function missingProductSpecifications(error: { code?: string; message?: string } | null): boolean {
  return !!error && ['42703', 'PGRST204'].includes(error.code ?? '') &&
    optional.some((column) => new RegExp(`\\b${column}\\b`).test(error.message ?? ''));
}

// The French columns specifically (20261212_product_french not applied yet).
export function missingFrenchColumns(error: { code?: string; message?: string } | null): boolean {
  return !!error && ['42703', 'PGRST204'].includes(error.code ?? '') &&
    frenchColumns.split(',').some((column) => new RegExp(`\\b${column}\\b`).test(error.message ?? ''));
}
