'use client';
import { useRef, useState, useTransition } from 'react';
import type { AdminDictionary } from '@/i18n/admin-dictionaries';
import type { AdminFilament } from '@/lib/admin/queries';
import { createFilament, updateFilament } from '@/lib/admin/actions';
import { failureMessage } from '@/lib/admin/client/text';
import { FILAMENT_MATERIALS, isFilamentMaterial, MAX_FILAMENT_NAME, type FilamentInput, type FilamentMaterial } from '@/lib/products/filaments';
import { Dialog } from './Dialog';

type Field = 'name_pt' | 'name_en' | 'name_fr' | 'hex' | 'order';
const HEX = /^#[0-9A-F]{6}$/;
const CONTROL = /[\x00-\x1f\x7f]/;

export function FilamentDialog({ source, copy, close, done }: {
  source: AdminFilament | null; copy: AdminDictionary['filaments']; close: () => void; done: (message: string) => void;
}) {
  const [values, setValues] = useState<Record<Field, string>>(() => ({
    name_pt: source?.name_pt ?? '', name_en: source?.name_en ?? '', name_fr: source?.name_fr ?? '',
    hex: source?.hex ?? '#1E6FD9', order: String(source?.sort_order ?? 0),
  }));
  const [active, setActive] = useState(source?.is_active ?? true);
  const [material, setMaterial] = useState<FilamentMaterial>(isFilamentMaterial(source?.material) ? source.material : 'PLA');
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState('');
  const [uncertain, setUncertain] = useState(false);
  const [pending, start] = useTransition();
  const lock = useRef(false), form = useRef<HTMLFormElement>(null);
  const title = source ? copy.editTitle : copy.newTitle;
  const set = (field: Field, value: string) => { setValues((current) => ({ ...current, [field]: value })); setErrors((current) => ({ ...current, [field]: '' })); };
  function validate(): FilamentInput | null {
    const invalid: Partial<Record<Field, string>> = {};
    const name = (field: 'name_pt' | 'name_en' | 'name_fr', required: boolean) => {
      const value = values[field].trim();
      if (!value) { if (required) invalid[field] = copy.required; return value; }
      if (value.length > MAX_FILAMENT_NAME || CONTROL.test(value)) invalid[field] = copy.nameInvalid;
      return value;
    };
    const namePt = name('name_pt', true), nameEn = name('name_en', true), nameFr = name('name_fr', false);
    const hex = values.hex.trim().toUpperCase();
    if (!HEX.test(hex)) invalid.hex = copy.hexInvalid;
    const order = Number(values.order);
    if (!values.order.trim() || !Number.isInteger(order) || order < 0 || order > 9999) invalid.order = copy.orderInvalid;
    if (Object.values(invalid).some(Boolean)) {
      setErrors(invalid); setError(copy.fixErrors);
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return null;
    }
    setErrors({}); setError('');
    return { name_pt: namePt, name_en: nameEn, name_fr: nameFr, hex, material, is_active: active, sort_order: order };
  }
  const text = (field: 'name_pt' | 'name_en' | 'name_fr', label: string, hint: string) => {
    const id = 'filament-' + field;
    return <div className="coupon-wide" key={field}>
      <label htmlFor={id}>{label}</label>
      <input id={id} name={field} type="text" value={values[field]} disabled={pending} required={field !== 'name_fr'} maxLength={MAX_FILAMENT_NAME}
        autoComplete="off" aria-invalid={!!errors[field]} aria-describedby={id + '-hint ' + id + '-error'} onChange={(event) => set(field, event.target.value)} />
      <p className="field-hint" id={id + '-hint'}>{hint}</p><p className="field-error" id={id + '-error'}>{errors[field]}</p>
    </div>;
  };
  const picker = HEX.test(values.hex.trim().toUpperCase()) ? values.hex.trim().toUpperCase() : '#000000';
  return <Dialog id="filament-dialog" title={title} close={close} busy={pending} size="admin-dialog-medium" initialFocus="#filament-name_pt">
    <form ref={form} id="filament-form" method="post" className="product-form" noValidate onSubmit={(event) => {
      event.preventDefault(); if (lock.current || uncertain) return;
      const input = validate(); if (!input) return; lock.current = true;
      start(async () => {
        try {
          const result = source ? await updateFilament(source.id, input) : await createFilament(input);
          if (result.ok) done(source ? copy.saved : copy.created); else setError(failureMessage(result.code, copy));
        } catch { setUncertain(true); setError(copy.uncertain); }
        finally { lock.current = false; }
      });
    }}>
      <div className="admin-dialog-head"><h2 id="filament-dialog-title">{title}</h2><button className="admin-dialog-close" type="button" disabled={pending} aria-label={copy.close} onClick={close}>×</button></div>
      <div className="coupon-grid">
        <fieldset className="coupon-type coupon-wide filament-material"><legend>{copy.material}</legend>
          {FILAMENT_MATERIALS.map((value) => <label className="field-check" key={value}>
            <input type="radio" name="material" value={value} checked={material === value} disabled={pending} onChange={() => setMaterial(value)} />
            <span>{value} <small>{copy.materials[value]}</small></span></label>)}
        </fieldset>
        {text('name_pt', copy.namePt, copy.nameHint)}
        {text('name_en', copy.nameEn, copy.nameHint)}
        {text('name_fr', copy.nameFr, copy.nameFrHint)}
        <div>
          <label htmlFor="filament-hex">{copy.hex}</label>
          <div className="filament-hex-field">
            <input type="color" value={picker} disabled={pending} aria-label={copy.hex} tabIndex={-1} onChange={(event) => set('hex', event.target.value.toUpperCase())} />
            <input id="filament-hex" name="hex" type="text" value={values.hex} disabled={pending} required maxLength={7} autoComplete="off" spellCheck={false}
              aria-invalid={!!errors.hex} aria-describedby="filament-hex-hint filament-hex-error" onChange={(event) => set('hex', event.target.value.toUpperCase())} />
          </div>
          <p className="field-hint" id="filament-hex-hint">{copy.hexHint}</p><p className="field-error" id="filament-hex-error">{errors.hex}</p>
        </div>
        <div>
          <label htmlFor="filament-order">{copy.order}</label>
          <input id="filament-order" name="order" type="number" inputMode="numeric" min={0} max={9999} step={1} value={values.order} disabled={pending}
            aria-invalid={!!errors.order} aria-describedby="filament-order-hint filament-order-error" onChange={(event) => set('order', event.target.value)} />
          <p className="field-hint" id="filament-order-hint">{copy.orderHint}</p><p className="field-error" id="filament-order-error">{errors.order}</p>
        </div>
        <label className="field-check coupon-wide"><input id="filament-active" type="checkbox" checked={active} disabled={pending} onChange={(event) => setActive(event.target.checked)} /><span>{copy.activeLabel}</span></label>
      </div>
      <p className="form-error" role="alert">{error}</p>
      <div className="admin-dialog-actions"><button className="btn btn-ghost btn-sm" type="button" disabled={pending} onClick={close}>{copy.cancel}</button>
        <button id="filament-save" className="btn btn-primary btn-sm" type="submit" disabled={pending || uncertain} aria-busy={pending ? 'true' : undefined}>{pending ? copy.saving : copy.save}</button></div>
    </form>
  </Dialog>;
}
