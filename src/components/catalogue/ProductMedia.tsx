'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { NavigationLink as Link } from '@/components/navigation/NavigationLink';
import type { Dictionary } from '@/i18n/dictionaries';
import { localePath, type Locale } from '@/i18n/config';
import type { ProductDTO } from '@/lib/products/types';
import { ArrowButton } from './ArrowButton';
import { trackView } from './track-view';
import { watchMedia } from './media-visibility';
import { ProductPhoto } from './ProductPhoto';

type Copy = Dictionary['store']['card'];

// A product's photos with their gallery controls; the photo opens the product's details. Used by
// the catalogue card and the home carousel. The 3D model lives only on the product's own page:
// a card just shows a "3D" badge when the product has one.
export function ProductMedia({ product, locale, copy, priority = false, className = '' }: {
  product: ProductDTO; locale: Locale; copy: Copy; priority?: boolean; className?: string;
}) {
  const photo = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [visited, setVisited] = useState(() => new Set([0]));
  const helpId = useId();
  const count = product.photos.length;
  const gallery = count > 1;
  const hasModel = Boolean(product.modelUrl);
  const interest = useCallback(() => trackView(product.id), [product.id]);
  useEffect(() => {
    const element = photo.current;
    if (!element) return;
    return watchMedia(element);
  }, []);
  function show(next: number) {
    if (!count) return;
    const target = (next + count) % count;
    setIndex(target);
    setVisited((current) => new Set([...current, target]));
    interest();
  }
  const label = copy.photos + ': ' + product.name;
  return (
    <div ref={photo} className={'products-photo' + (gallery ? ' products-gallery' : '') + (className ? ' ' + className : '')}
      tabIndex={gallery ? 0 : undefined} role={gallery ? 'group' : undefined} aria-label={gallery ? label : undefined}
      aria-describedby={gallery ? helpId : undefined}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        if (event.key === 'Home') show(0);
        else if (event.key === 'End') show(count - 1);
        else show(index + (event.key === 'ArrowRight' ? 1 : -1));
      }}>
      {product.photos.map((src, position) => visited.has(position) ? (
        <ProductPhoto key={src} src={src} name={product.name} priority={priority && position === 0} loadingLabel={copy.loadingImage}
          visible={index === position} active={index === position} />
      ) : null)}
      <Link className="products-photo-link" href={localePath(locale, '/products/' + product.id)} prefetch={false}
        aria-label={copy.details + ': ' + product.name} />
      {hasModel ? <span className="products-model-badge" aria-hidden="true">{copy.modelBadge}</span> : null}
      {gallery ? <>
        <span className="products-status" id={helpId}>{copy.photoHelp}</span>
        <div className="products-gallery-controls">
          <ArrowButton gallery aria-label={copy.previousPhoto + ': ' + product.name} onClick={() => show(index - 1)} />
          <span className="products-gallery-count" aria-live="polite" aria-atomic="true">{copy.photo} {index + 1} / {count}</span>
          <span className="products-dots" aria-hidden="true">
            {Array.from({ length: count }, (_, dot) => <i key={dot} className={dot === index ? 'is-on' : undefined} />)}
          </span>
          <ArrowButton gallery aria-label={copy.nextPhoto + ': ' + product.name} onClick={() => show(index + 1)} />
        </div>
      </> : null}
    </div>
  );
}
