'use client';

import { useEffect, useRef, useState } from 'react';
import { EmailText } from '@/components/site/EmailText';

// One line of text cut with "…" when it does not fit. Only then does it show the whole text in a
// small bubble, on hover or focus (a tap on a phone). Screen readers read the whole text from the
// line itself, so the bubble is hidden from them.
export function ClippedText({ text, className, email = false }: { text: string; className: string; email?: boolean }) {
  const line = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const element = line.current;
    if (!element) return;
    const measure = () => setClipped(element.scrollWidth > element.clientWidth + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text]);
  return <span className={'clipped ' + className} data-clipped={clipped || undefined} tabIndex={clipped ? 0 : undefined}>
    <span ref={line} className="clipped-line">{text}</span>
    {clipped ? <span className="clipped-full" aria-hidden="true">{email ? <EmailText value={text} /> : text}</span> : null}
  </span>;
}
