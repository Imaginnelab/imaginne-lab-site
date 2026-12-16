'use client';

import { useRef, useState } from 'react';
import { ProductZoom } from '@/components/products/ProductZoom';
import type { InboxAttachment } from '@/lib/contact/admin';
import { fill } from '@/lib/admin/client/text';

type Copy = { photos: string; openPhoto: string; previous: string; next: string; close: string };

// The photos sent with a message, as small tiles under its text; a tile opens them full screen
// (arrows, swipe and the arrow keys move between them).
export function MessageAttachments({ items, name, copy }: { items: InboxAttachment[]; name: string; copy: Copy }) {
  const list = useRef<HTMLUListElement>(null);
  const [zoom, setZoom] = useState<{ index: number; from: DOMRect; size: { width: number; height: number } } | null>(null);
  const image = (index: number) => list.current?.querySelectorAll<HTMLImageElement>('img')[index] ?? null;
  if (!items.length) return null;
  return <>
    <ul ref={list} className="inbox-attachments" aria-label={fill(copy.photos, { n: items.length })}>
      {items.map((item, index) => <li key={item.url}>
        <button type="button" aria-label={fill(copy.openPhoto, { n: index + 1, name })} onClick={() => {
          const picture = image(index);
          if (picture) setZoom({ index, from: picture.getBoundingClientRect(), size: { width: picture.naturalWidth || 1200, height: picture.naturalHeight || 900 } });
        }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={item.url} alt="" loading="lazy" referrerPolicy="no-referrer" />
        </button>
      </li>)}
    </ul>
    {zoom ? <ProductZoom photos={items.map((item) => item.url)} index={zoom.index} alt={fill(copy.openPhoto, { n: zoom.index + 1, name })}
      size={zoom.size} from={zoom.from} labels={{ previous: copy.previous, next: copy.next, close: copy.close, counter: `${zoom.index + 1} / ${items.length}` }}
      origin={() => image(zoom.index)?.getBoundingClientRect() ?? null}
      onNavigate={(index) => setZoom((current) => current ? { ...current, index } : current)} onClosed={() => setZoom(null)} /> : null}
  </>;
}
