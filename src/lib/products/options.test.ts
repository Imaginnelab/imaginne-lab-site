import { expect, test } from 'vitest';
import { photosForTone, photoTones, productOptions } from './options';
import { productColorSchema, productColorsSchema, toneKey } from './colors';

test('a colour of several tones has one key for all languages, and only with a first tone', () => {
  expect(toneKey({ hex: '#0000FF', extra_hexes: ['#FFFFFF'] })).toBe('#0000FF+#FFFFFF');
  expect(toneKey({ hex: '#000000' })).toBe('#000000');
  expect(toneKey({ hex: null, extra_hexes: [] })).toBeNull();
  expect(productColorSchema.safeParse({ name: 'Azul e branco', hex: '#0000ff', extra_hexes: ['#ffffff'] }).data).toEqual({ name: 'Azul e branco', hex: '#0000FF', extra_hexes: ['#FFFFFF'] });
  expect(productColorsSchema.safeParse([{ name: 'Sem tom', hex: null, extra_hexes: ['#FFFFFF'], locale: 'pt' }]).success).toBe(false);
  expect(productColorSchema.safeParse({ name: 'Demais', hex: '#000000', extra_hexes: ['#111111', '#222222', '#333333', '#444444'] }).success).toBe(false);
});

test('photo links keep only well-formed tones of known photos; anything else shows every colour', () => {
  const paths = ['a.webp', 'b.webp', 'c.webp'];
  expect(photoTones({ 'a.webp': ['#000000', '#000000'], 'b.webp': ['bad', '#0000FF+#FFFFFF'], 'x.webp': ['#000000'] }, paths))
    .toEqual([['#000000'], ['#0000FF+#FFFFFF'], []]);
  expect(photoTones(null, paths)).toEqual([[], [], []]);
  expect(photoTones(['#000000'], paths)).toEqual([[], [], []]);
  expect(photoTones({ __proto__: ['#000000'] }, ['__proto__'])).toEqual([[]]);
});

test('choosing a colour shows its photos, or every photo when none is linked', () => {
  const photos = ['a', 'b', 'c'];
  const tones = [['#000000'], ['#0000FF+#FFFFFF', '#000000'], []];
  expect(photosForTone(photos, tones, null)).toEqual(photos);
  expect(photosForTone(photos, tones, '#000000')).toEqual(['a', 'b']);
  expect(photosForTone(photos, tones, '#0000FF+#FFFFFF')).toEqual(['b']);
  expect(photosForTone(photos, tones, '#00FF00')).toEqual(photos);
});

test('buying options are on only when the database says exactly true', () => {
  expect(productOptions({ customer_photo: true, custom_colors: true })).toEqual({ customerPhoto: true, customColors: true });
  expect(productOptions({ customer_photo: 'true', custom_colors: 1 })).toEqual({ customerPhoto: false, customColors: false });
  expect(productOptions(null)).toEqual({ customerPhoto: false, customColors: false });
});
