'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { autoUpdate, flip, offset, shift, useFloating } from '@floating-ui/react-dom';
import { NavigationLink } from '@/components/navigation/NavigationLink';

export type RowMenuItem = { key: string; label: string; name?: string; danger?: boolean; disabled?: boolean } & ({ href: string } | { onSelect: () => void });

// The options of a table row behind one "⋯" button. The list opens in the top layer (a popover),
// so the table's own scrolling never clips it; Floating UI places it against the button. Arrow
// keys move through the options, Escape and a click outside close it.
export function RowMenu({ label, items, busy = false }: { label: string; items: RowMenuItem[]; busy?: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // A press on the button while the list is open already closes it (light dismiss): the click
  // that follows must not open it again.
  const wasOpen = useRef(false);
  // Floating UI keeps the list aligned with the button's right edge, below it, or above when
  // there is no room, and shifts it back inside the screen (8px from every edge).
  const { refs, floatingStyles, update } = useFloating({
    // top/left instead of a transform: the opening animation animates transform.
    placement: 'bottom-end', strategy: 'fixed', transform: false,
    middleware: [offset(6), flip({ padding: 8, crossAxis: 'alignment', fallbackAxisSideDirection: 'end' }), shift({ padding: 8 })],
  });
  // The list stays in the page (the popover shows and hides it), so the position is kept up to
  // date only while it is open, as the Floating UI docs advise.
  useEffect(() => {
    const reference = button.current, floating = menu.current;
    if (!open || !reference || !floating) return;
    return autoUpdate(reference, floating, update);
  }, [open, update]);
  const setButton = (element: HTMLButtonElement | null) => { button.current = element; refs.setReference(element); };
  const setMenu = (element: HTMLDivElement | null) => { menu.current = element; refs.setFloating(element); };
  const entries = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
  function show(focus: 'first' | 'last' = 'first') {
    const list = menu.current;
    if (!list) return;
    list.showPopover();
    void update();
    const all = entries();
    (focus === 'first' ? all[0] : all.at(-1))?.focus();
  }
  function hide(refocus = true) {
    menu.current?.hidePopover();
    if (refocus) button.current?.focus();
  }
  return <>
    <button ref={setButton} type="button" className="row-menu-trigger" aria-label={label} title={label} aria-haspopup="menu" aria-expanded={open}
      aria-controls={id} disabled={busy} aria-busy={busy ? 'true' : undefined}
      onPointerDown={() => { wasOpen.current = open; }}
      onClick={() => { if (wasOpen.current || open) { wasOpen.current = false; hide(false); } else show(); }}
      onKeyDown={(event) => { if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); show(event.key === 'ArrowUp' ? 'last' : 'first'); } }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
    </button>
    <div ref={setMenu} id={id} className="row-menu" role="menu" aria-label={label} popover="auto" style={floatingStyles}
      onToggle={(event) => setOpen((event.nativeEvent as ToggleEvent).newState === 'open')}
      onKeyDown={(event) => {
        const all = entries(), index = all.indexOf(document.activeElement as HTMLElement);
        const to = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: all.length - 1 }[event.key as 'Home'];
        if (to !== undefined) { event.preventDefault(); all[(to + all.length) % all.length]?.focus(); }
        else if (event.key === 'Tab') hide(false);
        else if (event.key === 'Escape') { event.preventDefault(); hide(); }
      }}>
      {items.map((item) => {
        const className = 'row-menu-item' + (item.danger ? ' is-danger' : '');
        if ('href' in item) return <NavigationLink key={item.key} role="menuitem" className={className} href={item.href} aria-label={item.name} tabIndex={-1}>{item.label}</NavigationLink>;
        return <button key={item.key} type="button" role="menuitem" className={className} aria-label={item.name} tabIndex={-1}
          aria-disabled={item.disabled ? 'true' : undefined}
          onClick={() => { if (item.disabled) return; hide(); item.onSelect(); }}>{item.label}</button>;
      })}
    </div>
  </>;
}
