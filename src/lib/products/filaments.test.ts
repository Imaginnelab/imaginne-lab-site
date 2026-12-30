import { expect, test } from 'vitest';
import { chosenFilaments, filamentLabel, filamentListSchema, filamentName, filamentOptions, filamentSchema } from './filaments';
import { autoLoadsModel, MODEL_AUTO_LOAD_BYTES, MODEL_MAX_BYTES } from './model-limits';

const row = (n: number, extra: Record<string, unknown> = {}) => ({ id: `60000000-0000-4000-8000-00000000000${n}`, name_pt: 'Azul ' + n, name_en: 'Blue ' + n,
  name_fr: '', hex: '#0000FF', material: 'PLA', is_active: true, sort_order: n, ...extra });

test('filaments are named in the language shown, French falling back to English', () => {
  expect(filamentName(row(1), 'pt')).toBe('Azul 1');
  expect(filamentName(row(1), 'fr')).toBe('Blue 1');
  expect(filamentName(row(1, { name_fr: 'Bleu' }), 'fr')).toBe('Bleu');
});

test('only well-formed active filaments are offered, in their order', () => {
  const rows = [row(3), row(1), row(2, { is_active: false }), row(4, { hex: 'blue' }), row(5, { name_en: null }), null, 'x'];
  expect(filamentOptions(rows, 'en')).toEqual([{ id: row(1).id, name: 'Blue 1', hex: '#0000FF', material: 'PLA' }, { id: row(3).id, name: 'Blue 3', hex: '#0000FF', material: 'PLA' }]);
  expect(filamentOptions(null, 'en')).toEqual([]);
  expect(filamentOptions([row(1, { material: 'ABS' }), row(2, { material: null })], 'en')).toEqual([]);
});

test('filaments come grouped by material, PETG then MATTE then PLA, and the same shade can be in two materials', () => {
  const rows = [row(1), row(2, { material: 'MATTE' }), row(3, { material: 'PETG', name_en: 'Blue 1' }), row(4, { material: 'PETG' })];
  expect(filamentOptions(rows, 'en').map((option) => filamentLabel(option))).toEqual(['Blue 1 (PETG)', 'Blue 4 (PETG)', 'Blue 2 (MATTE)', 'Blue 1 (PLA)']);
});

test('a choice keeps its order and fails when one filament is no longer offered', () => {
  const options = filamentOptions([row(1), row(2)], 'pt');
  expect(chosenFilaments([row(2).id, row(1).id], options)?.map((option) => option.name)).toEqual(['Azul 2', 'Azul 1']);
  expect(chosenFilaments([row(3).id], options)).toBeNull();
});

test('the admin schema follows the database limits', () => {
  const input = { name_pt: ' Azul ', name_en: 'Blue', hex: '#1e6fd9', material: 'PETG', sort_order: 2 };
  expect(filamentSchema.parse(input)).toEqual({ name_pt: 'Azul', name_en: 'Blue', name_fr: '', hex: '#1E6FD9', material: 'PETG', is_active: true, sort_order: 2 });
  for (const bad of [{ name_pt: '' }, { name_en: 'x'.repeat(61) }, { hex: '#12345' }, { hex: 'red' }, { sort_order: 10_000 }, { sort_order: 1.5 },
    { name_pt: 'a\nb' }, { extra: 1 }, { material: 'ABS' }, { material: 'pla' }, { material: undefined }]) expect(filamentSchema.safeParse({ ...input, ...bad }).success).toBe(false);
});

test('the admin list filters by one known material only', () => {
  expect(filamentListSchema.parse({ material: 'MATTE' })).toEqual({ offset: 0, limit: 20, search: '', material: 'MATTE' });
  expect(filamentListSchema.parse({})).toEqual({ offset: 0, limit: 20, search: '' });
  for (const bad of [{ material: 'ABS' }, { material: '' }, { limit: 121 }, { extra: 1 }]) expect(filamentListSchema.safeParse(bad).success).toBe(false);
});

test('models up to 50 MB are accepted, and only those up to 15 MB open by themselves', () => {
  expect(MODEL_MAX_BYTES).toBe(52_428_800);
  expect(autoLoadsModel(MODEL_AUTO_LOAD_BYTES)).toBe(true);
  expect(autoLoadsModel(MODEL_AUTO_LOAD_BYTES + 1)).toBe(false);
  expect(autoLoadsModel(null)).toBe(false);
  expect(autoLoadsModel(0)).toBe(false);
});
