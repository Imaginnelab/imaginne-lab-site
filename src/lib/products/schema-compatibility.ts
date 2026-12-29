import { frenchColumns, specificationColumns } from './specifications';
import { optionColumnNames } from './options';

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

// The columns of 20261229_product_options (buyer photo, custom colours, photo links, colour tones).
export function missingOptionColumns(error: { code?: string; message?: string } | null): boolean {
  return !!error && ['42703', 'PGRST204'].includes(error.code ?? '') &&
    optionColumnNames.some((column) => new RegExp(`\\b${column}\\b`).test(error.message ?? ''));
}
