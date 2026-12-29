'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dictionary } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/config';
import type { ProductDTO } from '@/lib/products/types';
import { toneKey } from '@/lib/products/colors';
import { photosForTone } from '@/lib/products/options';
import { useProductSelection } from './ProductSelection';
import { ProductPhoto } from '@/components/catalogue/ProductPhoto';
import { ModelMedia } from '@/components/catalogue/ModelMedia';
import { watchMedia } from '@/components/catalogue/media-visibility';
import { ProductZoom, paintedRect } from './ProductZoom';

const noInterest = () => {};
export function ProductGallery({ product, locale, copy, detail }: {
  product: ProductDTO & { photoTones?: string[][] }; locale: Locale; copy: Dictionary['store']['card'];
  detail: Pick<Dictionary['store']['detail'], 'imageError' | 'previous' | 'next' | 'closeZoom'>;
}) {
  const photo = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null);
  // With a 3D model it comes first in the list (index 0), but the page opens on the first photo: the
  // 3D only downloads once the visitor picks it, and shows on its own (no photo under it) until ready.
  const [index, setIndex] = useState(product.modelUrl ? 1 : 0);
  const [hasModel, setHasModel] = useState(Boolean(product.modelUrl));
  const [ready, setReady] = useState(false);
  // With a colour chosen, only the photos linked to it (all of them when none is linked).
  const { selected } = useProductSelection();
  const tone = selected ? toneKey(selected) : null;
  const photos = useMemo(() => photosForTone(product.photos, product.photoTones ?? [], tone), [product.photos, product.photoTones, tone]);
  const [visited, setVisited] = useState(() => new Set(product.photos.slice(0, 1)));
  const offset = hasModel ? 1 : 0;
  // A new colour brings its first photo forward; going back to every photo keeps the view in range.
  const [shownTone, setShownTone] = useState(tone);
  if (shownTone !== tone) {
    setShownTone(tone);
    const narrowed = photos.length < product.photos.length;
    const next = narrowed && photos.length ? offset : Math.min(index, photos.length - 1 + offset);
    setIndex(next);
    if (photos[next - offset]) setVisited((current) => new Set([...current, photos[next - offset]]));
  }
  const modelSelected = hasModel && index === 0;
  // The photo the counter and zoom refer to (none is shown while the 3D is selected).
  const photoIndex = modelSelected ? 0 : index - offset;
  const count = photos.length + offset;
  // The model stays mounted once loaded, so stepping through the photos never throws its download away.
  const modelLive = modelSelected && ready;
  const unsupported = useCallback(() => {
    setHasModel(false);
    setIndex((current) => Math.max(0, current - 1));
  }, []);
  useEffect(() => {
    if (photo.current) return watchMedia(photo.current);
  }, []);
  function show(next: number) {
    const target = (next + count) % count;
    setIndex(target);
    if (target >= offset && photos[target - offset]) setVisited((current) => new Set([...current, photos[target - offset]]));
  }
  const showPhoto = (position: number) => show(position + offset);
  // A click (or Enter) on the photo opens it large in the middle of the screen.
  const [zoom, setZoom] = useState<{ from: DOMRect; size: { width: number; height: number } } | null>(null);
  function shownImage() {
    const src = photos[photoIndex];
    return [...photo.current?.querySelectorAll('img') ?? []].find((image) => image.getAttribute('src') === src && image.complete && image.naturalWidth > 0) ?? null;
  }
  function openZoom() {
    const image = modelSelected ? null : shownImage();
    if (image) setZoom({ from: paintedRect(image), size: { width: image.naturalWidth, height: image.naturalHeight } });
  }
  const closeZoom = useCallback(() => setZoom(null), []);
  return <div className="product-gallery" role="group" aria-label={copy.views}>
    <div className="product-thumbnails">
      {hasModel ? <button type="button" className="product-thumbnail product-thumbnail-model" aria-pressed={modelSelected}
        onClick={() => show(0)} aria-label={copy.openModel}>{copy.modelBadge}</button> : null}
      {photos.map((src, position) => <button key={src} type="button" className="product-thumbnail" aria-pressed={index === position + offset}
        aria-label={`${copy.photo} ${position + 1}: ${product.name}`} onClick={() => showPhoto(position)}
        onPointerEnter={(event) => { if (event.pointerType === 'mouse' && index !== position + offset) showPhoto(position); }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" width={60} height={60} loading="lazy" />
      </button>)}
    </div>
    <div className="product-gallery-main">
      <div ref={photo} className={'products-photo product-detail-photo' + (modelSelected ? ' products-model-active' : '')}
        tabIndex={0} role="group" aria-label={copy.views + ': ' + product.name}
        onPointerDown={(event) => {
          if (modelLive || !event.isPrimary || event.button !== 0) return;
          gesture.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerCancel={() => { gesture.current = null; }}
        onPointerUp={(event) => {
          const start = gesture.current; gesture.current = null;
          if (!start || start.id !== event.pointerId || modelLive) return;
          const dx = event.clientX - start.x, dy = event.clientY - start.y;
          if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.25) show(index + (dx < 0 ? 1 : -1));
          else if (Math.hypot(dx, dy) < 8) openZoom();
        }}
        onDragStart={(event) => { if (!modelLive) event.preventDefault(); }}
        onKeyDown={(event) => {
          // Arrow keys inside the 3D viewer rotate the model rather than changing media.
          if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          if (event.key === 'Enter' && !modelSelected) { event.preventDefault(); openZoom(); return; }
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          show(event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : index + (event.key === 'ArrowRight' ? 1 : -1));
        }}>
        {photos.map((src, position) => visited.has(src) ? <ProductPhoto key={src} src={src} name={product.name}
          priority={src === product.photos[0]} loadingLabel={copy.loadingImage} errorLabel={detail.imageError}
          visible={photoIndex === position && !modelSelected} active={!modelSelected && photoIndex === position} /> : null)}
        {hasModel && product.modelUrl ? <ModelMedia photo={photo} selected={modelSelected} url={product.modelUrl} bytes={product.modelBytes}
          name={product.name} locale={locale} copy={copy} interest={noInterest} onSelect
          onReady={setReady} onUnsupported={unsupported} /> : null}
      </div>
      {count > 1 ? <div className="product-gallery-controls">
        <button type="button" className="products-gallery-arrow" onClick={() => show(index - 1)} aria-label={detail.previous}>←</button>
        <span aria-live="polite">{modelSelected ? copy.modelBadge : `${photoIndex + 1} / ${photos.length}`}</span>
        <button type="button" className="products-gallery-arrow" onClick={() => show(index + 1)} aria-label={detail.next}>→</button>
      </div> : null}
      <p className="products-status" aria-live="polite">{modelSelected ? copy.modelBadge : `${copy.photo} ${photoIndex + 1} / ${photos.length}`}</p>
    </div>
    {zoom ? <ProductZoom photos={photos} index={photoIndex} alt={`${copy.photo} ${photoIndex + 1}: ${product.name}`}
      size={zoom.size} from={zoom.from} onNavigate={showPhoto}
      labels={{ previous: detail.previous, next: detail.next, close: detail.closeZoom, counter: `${photoIndex + 1} / ${photos.length}` }}
      origin={() => { const image = shownImage(); return image ? paintedRect(image) : null; }} onClosed={closeZoom} /> : null}
  </div>;
}
