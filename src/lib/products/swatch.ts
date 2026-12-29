import type { CSSProperties } from 'react';
import { colorTones } from './colors';

// The fill of a colour swatch: one tone fills it, several split it into equal slices (a vase in
// blue and white shows half blue, half white). Tones are validated #RRGGBB values.
export function swatchStyle(color: { hex: string | null; extra_hexes?: string[] }): CSSProperties | undefined {
  const tones = colorTones(color).filter((tone) => /^#[0-9A-Fa-f]{6}$/.test(tone));
  if (!tones.length) return undefined;
  if (tones.length === 1) return { backgroundColor: tones[0] };
  const slice = 360 / tones.length;
  // Starts at the top left so two tones split diagonally, like a two-colour piece.
  return { background: `conic-gradient(from -45deg, ${tones.map((tone, index) => `${tone} ${index * slice}deg ${(index + 1) * slice}deg`).join(', ')})` };
}
// The swatch of "custom colours": a soft rainbow, so it reads as "any colour".
export const customSwatchStyle: CSSProperties = {
  background: 'conic-gradient(from -45deg, #E57373, #FFB74D, #FFF176, #81C784, #64B5F6, #BA68C8, #E57373)',
};
