import { expect, test } from 'vitest';
import { totp } from '../../tests-e2e/totp';

// RFC 6238 appendix B vectors (SHA-1, secret "12345678901234567890", 8 digits there; the last 6 here).
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
test('the e2e authenticator matches the RFC 6238 test vectors', () => {
  expect(totp(SECRET, 59_000)).toBe('287082');
  expect(totp(SECRET, 1_111_111_109_000)).toBe('081804');
  expect(totp(SECRET, 1_234_567_890_000)).toBe('005924');
  expect(totp(SECRET, 20_000_000_000_000)).toBe('353130');
});
