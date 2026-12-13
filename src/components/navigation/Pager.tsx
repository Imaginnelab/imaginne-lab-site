import { NavigationLink } from './NavigationLink';

// Every list in the site shows twenty items a page. This is the bar under it: the previous and
// next pages and where the reader is. A step is a link on server pages and a button in client
// lists; a step that does not exist stays in place, disabled, so the bar never jumps.
export type PagerCopy = { label: string; previous: string; next: string; page: string; pageOf: string; range: string };
type Step = { href: string } | { onClick: () => void } | null;

const fill = (text: string, values: Record<string, number | string>) => text.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));

function Arrow({ back }: { back?: boolean }) {
  return <svg className="pager-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d={back ? 'm14.5 6-6 6 6 6' : 'm9.5 6 6 6-6 6'} /></svg>;
}

function StepControl({ step, back, label, busy }: { step: Step; back?: boolean; label: string; busy?: boolean }) {
  const content = back ? <><Arrow back /><span>{label}</span></> : <><span>{label}</span><Arrow /></>;
  const className = 'pager-step' + (back ? ' is-previous' : ' is-next');
  if (step && 'href' in step) return <NavigationLink className={className} href={step.href} rel={back ? 'prev' : 'next'}>{content}</NavigationLink>;
  if (step) return <button className={className} type="button" disabled={busy} aria-busy={busy ? 'true' : undefined} onClick={step.onClick}>{content}</button>;
  return <span className={className + ' is-disabled'} aria-disabled="true">{content}</span>;
}

export function Pager({ copy, page, pages, total, size = 20, previous, next, busy, className }: {
  copy: PagerCopy; page: number; pages?: number; total?: number; size?: number;
  previous: Step; next: Step; busy?: boolean; className?: string;
}) {
  // A single page has nothing to move to: no bar at all.
  if (!previous && !next) return null;
  const where = pages ? fill(copy.pageOf, { n: page, total: pages }) : fill(copy.page, { n: page });
  const range = total ? fill(copy.range, { from: (page - 1) * size + 1, to: Math.min(total, page * size), total }) : '';
  return <nav className={'pager' + (className ? ' ' + className : '')} aria-label={copy.label}>
    <StepControl step={previous} back label={copy.previous} busy={busy} />
    <p className="pager-where"><strong>{where}</strong>{range ? <span>{range}</span> : null}</p>
    <StepControl step={next} label={copy.next} busy={busy} />
  </nav>;
}
