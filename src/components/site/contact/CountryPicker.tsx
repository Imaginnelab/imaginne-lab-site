'use client';

import { Fragment, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { CountryCode } from 'libphonenumber-js';
import type { PhoneCountry } from '@/lib/contact/phone';

type Copy = { label: string; suggested: string; all: string; search: string; empty: string };

// Searchable text: the name without accents, the code and the calling code, so "bra", "BR",
// "+55" and "55" all find Brazil.
const fold = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

// The phone's country: a button with the flag and the calling code, opening a list with a
// search field and a flag on every country. Keyboard: arrows move, Enter picks, Escape closes.
export function CountryPicker({ countries, suggested, value, onChange, disabled, copy }: {
  countries: PhoneCountry[]; suggested: readonly CountryCode[]; value: CountryCode; onChange: (code: CountryCode) => void; disabled?: boolean; copy: Copy;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const chosen = countries.find((item) => item.code === value);

  // Without a search: the usual countries first, then every country. With one: the matches.
  const items = useMemo(() => {
    const term = fold(query.trim()).replace(/^\+/, '');
    if (!term) {
      const top = suggested.map((code) => countries.find((item) => item.code === code)).filter((item): item is PhoneCountry => !!item);
      return [...top.map((item) => ({ item, group: 'suggested' as const })), ...countries.map((item) => ({ item, group: 'all' as const }))];
    }
    return countries.filter((item) => fold(item.name).includes(term) || item.code.toLowerCase() === term || item.dial.slice(1).startsWith(term))
      .map((item) => ({ item, group: 'all' as const }));
  }, [countries, suggested, query]);

  function show() {
    setQuery('');
    setActive(Math.max(0, suggested.includes(value) ? suggested.indexOf(value) : suggested.length + countries.findIndex((item) => item.code === value)));
    setOpen(true);
  }
  function close(focusButton = true) {
    setOpen(false);
    if (focusButton) button.current?.focus();
  }
  function pick(code: CountryCode) {
    onChange(code);
    close();
  }
  useEffect(() => { if (open) search.current?.focus(); }, [open]);
  // The active row stays in view while moving with the keyboard.
  useEffect(() => {
    if (open) list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  // A click anywhere else closes the list.
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  function keys(event: KeyboardEvent<HTMLInputElement>) {
    const last = items.length - 1;
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(last, index + 1)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(0, index - 1)); }
    else if (event.key === 'Home') { event.preventDefault(); setActive(0); }
    else if (event.key === 'End') { event.preventDefault(); setActive(last); }
    else if (event.key === 'Enter') { event.preventDefault(); const row = items[active]; if (row) pick(row.item.code); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
    else if (event.key === 'Tab') close(false);
  }

  return <div className={'country-picker' + (open ? ' is-open' : '')} ref={root}>
    <button ref={button} type="button" className="country-picker-button" id={id + '-button'} disabled={disabled}
      aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id + '-list' : undefined}
      aria-label={copy.label + (chosen ? ': ' + chosen.name + ' (' + chosen.dial + ')' : '')} data-country={value}
      onClick={() => (open ? close() : show())}
      onKeyDown={(event) => { if (!open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) { event.preventDefault(); show(); } }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- a 1 kB static SVG; the image optimizer adds nothing here. */}
      <img className="country-flag" src={'/flags/' + value + '.svg'} alt="" width={21} height={14} decoding="async" />
      <span aria-hidden="true">{chosen?.dial}</span>
      <svg className="country-picker-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
    </button>
    {open ? <div className="country-picker-panel">
      <div className="country-picker-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></svg>
        <input ref={search} type="search" role="combobox" aria-expanded="true" aria-controls={id + '-list'} aria-autocomplete="list"
          aria-activedescendant={items[active] ? id + '-' + active : undefined} aria-label={copy.search} placeholder={copy.search}
          autoComplete="off" spellCheck={false} value={query}
          onChange={(event) => { setQuery(event.target.value); setActive(0); }} onKeyDown={keys} />
      </div>
      <ul className="country-picker-list" id={id + '-list'} role="listbox" aria-label={copy.label} ref={list}>
        {items.length ? items.map((row, index) => {
          const heading = !query.trim() && (index === 0 || items[index - 1].group !== row.group)
            ? <li className="country-picker-group" role="presentation">{row.group === 'suggested' ? copy.suggested : copy.all}</li> : null;
          return <Fragment key={row.group + row.item.code}>{heading}<li id={id + '-' + index} data-index={index} role="option" aria-selected={row.item.code === value}
            className={'country-picker-option' + (index === active ? ' is-active' : '')}
            onPointerMove={() => setActive(index)} onClick={() => pick(row.item.code)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- see above */}
            <img className="country-flag" src={'/flags/' + row.item.code + '.svg'} alt="" width={21} height={14} loading="lazy" decoding="async" />
            <span className="country-picker-name">{row.item.name}</span>
            <span className="country-picker-dial">{row.item.dial}</span>
          </li></Fragment>;
        }) : <li className="country-picker-empty" role="presentation">{copy.empty}</li>}
      </ul>
    </div> : null}
  </div>;
}
