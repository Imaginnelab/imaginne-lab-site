'use client';

import { useState } from 'react';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import { MAX_COLOR_NAME, MAX_COLOR_TONES, MAX_PRODUCT_COLORS, type ProductColor } from '@/lib/products/colors';
import { swatchStyle } from '@/lib/products/swatch';

const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);

// One colour = a name in this language and one to four tones (a vase in blue and white has two;
// its swatch is split between them on the site). A saved colour, clicked, lends its tones to the
// colour being made, so combinations reuse the exact shades already in the list.
export function ProductColorsInput({ id, value, disabled, copy, onChange, error }: {
  id: string; value: ProductColor[]; disabled: boolean; copy: AdminDictionary['products']['specifications'];
  onChange: (value: ProductColor[]) => void; error?: string;
}) {
  const [name, setName] = useState('');
  const [tones, setTones] = useState(['#A6B69E']);
  // Untouched, the first tone is only a placeholder: the first colour reused replaces it.
  const [pristine, setPristine] = useState(true);
  const [message, setMessage] = useState('');
  const colors = value;
  function add() {
    const label = name.trim();
    if (!label || /[\x00-\x1f\x7f]/.test(label)) { setMessage(copy.colorNameRequired); return; }
    if (colors.some((color) => color.name.toLowerCase() === label.toLowerCase())) { setMessage(copy.colorDuplicate); return; }
    if (colors.length >= MAX_PRODUCT_COLORS) { setMessage(copy.colorLimit); return; }
    const [first, ...rest] = tones.map((tone) => tone.toUpperCase());
    onChange([...colors, { name: label, hex: first, extra_hexes: rest }]); setName(''); setMessage(''); setTones([first]); setPristine(true);
  }
  function reuse(color: ProductColor) {
    const base = pristine ? [] : tones;
    const fresh = [color.hex, ...(color.extra_hexes ?? [])].flatMap((tone) => tone ? [tone.toLowerCase()] : [])
      .filter((tone, position, list) => list.indexOf(tone) === position && !base.some((item) => item.toLowerCase() === tone));
    const next = [...base, ...fresh].slice(0, MAX_COLOR_TONES);
    setMessage(base.length + fresh.length > MAX_COLOR_TONES ? copy.tonesFull : '');
    if (next.length) { setTones(next); setPristine(false); }
  }
  const preview = { hex: tones[0], extra_hexes: tones.slice(1) };
  return <div className="product-field-wide product-colors-field">
    <label htmlFor={id}>{copy.colors}</label>
    <div className="product-color-entry">
      <span className="product-color-tones" role="group" aria-label={copy.colorTone}>
        {tones.map((tone, index) => <span className="product-color-tone" key={index}>
          <input type="color" value={tone} disabled={disabled} aria-label={fill(copy.toneLabel, { n: index + 1 })}
            onChange={(event) => { setPristine(false); setTones((current) => current.map((item, position) => position === index ? event.target.value : item)); }} />
          {index ? <button type="button" className="product-color-tone-remove" disabled={disabled} aria-label={fill(copy.removeTone, { n: index + 1 })}
            onClick={() => setTones((current) => current.filter((_, position) => position !== index))}>×</button> : null}
        </span>)}
        {tones.length < MAX_COLOR_TONES ? <button type="button" className="btn btn-ghost btn-sm product-color-tone-add" disabled={disabled}
          onClick={() => { setPristine(false); setTones((current) => [...current, current[current.length - 1]]); }}><span aria-hidden="true">+</span>{copy.addTone}</button> : null}
        {tones.length > 1 ? <span className="product-color-swatch" style={swatchStyle(preview)} aria-hidden="true" /> : null}
      </span>
      <input type="text" id={id} value={name} maxLength={MAX_COLOR_NAME} disabled={disabled} placeholder={copy.colorPlaceholder}
        aria-invalid={!!error || !!message} aria-describedby={id + '-hint ' + id + '-error'}
        onChange={(event) => { setName(event.target.value); setMessage(''); }}
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); add(); } }} />
      <button className="btn btn-ghost btn-sm" type="button" disabled={disabled} onClick={add}><span aria-hidden="true">+</span>{copy.addColor}</button>
    </div>
    <p className="field-hint" id={id + '-hint'}>{copy.colorHint} {copy.tonesHint}</p>
    {colors.length ? <ul className="product-color-grid" aria-label={copy.colors}>{colors.map((color, index) => <li key={color.name}>
      <button type="button" className="product-color-reuse" disabled={disabled} title={fill(copy.useColor, { name: color.name })}
        aria-label={fill(copy.useColor, { name: color.name })} onClick={() => reuse(color)}>
        <span className="product-color-swatch" style={swatchStyle(color)} aria-hidden="true" /><span>{color.name}</span></button>
      <button type="button" className="product-color-remove" disabled={disabled} aria-label={copy.removeColor.replace('{name}', color.name)}
        onClick={() => { onChange(colors.filter((_, position) => position !== index)); setMessage(''); }}>×</button>
    </li>)}</ul> : null}
    <p className="field-error" id={id + '-error'} role="status">{error || message}</p>
  </div>;
}
