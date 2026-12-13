'use client';

import { useEffect, useId, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { autoUpdate, flip, offset, size, useFloating } from '@floating-ui/react-dom';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list' | 'role'> & {
  id: string; value: string; options: string[]; toggleLabel: string; listLabel: string;
  onValueChange: (value: string) => void;
};

const MAX_SHOWN = 60;
// Accents and case do not matter when matching: "montreal" finds "Montréal".
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Towns that start with what was typed come first, then those that contain it.
export function matchCities(options: string[], typed: string): string[] {
  const query = plain(typed.trim());
  if (!query) return options.slice(0, MAX_SHOWN);
  const starts: string[] = [], contains: string[] = [];
  for (const option of options) {
    const name = plain(option);
    if (name.startsWith(query)) starts.push(option);
    else if (name.includes(query)) contains.push(option);
  }
  return [...starts, ...contains].slice(0, MAX_SHOWN);
}

function highlight(option: string, typed: string): ReactNode {
  const query = plain(typed.trim());
  const at = query ? plain(option).indexOf(query) : -1;
  // NFD keeps one base letter per character for these names, so indexes line up.
  if (at < 0 || plain(option).length !== option.length) return option;
  return <>{option.slice(0, at)}<mark>{option.slice(at, at + query.length)}</mark>{option.slice(at + query.length)}</>;
}

// A text field with the province's towns as suggestions, in the site's select look. Any other
// name can still be typed. Follows the ARIA combobox pattern (list autocomplete).
export function CityCombobox({ id, value, options, toggleLabel, listLabel, onValueChange, onFocus, onBlur, onKeyDown, disabled, className, ...input }: Props) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => matchCities(options, value), [options, value]);
  // A single exact match is already chosen: nothing left to suggest.
  const visible = open && shown.length > 0 && !(shown.length === 1 && shown[0] === value) && !disabled;
  const { refs, floatingStyles, update } = useFloating({
    placement: 'bottom-start', strategy: 'fixed', transform: false,
    middleware: [offset(6), flip({ padding: 8 }), size({ padding: 8, apply({ rects, availableHeight, elements }) {
      Object.assign(elements.floating.style, { width: rects.reference.width + 'px', maxHeight: Math.max(160, Math.min(320, availableHeight)) + 'px' });
    } })],
  });
  useEffect(() => {
    const reference = box.current, floating = list.current;
    if (!visible || !reference || !floating) return;
    return autoUpdate(reference, floating, update);
  }, [visible, update]);
  // The highlighted town stays in view while moving with the arrow keys.
  useEffect(() => {
    if (visible && active >= 0) list.current?.querySelector<HTMLElement>('[data-index="' + active + '"]')?.scrollIntoView({ block: 'nearest' });
  }, [visible, active]);

  const setBox = (element: HTMLDivElement | null) => { box.current = element; refs.setReference(element); };
  const setList = (element: HTMLUListElement | null) => { list.current = element; refs.setFloating(element); };
  function pick(option: string) {
    onValueChange(option); setOpen(false); setActive(-1);
    field.current?.focus();
  }
  return <div className={'city-combobox' + (visible ? ' is-open' : '')} ref={setBox}>
    <input {...input} id={id} ref={field} value={value} disabled={disabled} className={className}
      role="combobox" aria-autocomplete="list" aria-expanded={visible} aria-controls={listId}
      aria-activedescendant={visible && active >= 0 ? listId + '-' + active : undefined}
      // The town list replaces the browser's own suggestions, which would cover it.
      autoComplete="off"
      onChange={(event) => { onValueChange(event.target.value); setOpen(true); setActive(-1); }}
      onFocus={(event) => { onFocus?.(event); }}
      onClick={() => setOpen(true)}
      onBlur={(event) => { setOpen(false); setActive(-1); onBlur?.(event); }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          if (!visible) { setOpen(true); setActive(event.key === 'ArrowDown' ? 0 : shown.length - 1); return; }
          setActive((current) => (current + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
        } else if (event.key === 'Enter' && visible && active >= 0) {
          event.preventDefault(); pick(shown[active]);
        } else if (event.key === 'Escape' && visible) {
          event.preventDefault(); setOpen(false); setActive(-1);
        }
        onKeyDown?.(event);
      }} />
    <button type="button" className="city-combobox-toggle" tabIndex={-1} aria-label={toggleLabel} disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => { setOpen(!visible); setActive(-1); field.current?.focus(); }}>
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    <ul id={listId} ref={setList} role="listbox" aria-label={listLabel}
      className="city-combobox-list" hidden={!visible} style={floatingStyles}>
      {visible ? shown.map((option, index) => <li key={option} id={listId + '-' + index} data-index={index} role="option"
        aria-selected={index === active} className={option === value ? 'is-current' : undefined}
        onMouseDown={(event) => event.preventDefault()} onMouseMove={() => setActive(index)} onClick={() => pick(option)}>
        {highlight(option, value)}
      </li>) : null}
    </ul>
  </div>;
}
