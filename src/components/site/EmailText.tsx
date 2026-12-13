import { Fragment } from 'react';

// An e-mail address that, when it does not fit, wraps after its "@" and before its dots and
// plus signs, never in the middle of a word unless a single part is still too long (the CSS
// keeps overflow-wrap: anywhere for that). React escapes the text; nothing is injected as HTML.
export function EmailText({ value }: { value: string | null | undefined }) {
  if (!value) return null;
  const parts = value.split(/(?<=@)|(?=[.+_-])/);
  return <>{parts.map((part, index) => <Fragment key={index}>{index ? <wbr /> : null}{part}</Fragment>)}</>;
}
