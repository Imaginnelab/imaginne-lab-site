'use client';

import { useEffect, useRef, useState } from 'react';

// Where an <img> laid out with object-fit: contain actually paints its picture.
export function paintedRect(image: HTMLImageElement) {
  const box = image.getBoundingClientRect();
  const ratio = image.naturalWidth / image.naturalHeight;
  if (!ratio) return box;
  const width = Math.min(box.width, box.height * ratio), height = width / ratio;
  return new DOMRect(box.left + (box.width - width) / 2, box.top + (box.height - height) / 2, width, height);
}

const shade = ['rgba(20, 24, 17, 0)', 'rgba(20, 24, 17, .82)'];
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Moves the picture between where it sits on the page and the middle of the screen.
function travel(picture: HTMLImageElement, from: DOMRect | null, direction: 'in' | 'out') {
  if (!from || reduced()) return null;
  const to = picture.getBoundingClientRect();
  if (!to.width || !to.height) return null;
  const away = `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})`;
  const frames = direction === 'in' ? [away, 'none'] : ['none', away];
  return picture.animate({ transform: frames }, { duration: direction === 'in' ? 420 : 320, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'forwards' });
}

type Labels = { previous: string; next: string; close: string; counter: string };

// The opened photo: it grows from its place on the page to the middle of the screen, and
// shrinks back there when a click lands outside it or Escape is pressed. With more than one
// photo, the arrows, the arrow keys and a horizontal swipe move to the neighbouring photo
// without closing; the gallery behind follows, so closing returns to the photo last seen.
export function ProductZoom({ photos, index, alt, size, from, origin, labels, onNavigate, onClosed }: {
  photos: string[]; index: number; alt: string; size: { width: number; height: number };
  from: DOMRect; origin: () => DOMRect | null; labels: Labels;
  onNavigate: (next: number) => void; onClosed: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const image = useRef<HTMLImageElement>(null);
  const closing = useRef(false);
  const gesture = useRef<{ x: number; y: number; id: number } | null>(null);
  const [first] = useState(index);
  const count = photos.length;
  useEffect(() => {
    const element = dialog.current, picture = image.current;
    if (!element || !picture) return;
    if (!element.open) element.showModal();
    travel(picture, from, 'in');
    element.animate({ backgroundColor: shade }, { duration: 420, easing: 'ease-out' });
  }, [from]);
  function close() {
    const element = dialog.current, picture = image.current;
    if (closing.current || !element || !picture) return;
    closing.current = true;
    const moving = travel(picture, origin(), 'out');
    element.animate({ backgroundColor: [...shade].reverse() }, { duration: 320, easing: 'ease-in', fill: 'forwards' });
    const done = () => { element.close(); onClosed(); };
    if (moving) moving.finished.then(done, done); else done();
  }
  function go(step: number) {
    if (count < 2 || closing.current) return;
    const next = (index + step + count) % count;
    onNavigate(next);
    const picture = image.current;
    if (picture && !reduced()) picture.animate({ opacity: [0.35, 1], transform: [`translateX(${step * 24}px)`, 'none'] }, { duration: 260, easing: 'ease-out' });
  }
  // The first photo keeps the size measured on the page, so the opening animation lands right.
  const known = index === first ? size : undefined;
  return <dialog ref={dialog} className="product-zoom" aria-label={alt}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onKeyDown={(event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); go(1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
    }}
    onPointerDown={(event) => {
      if (!event.isPrimary || event.target !== image.current) return;
      gesture.current = { x: event.clientX, y: event.clientY, id: event.pointerId };
    }}
    onPointerUp={(event) => {
      const start = gesture.current; gesture.current = null;
      if (!start || start.id !== event.pointerId) return;
      const dx = event.clientX - start.x, dy = event.clientY - start.y;
      if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.25) go(dx < 0 ? 1 : -1);
    }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <figure className="product-zoom-stage" onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img ref={image} src={photos[index]} alt={alt} width={known?.width} height={known?.height} draggable={false} />
      {count > 1 ? <figcaption className="product-zoom-counter" aria-live="polite">{labels.counter}</figcaption> : null}
    </figure>
    <button type="button" className="product-zoom-close" aria-label={labels.close} onClick={close}>×</button>
    {count > 1 ? <>
      <button type="button" className="product-zoom-arrow is-previous" aria-label={labels.previous} onClick={() => go(-1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <button type="button" className="product-zoom-arrow is-next" aria-label={labels.next} onClick={() => go(1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </> : null}
  </dialog>;
}
