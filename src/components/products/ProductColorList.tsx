'use client';
import { useId, useRef, useState } from 'react';
import { customSwatchStyle, swatchStyle } from '@/lib/products/swatch';
import { MAX_CUSTOM_FILAMENTS, MAX_CUSTOM_NOTE } from '@/lib/products/input';
import { FILAMENT_MATERIALS, filamentLabel, type FilamentMaterial } from '@/lib/products/filaments';
import { fill } from '@/lib/admin/client/text';
import { useProductSelection } from './ProductSelection';

export type CustomColoursCopy = { option: string; label: string; hint: string; chosen: string; missing: string;
  addNote: string; noteLabel: string; noteHint: string; notePlaceholder: string; removeNote: string;
  filterLabel: string; filterAll: string; materials: Record<FilamentMaterial, string> };

// Colours as round swatches (split when a colour has several tones); the chosen colour's name
// shows beside the label, and each swatch carries its name for touch, hover (title) and screen
// readers. Where the product allows it, a last swatch opens the studio's filaments: the buyer
// picks up to four of them (never a colour typed by hand) and may add a short note. The filaments
// come grouped by material (PETG, MATTE, PLA), and the buyer can show just one material.
export function ProductColorList({ label, missing, custom: customCopy }: { label: string; missing: string; custom: CustomColoursCopy }) {
  const { colors, selected, choose, attempted, filaments, custom, chooseCustom, customFilaments, toggleFilament, customNote, setCustomNote } = useProductSelection();
  const group = useId();
  const [noteOpen, setNoteOpen] = useState(false);
  const [material, setMaterial] = useState<FilamentMaterial | null>(null);
  const noteToggle = useRef<HTMLButtonElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  const filamentsMissing = custom && !customFilaments.length;
  const error = attempted && colors.length > 0 && !selected && !custom ? missing : attempted && filamentsMissing ? customCopy.missing : undefined;
  const full = customFilaments.length >= MAX_CUSTOM_FILAMENTS;
  if (!colors.length && !filaments.length) return null;
  const chosenNames = customFilaments.flatMap((id) => { const filament = filaments.find((item) => item.id === id); return filament ? [filamentLabel(filament)] : []; }).join(', ');
  const materials = FILAMENT_MATERIALS.filter((value) => filaments.some((filament) => filament.material === value));
  const groups = (material ? [material] : materials).map((value) => ({ material: value, items: filaments.filter((filament) => filament.material === value) }));
  return <fieldset className="product-colour-options" id="product-colours" aria-describedby={error ? group + '-error' : undefined} aria-invalid={!!error}>
    <legend className="product-colour-label">{label}{selected ? <>: <span className="product-colour-chosen">{selected.name}</span></>
      : custom ? <>: <span className="product-colour-chosen">{chosenNames || customCopy.option}</span></> : null}</legend>
    <ul className="product-detail-colors" aria-label={label}>
      {colors.map((color) => <li key={color.id}>
        <label title={color.name}><input type="radio" name={group} value={color.id} checked={selected?.id === color.id} onChange={() => choose(color.id)} />
          <span className="product-detail-swatch" style={swatchStyle(color)} aria-hidden="true" />
          <span className="product-colour-name">{color.name}</span>
        </label>
      </li>)}
      {filaments.length ? <li>
        <label title={customCopy.option}><input type="radio" name={group} value="custom" checked={custom} onChange={chooseCustom} />
          <span className="product-detail-swatch product-detail-swatch-custom" style={customSwatchStyle} aria-hidden="true" />
          <span className="product-colour-name">{customCopy.option}</span>
        </label>
      </li> : null}
    </ul>
    {custom ? <div className="product-custom-colours">
      <p className="product-custom-label" id={group + '-filaments'}>{customCopy.label}</p>
      <p className="field-hint" id={group + '-filaments-hint'}>{fill(customCopy.hint, { max: MAX_CUSTOM_FILAMENTS })}</p>
      {materials.length > 1 ? <div className="product-material-filter" role="group" aria-label={customCopy.filterLabel}>
        {[null, ...materials].map((value) => <button key={value ?? 'all'} type="button" className="product-material-option"
          aria-pressed={material === value} onClick={() => setMaterial(value)}>{value ?? customCopy.filterAll}</button>)}
      </div> : null}
      {groups.map(({ material: value, items }) => <div className="product-material-group" key={value} role="group" aria-labelledby={group + '-' + value}>
        <p className="product-material-head" id={group + '-' + value}><strong>{value}</strong> <span>{customCopy.materials[value]}</span></p>
        <ul className="product-filaments">
          {items.map((filament) => {
            const on = customFilaments.includes(filament.id);
            return <li key={filament.id}>
              <button type="button" className="product-filament" aria-pressed={on} disabled={!on && full} title={filamentLabel(filament)}
                aria-label={filamentLabel(filament)} onClick={() => toggleFilament(filament.id)}>
                <span className="product-filament-swatch" style={{ background: filament.hex }} aria-hidden="true" />
                <span>{filament.name}</span>
              </button>
            </li>;
          })}
        </ul>
      </div>)}
      <p className="product-filaments-count" aria-live="polite">{fill(customCopy.chosen, { count: customFilaments.length, max: MAX_CUSTOM_FILAMENTS })}</p>
      {!noteOpen && !customNote ? <button ref={noteToggle} type="button" className="product-note-toggle" aria-expanded="false"
        onClick={() => { setNoteOpen(true); requestAnimationFrame(() => note.current?.focus()); }}>{customCopy.addNote}</button>
        : <div className="product-note">
          <div className="product-note-head"><label htmlFor={group + '-note'}>{customCopy.noteLabel}</label>
            <button type="button" className="product-note-remove" onClick={() => { setCustomNote(''); setNoteOpen(false); requestAnimationFrame(() => noteToggle.current?.focus()); }}>{customCopy.removeNote}</button></div>
          <textarea ref={note} id={group + '-note'} rows={2} value={customNote} maxLength={MAX_CUSTOM_NOTE} placeholder={customCopy.notePlaceholder}
            aria-describedby={group + '-note-hint'} onChange={(event) => setCustomNote(event.target.value.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''))} />
          <p className="field-hint" id={group + '-note-hint'}>{fill(customCopy.noteHint, { max: MAX_CUSTOM_NOTE })}</p>
        </div>}
    </div> : null}
    {error ? <p className="product-field-error" id={group + '-error'} role="alert">{error}</p> : null}
  </fieldset>;
}
