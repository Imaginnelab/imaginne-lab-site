'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { Dictionary } from '@/i18n/dictionaries';
import type { CartLineRef } from '@/lib/cart/state';
import { addCartPhoto, removeCartPhoto } from '@/lib/cart/store';
import { MAX_ORDER_PHOTOS } from '@/lib/products/input';
import { ORDER_PHOTO_ACCEPT, ORDER_PHOTO_LIMITS } from '@/lib/checkout/order-photos';
import { orderPhotoLinks, uploadOrderPhoto } from '@/lib/checkout/photo-actions';
import { prepareOrderPhoto } from './prepare-order-photo';

type Copy = Dictionary['store']['checkout']['photos'];
const fill = (text: string, values: Record<string, string | number>) => text.replace(/\{(\w+)\}/g, (match, key: string) => key in values ? String(values[key]) : match);

// The photos of one cart line made from the buyer's photo: a short guide, what was sent, and a
// button to send more. Each photo is redrawn in the browser (see prepareOrderPhoto), sent alone
// and checked by the server; the cart keeps only the stored path.
export function OrderPhotoField({ line, photos, name, copy, disabled, onBusy }: {
  line: CartLineRef; photos: string[]; name: string; copy: Copy; disabled: boolean; onBusy: (busy: boolean) => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const [busy, setBusy] = useState<'preparing' | 'uploading' | null>(null);
  const [error, setError] = useState('');
  // Previews: this browser's own copies for photos sent now, short-lived links for older ones.
  const [local, setLocal] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const [small, setSmall] = useState<Record<string, { width: number; height: number }>>({});
  const owned = useRef(new Set<string>());
  useEffect(() => {
    alive.current = true;
    const urls = owned.current;
    return () => { alive.current = false; urls.forEach((url) => URL.revokeObjectURL(url)); urls.clear(); };
  }, []);
  const missing = photos.filter((path) => !local[path] && !links[path]).join(',');
  useEffect(() => {
    if (!missing) return;
    let disposed = false;
    void orderPhotoLinks(missing.split(',')).then((result) => {
      if (!disposed && result.ok) setLinks((current) => ({ ...current, ...result.urls }));
    }, () => undefined);
    return () => { disposed = true; };
  }, [missing]);

  async function add(files: File[]) {
    if (busy || disabled) return;
    setError('');
    const room = MAX_ORDER_PHOTOS - photos.length;
    if (files.length > room) setError(fill(copy.errors.limit, { max: MAX_ORDER_PHOTOS }));
    onBusy(true);
    try {
      for (const file of files.slice(0, Math.max(0, room))) {
        if (!alive.current) return;
        if (file.size > ORDER_PHOTO_LIMITS.sourceBytes) { setError(fill(copy.errors.tooLarge, { name: file.name })); continue; }
        setBusy('preparing');
        const prepared = await prepareOrderPhoto(file);
        if (!alive.current) return;
        if (!prepared) { setError(fill(copy.errors.invalid, { name: file.name })); continue; }
        setBusy('uploading');
        const form = new FormData();
        form.append('file', prepared.blob, 'photo.jpg');
        const result = await uploadOrderPhoto(form).catch(() => ({ ok: false as const, error: 'unavailable' as const }));
        if (!alive.current) return;
        if (!result.ok) { setError(copy.errors[result.error]); if (result.error !== 'invalid') break; continue; }
        const url = URL.createObjectURL(prepared.blob);
        owned.current.add(url);
        setLocal((current) => ({ ...current, [result.path]: url }));
        if (Math.min(prepared.width, prepared.height) < ORDER_PHOTO_LIMITS.minSide) {
          setSmall((current) => ({ ...current, [result.path]: { width: prepared.width, height: prepared.height } }));
        }
        if (!addCartPhoto(line, result.path)) { setError(fill(copy.errors.limit, { max: MAX_ORDER_PHOTOS })); break; }
      }
    } finally {
      if (alive.current) { setBusy(null); onBusy(false); }
    }
  }

  const full = photos.length >= MAX_ORDER_PHOTOS;
  return <div className="order-photos" role="group" aria-labelledby={id + '-title'}>
    <p className="order-photos-title" id={id + '-title'}>{copy.title}</p>
    <p className="order-photos-help">{fill(copy.description, { max: MAX_ORDER_PHOTOS })}</p>
    <details className="order-photos-guide">
      <summary>{copy.guide.title}</summary>
      <ul>{copy.guide.items.map((item) => <li key={item}>{item}</li>)}</ul>
      <p>{copy.guide.privacy}</p>
    </details>
    {photos.length ? <ul className="order-photos-list">{photos.map((path, index) => <li key={path}>
      {local[path] || links[path]
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={local[path] ?? links[path]} alt={fill(copy.alt, { n: index + 1 })} width={72} height={72} decoding="async" />
        : <span className="order-photos-placeholder" role="img" aria-label={fill(copy.alt, { n: index + 1 })} />}
      <button type="button" className="order-photos-remove" disabled={disabled || !!busy} aria-label={fill(copy.remove, { n: index + 1 }) + ': ' + name}
        onClick={() => { setError(''); removeCartPhoto(line, path); }}>×</button>
    </li>)}</ul> : null}
    {photos.map((path, index) => small[path] ? <p key={path} className="order-photos-warning" role="status">
      {fill(copy.lowResolution, { n: index + 1, width: small[path].width, height: small[path].height })}</p> : null)}
    <p className="order-photos-count" aria-live="polite">{busy === 'preparing' ? copy.preparing : busy === 'uploading' ? copy.uploading
      : photos.length ? fill(copy.sent, { count: photos.length, max: MAX_ORDER_PHOTOS }) : copy.required}</p>
    {!full ? <>
      <input ref={input} className="order-photos-input" id={id + '-file'} tabIndex={-1} aria-hidden="true" type="file" multiple accept={ORDER_PHOTO_ACCEPT} disabled={disabled || !!busy}
        onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void add(files); }} />
      <button type="button" className="btn btn-ghost btn-sm order-photos-add" disabled={disabled || !!busy} aria-busy={busy ? 'true' : undefined}
        aria-describedby={id + '-error'} onClick={() => input.current?.click()}>{copy.add}</button>
    </> : null}
    <p className="order-photos-error" id={id + '-error'} role="alert">{error}</p>
  </div>;
}
