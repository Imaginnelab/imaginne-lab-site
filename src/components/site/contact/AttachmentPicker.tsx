'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ProductZoom } from '@/components/products/ProductZoom';
import { ATTACHMENT_ACCEPT, ATTACHMENT_LIMITS } from '@/lib/contact/attachments';
import { fill } from '@/lib/admin/client/text';
import { prepareAttachment } from './prepare-attachment';

export type Attachment = { id: string; name: string; status: 'preparing' | 'ready'; blob?: Blob; url?: string };
export type AttachmentCopy = {
  add: string; hint: string; count: string; remove: string; open: string; preparing: string; drop: string;
  previous: string; next: string; close: string;
  errors: { type: string; count: string };
};

// The paperclip under the message: photos chosen (or dropped on the box) are shrunk in the
// browser and listed as small tiles. A tile opens the photo full screen; its × removes it.
export function AttachmentPicker({ items, onChange, disabled, copy, children }: {
  items: Attachment[]; onChange: (update: (current: Attachment[]) => Attachment[]) => void; disabled: boolean;
  copy: AttachmentCopy; children: React.ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const hintId = useId();
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const [zoom, setZoom] = useState<{ index: number; from: DOMRect; size: { width: number; height: number } } | null>(null);
  const ready = items.filter((item) => item.status === 'ready' && item.url);
  const urls = useRef(new Set<string>());

  // Object URLs live as long as their tile; the rest are freed when the form goes away.
  useEffect(() => {
    const owned = urls.current;
    return () => { for (const url of owned) URL.revokeObjectURL(url); owned.clear(); };
  }, []);

  async function add(files: File[]) {
    if (disabled || !files.length) return;
    setNotice('');
    const room = ATTACHMENT_LIMITS.count - items.length;
    if (room <= 0) { setNotice(fill(copy.errors.count, { max: ATTACHMENT_LIMITS.count })); return; }
    if (files.length > room) setNotice(fill(copy.errors.count, { max: ATTACHMENT_LIMITS.count }));
    const chosen = files.slice(0, room).map((file) => ({ file, id: crypto.randomUUID() }));
    onChange((current) => [...current, ...chosen.map(({ file, id }) => ({ id, name: file.name.slice(0, 80), status: 'preparing' as const }))]);
    await Promise.all(chosen.map(async ({ file, id }) => {
      const blob = await prepareAttachment(file);
      if (!blob) {
        setNotice(fill(copy.errors.type, { name: file.name.slice(0, 60) }));
        onChange((current) => current.filter((item) => item.id !== id));
        return;
      }
      const url = URL.createObjectURL(blob);
      urls.current.add(url);
      onChange((current) => current.some((item) => item.id === id)
        ? current.map((item) => item.id === id ? { ...item, status: 'ready', blob, url } : item)
        : (URL.revokeObjectURL(url), urls.current.delete(url), current));
    }));
  }

  function remove(item: Attachment) {
    if (item.url) { URL.revokeObjectURL(item.url); urls.current.delete(item.url); }
    setNotice('');
    onChange((current) => current.filter((entry) => entry.id !== item.id));
    requestAnimationFrame(() => input.current?.closest('.contact-composer')?.querySelector<HTMLElement>('.contact-attach')?.focus());
  }

  const tileImage = (index: number) => list.current?.querySelectorAll<HTMLImageElement>('.contact-attachment img')[index] ?? null;
  function open(index: number) {
    const image = tileImage(index);
    if (!image) return;
    setZoom({ index, from: image.getBoundingClientRect(), size: { width: image.naturalWidth || 1200, height: image.naturalHeight || 900 } });
  }

  return <div className={'contact-composer' + (dragging ? ' is-dragging' : '')}
    onDragOver={(event) => { if (disabled || !event.dataTransfer.types.includes('Files')) return; event.preventDefault(); setDragging(true); }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={(event) => {
      if (disabled || !event.dataTransfer.files.length) return;
      event.preventDefault(); setDragging(false);
      void add([...event.dataTransfer.files]);
    }}>
    {children}
    <div className="contact-composer-bar">
      <button type="button" className="contact-attach" disabled={disabled || items.length >= ATTACHMENT_LIMITS.count}
        aria-describedby={hintId} onClick={() => input.current?.click()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l8.9-8.9a3.7 3.7 0 015.2 5.2l-8.9 8.9a1.8 1.8 0 01-2.6-2.6l8.2-8.2"
          fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span>{copy.add}</span>
      </button>
      <span className="contact-attach-hint" id={hintId}>{items.length ? fill(copy.count, { n: items.length, max: ATTACHMENT_LIMITS.count }) : copy.hint}</span>
      <input ref={input} className="visually-hidden" type="file" accept={ATTACHMENT_ACCEPT} multiple tabIndex={-1} aria-hidden="true"
        onChange={(event) => { const files = [...(event.target.files ?? [])]; event.target.value = ''; void add(files); }} />
    </div>
    {items.length ? <ul ref={list} className="contact-attachments">
      {items.map((item, index) => <li key={item.id} className={'contact-attachment' + (item.status === 'preparing' ? ' is-preparing' : '')}>
        {item.status === 'ready' && item.url ? <>
          <button type="button" className="contact-attachment-open" aria-label={fill(copy.open, { n: index + 1, name: item.name })}
            onClick={() => open(ready.findIndex((entry) => entry.id === item.id))}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={item.url} alt="" />
          </button>
          <button type="button" className="contact-attachment-remove" disabled={disabled} aria-label={fill(copy.remove, { n: index + 1, name: item.name })}
            onClick={() => remove(item)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
          </button>
        </> : <span className="contact-attachment-wait" role="status"><span className="visually-hidden">{copy.preparing}</span></span>}
      </li>)}
    </ul> : null}
    {dragging ? <div className="contact-drop" aria-hidden="true"><span>{copy.drop}</span></div> : null}
    <p className="contact-field-error contact-attach-error" role="status" aria-live="polite">{notice}</p>
    {zoom && ready[zoom.index] ? <ProductZoom photos={ready.map((item) => item.url!)} index={zoom.index}
      alt={fill(copy.open, { n: zoom.index + 1, name: ready[zoom.index].name })} size={zoom.size} from={zoom.from}
      labels={{ previous: copy.previous, next: copy.next, close: copy.close, counter: `${zoom.index + 1} / ${ready.length}` }}
      origin={() => tileImage(zoom.index)?.getBoundingClientRect() ?? null}
      onNavigate={(index) => setZoom((current) => current ? { ...current, index } : current)}
      onClosed={() => setZoom(null)} /> : null}
  </div>;
}
