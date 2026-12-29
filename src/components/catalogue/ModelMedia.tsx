'use client';

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Dictionary } from '@/i18n/dictionaries';
import { intlLocale, type Locale } from '@/i18n/config';
import type { ModelController, ModelState } from './model-runtime';
import { MODEL_MAX_BYTES } from '@/lib/products/model-limits';

type Copy = Dictionary['store']['card'];
// How long the model takes to fade in over the photo (matches .products-model in products.css).
const FADE_MS = 320;
const savingData = () => Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

// onSelect (the product page): nothing downloads until the visitor picks the 3D (its thumbnail, an
// arrow or a swipe); then it loads at once, unless the visitor asked the browser to save data (a
// button then asks first). Otherwise (cards) the runtime waits for the card to settle in view.
export function ModelMedia({ photo, selected, url, bytes, name, locale, copy, interest, onReady, onUnsupported, onSelect = false }: {
  photo: RefObject<HTMLDivElement | null>; selected: boolean; url: string; bytes: number | null;
  name: string; locale: Locale; copy: Copy; interest: () => void;
  onReady: (ready: boolean) => void; onUnsupported: () => void; onSelect?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const controller = useRef<ModelController | null>(null);
  const currentSelected = useRef(selected);
  const [state, setState] = useState<ModelState>({ phase: 'idle', progress: null, manual: false, explicit: false });
  useEffect(() => {
    currentSelected.current = selected;
    controller.current?.select(selected);
    if (selected && onSelect && !savingData()) controller.current?.open();
  }, [selected, onSelect]);
  useEffect(() => {
    const container = host.current;
    const picture = photo.current;
    if (!container || !picture) return;
    let disposed = false;
    let fade: ReturnType<typeof setTimeout> | undefined;
    void import('./model-runtime').then(({ mountProductModel }) => {
      if (disposed) return;
      controller.current = mountProductModel({
        photo: picture, host: container, url, bytes, name, alt: copy.modelAlt, interest,
        notify(next) {
          if (disposed) return;
          setState(next);
          clearTimeout(fade);
          // The photo underneath stays until the model has faded in over it.
          if (next.phase === 'ready') fade = setTimeout(() => { if (!disposed) onReady(true); }, FADE_MS);
          else onReady(false);
          if (next.phase === 'unsupported') onUnsupported();
        },
      });
      controller.current.select(currentSelected.current);
      if (currentSelected.current && onSelect && !savingData()) controller.current.open();
    }).catch(() => { if (!disposed) onUnsupported(); });
    return () => { disposed = true; clearTimeout(fade); controller.current?.dispose(); controller.current = null; };
  }, [photo, url, bytes, name, copy.modelAlt, interest, onReady, onUnsupported, onSelect]);
  const pending = state.phase === 'queued' || state.phase === 'loading' || state.phase === 'preparing';
  const size = bytes && bytes <= MODEL_MAX_BYTES ? copy.modelSize.replace('{size}',
    new Intl.NumberFormat(intlLocale[locale], { maximumFractionDigits: 1 }).format(bytes / 1_000_000)) : '';
  const message = state.phase === 'queued' ? copy.queuedModel : state.phase === 'preparing' ? copy.preparingModel :
    state.phase === 'loading' ? copy.loadingModel + (state.progress === null ? '' : ' ' + Math.floor(state.progress / 10) * 10 + '%') :
    state.phase === 'error' ? copy.errorModel : state.phase === 'ready' ? copy.readyModel : state.manual ? '' : onSelect ? copy.loadingModel : copy.waitingModel;
  // Unknown size, or the viewer getting the model ready: the bar sweeps instead of standing still.
  const sweeping = state.phase !== 'loading' || state.progress === null;
  return (
    <div hidden={!selected}>
      <div ref={host} />
      <div className="products-model-prompt" hidden={state.phase === 'ready'}>
        <span className="products-media-spinner" aria-hidden="true" hidden={!pending && state.manual} />
        <button className="products-model-open" type="button" aria-label={copy.openModel + ': ' + name + size}
          hidden={pending ? !state.explicit || onSelect : !state.manual} disabled={pending} aria-busy={pending ? 'true' : undefined}
          onClick={() => { interest(); controller.current?.open(); }}>{pending ? copy.loadingModel : copy.openModel + size}</button>
        <div className={'products-model-progress' + (sweeping ? ' is-sweeping' : '')} role="progressbar" aria-label={copy.loadingModel}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={sweeping ? undefined : state.progress ?? undefined} hidden={!pending}>
          <span style={{ transform: `scaleX(${sweeping ? 1 : (state.progress ?? 0) / 100})` }} />
        </div>
        <span className="products-model-message" role="status" aria-live="polite">{message}</span>
      </div>
      <span className="products-status" role="status" aria-live="polite">{state.phase === 'ready' ? copy.readyModel : ''}</span>
    </div>
  );
}
