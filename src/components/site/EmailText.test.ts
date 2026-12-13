import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';
import { EmailText } from './EmailText';

const html = (value: string | null) => renderToStaticMarkup(createElement(EmailText, { value }));

test('an e-mail may wrap after the @ and before dots, and stays escaped text', () => {
  expect(html('guilherme_farinela@hotmail.com')).toBe('guilherme<wbr/>_farinela@<wbr/>hotmail<wbr/>.com');
  expect(html('<b>x</b>@a.co')).toBe('&lt;b&gt;x&lt;/b&gt;@<wbr/>a<wbr/>.co');
  expect(html(null)).toBe('');
});
