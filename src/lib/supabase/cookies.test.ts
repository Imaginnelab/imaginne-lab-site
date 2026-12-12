import { describe, expect, it } from 'vitest';
import { sessionCookieOptions } from './cookies';

describe('session cookie options', () => {
  it('marks the session cookies Secure in production', () => {
    expect(sessionCookieOptions('production')).toEqual({ path: '/', sameSite: 'lax', secure: true });
  });
  it('keeps plain http usable in development and tests', () => {
    expect(sessionCookieOptions('development').secure).toBe(false);
    expect(sessionCookieOptions('test').secure).toBe(false);
  });
});
