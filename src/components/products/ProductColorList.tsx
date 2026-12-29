'use client';
import { useId } from 'react';
import { customSwatchStyle, swatchStyle } from '@/lib/products/swatch';
import { MAX_CUSTOM_COLORS } from '@/lib/products/input';
import { useProductSelection } from './ProductSelection';

type CustomCopy = { option: string; label: string; hint: string; placeholder: string; missing: string };

// Colours as round swatches (split when a colour has several tones); the chosen colour's name
// shows beside the label, and each swatch carries its name for touch, hover (title) and screen
// readers. Where the product allows it, a last swatch lets the buyer describe their own colours.
export function ProductColorList({ label, missing, custom: customCopy }: { label: string; missing: string; custom: CustomCopy }) {
  const { colors, selected, choose, attempted, customAllowed, custom, chooseCustom, customText, setCustomText } = useProductSelection();
  const group = useId();
  const textMissing = custom && !customText.trim();
  const error = attempted && colors.length > 0 && !selected && !custom ? missing : attempted && textMissing ? customCopy.missing : undefined;
  if (!colors.length && !customAllowed) return null;
  return <fieldset className="product-colour-options" id="product-colours" aria-describedby={error ? group + '-error' : undefined} aria-invalid={!!error}>
    <legend className="product-colour-label">{label}{selected ? <>: <span className="product-colour-chosen">{selected.name}</span></>
      : custom ? <>: <span className="product-colour-chosen">{customCopy.option}</span></> : null}</legend>
    <ul className="product-detail-colors" aria-label={label}>
      {colors.map((color) => <li key={color.id}>
        <label title={color.name}><input type="radio" name={group} value={color.id} checked={selected?.id === color.id} onChange={() => choose(color.id)} />
          <span className="product-detail-swatch" style={swatchStyle(color)} aria-hidden="true" />
          <span className="product-colour-name">{color.name}</span>
        </label>
      </li>)}
      {customAllowed ? <li>
        <label title={customCopy.option}><input type="radio" name={group} value="custom" checked={custom} onChange={chooseCustom} />
          <span className="product-detail-swatch product-detail-swatch-custom" style={customSwatchStyle} aria-hidden="true" />
          <span className="product-colour-name">{customCopy.option}</span>
        </label>
      </li> : null}
    </ul>
    {custom ? <div className="product-custom-colours">
      <label htmlFor={group + '-custom'}>{customCopy.label}</label>
      <input id={group + '-custom'} type="text" value={customText} maxLength={MAX_CUSTOM_COLORS} placeholder={customCopy.placeholder}
        autoComplete="off" aria-describedby={group + '-custom-hint'} aria-invalid={attempted && textMissing}
        onChange={(event) => setCustomText(event.target.value.replace(/[\x00-\x1f\x7f]/g, ''))} />
      <p className="field-hint" id={group + '-custom-hint'}>{customCopy.hint}</p>
    </div> : null}
    {error ? <p className="product-field-error" id={group + '-error'} role="alert">{error}</p> : null}
  </fieldset>;
}
