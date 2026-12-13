'use client';

import { useEffect, useRef, useState, type MouseEvent } from 'react';

type Copy = { download: string; downloading: string; downloaded: string; downloadFailed: string };
type Phase = 'idle' | 'loading' | 'done' | 'error';

// The receipt link, in the store colour: the arrow drops into the tray while the PDF is made,
// then turns into a check. Without JavaScript it stays a plain download link.
export function ReceiptDownload({ href, copy }: { href: string; copy: Copy }) {
  const [phase, setPhase] = useState<Phase>('idle');
  const reset = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (reset.current) clearTimeout(reset.current); }, []);

  async function download(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (phase === 'loading') return;
    if (reset.current) clearTimeout(reset.current);
    setPhase('loading');
    try {
      const response = await fetch(href, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok || response.headers.get('content-type') !== 'application/pdf') throw new Error('receipt');
      const name = /filename="([A-Za-z0-9._-]{1,80})"/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? 'receipt.pdf';
      const url = URL.createObjectURL(await response.blob());
      const link = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setPhase('done');
    } catch { setPhase('error'); }
    reset.current = setTimeout(() => setPhase('idle'), 3_000);
  }

  const label = { idle: copy.download, loading: copy.downloading, done: copy.downloaded, error: copy.download }[phase];
  return <div className="order-receipt-wrap">
    <a className={'order-receipt is-' + phase} href={href} download onClick={download} aria-busy={phase === 'loading' || undefined}
      aria-describedby={phase === 'error' ? 'order-receipt-error' : undefined}>
      <span className="order-receipt-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24" focusable="false">
          <path className="order-receipt-tray" d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
          <g className="order-receipt-arrow"><path d="M12 4v11" /><path d="m7.5 10.5 4.5 4.5 4.5-4.5" /></g>
          <path className="order-receipt-check" d="m7 12.5 3.2 3.2L17 9" />
        </svg>
      </span>
      <span className="order-receipt-label">{label}</span>
    </a>
    <p className="order-receipt-status" role="status">{phase === 'done' ? copy.downloaded : ''}</p>
    {phase === 'error' ? <p className="order-receipt-error" id="order-receipt-error" role="alert">{copy.downloadFailed}</p> : null}
  </div>;
}
