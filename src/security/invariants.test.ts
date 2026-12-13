import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, test } from 'vitest';

// Repository-wide security invariants (audit 2026-12-12). Each test names the SEC items it
// keeps true; a change that breaks one fails CI with the file and line that broke it.
const ROOT = join(__dirname, '..', '..');
const posix = (path: string) => relative(ROOT, path).split(sep).join('/');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

const sources = walk(join(ROOT, 'src')).filter((path) => /\.(ts|tsx)$/.test(path) && !/\.test\.ts$/.test(path) && !posix(path).startsWith('src/test/'));
const read = (path: string) => readFileSync(path, 'utf8');
const code = new Map(sources.map((path) => [posix(path), read(path)]));
// Comments say a lot about what the code avoids; checks look only at code.
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const hits = (pattern: RegExp, allowed: string[] = []) => [...code].flatMap(([file, text]) => stripComments(text).split('\n')
  .map((line, index) => (pattern.test(line) && !allowed.includes(file) ? `${file}:${index + 1}: ${line.trim()}` : null)).filter(Boolean));
const isClient = (text: string) => /^\s*['"]use client['"]/.test(text);
const isServerAction = (text: string) => /^\s*['"]use server['"]/.test(text);

describe('injection and markup (SEC-029, SEC-030, SEC-031, SEC-080)', () => {
  test('HTML is only injected for JSON-LD, which escapes "<"', () => {
    expect(hits(/dangerouslySetInnerHTML/).every((hit) => /type="application\/ld\+json" dangerouslySetInnerHTML=\{\{ __html: organizationJsonLd\(/.test(hit!))).toBe(true);
    expect(code.get('src/lib/site/metadata.ts')).toContain(".replace(/</g, '\\\\u003c')");
  });
  test('no innerHTML, outerHTML, insertAdjacentHTML or document.write', () => {
    expect(hits(/\b(innerHTML|outerHTML|insertAdjacentHTML|document\.write)\b/)).toEqual([]);
  });
  test('no globals looked up by element id (window[...] / document.all / named access)', () => {
    expect(hits(/\bwindow\[|document\.all\b|\bwindow\.[a-z]+[A-Z]\w*Element\b/)).toEqual([]);
  });
});

describe('code execution (SEC-028, SEC-034, SEC-035, SEC-041)', () => {
  test('no eval, Function constructor, child processes or vm', () => {
    expect(hits(/\beval\s*\(|new Function\s*\(|\bFunction\s*\(\s*['"`]|child_process|node:vm|\bexecSync\b|\bspawn\s*\(/)).toEqual([]);
  });
  test('Zod never compiles parsers with new Function (jitless)', () => {
    expect(code.get('src/lib/zod.ts')).toContain('z.config({ jitless: true })');
    expect(hits(/from ['"]zod['"]/, ['src/lib/zod.ts'])).toEqual([]);
  });
  test('no deep merge or prototype keys written from outside data', () => {
    expect(hits(/__proto__|\bprototype\s*\[|lodash|deepmerge|merge\(/)).toEqual([]);
  });
});

describe('browser surface (SEC-074, SEC-083, SEC-084, SEC-085, SEC-088)', () => {
  test('no cross-window messaging', () => {
    expect(hits(/postMessage|addEventListener\(\s*['"]message['"]/)).toEqual([]);
  });
  test('Web Storage holds only theme, cart ids, purchase marks and UI flags', () => {
    const keys = hits(/(localStorage|sessionStorage)\.setItem\(/).map((hit) => hit!.replace(/^.*?setItem\(\s*/, '').split(',')[0]);
    for (const key of keys) expect(key).toMatch(/^('imaginne-(intro-seen|theme|transition|nav-scrolled:' \+ location\.pathname)'?|CART_KEY|purchaseKey\((purchase\.)?id\)|key)$/);
  });
  test('client components never read server secrets or import server-only modules', () => {
    const secretModules = [...code].filter(([, text]) => /import 'server-only'/.test(text)).map(([file]) => file.replace(/^src\//, '@/').replace(/\.tsx?$/, ''));
    for (const [file, text] of code) {
      if (!isClient(text)) continue;
      expect(text, file).not.toMatch(/process\.env\.(?!NEXT_PUBLIC_)/);
      // Type-only imports are erased at build time; a value import would put the module in the bundle.
      for (const secretModule of secretModules) expect(text, file + ' imports ' + secretModule).not.toMatch(new RegExp(`^import (?!type )[^\\n]*from ['"]${secretModule.replace(/[/.]/g, '\\$&')}['"]`, 'm'));
    }
  });
  test('only the Supabase address and publishable key are public variables', () => {
    const names = new Set([...code.values()].flatMap((text) => text.match(/NEXT_PUBLIC_[A-Z_]+/g) ?? []));
    expect([...names].sort()).toEqual(['NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'NEXT_PUBLIC_SUPABASE_URL']);
  });
  test('modules reading secrets are server-only (or server entry points)', () => {
    const secret = /process\.env\.(STRIPE_SECRET_KEY|STRIPE_WEBHOOK_SECRET|CONTACT_SUBMIT_TOKEN|CONTACT_HASH_SALT|CANADA_POST_API_SECRET|CANADA_POST_API_KEY|CURSOR_SECRET)\b/;
    for (const [file, text] of code) {
      if (!secret.test(text)) continue;
      expect(isClient(text), file).toBe(false);
      expect(/import 'server-only'/.test(text) || isServerAction(text) || /^src\/app\/.*\/route\.ts$/.test(file), file).toBe(true);
    }
  });
});

describe('server actions validate their input (SEC-046, SEC-075, SEC-121)', () => {
  const actions = [...code].filter(([, text]) => isServerAction(text));
  test('there are server actions to check', () => { expect(actions.length).toBeGreaterThanOrEqual(10); });
  test('every exported action is a function taking only unknown or FormData', () => {
    for (const [file, text] of actions) {
      expect(text, file).not.toMatch(/^export (const|let|default)/m);
      for (const [, params] of text.matchAll(/^export async function \w+\(([^)]*)\)/gm)) {
        for (const param of params.split(',').map((item) => item.trim()).filter(Boolean)) expect(param, file).toMatch(/^\w+: (unknown|FormData)$/);
      }
    }
  });
  test('each action with input parses it with a schema before anything else', () => {
    for (const [file, text] of actions) {
      for (const match of text.matchAll(/^export async function (\w+)\(([^)]+)\)[^{]*\{([\s\S]*?)^\}/gm)) {
        const delegate = match[3].match(/^\s*return (get\w+)\(input\);\s*$/);
        // A one-line action may hand its input to a reader that parses it first.
        const body = delegate ? [...code.values()].find((text) => text.includes(`export async function ${delegate[1]}(input: unknown)`))!
          .split(`export async function ${delegate[1]}(input: unknown)`)[1].slice(0, 200) : match[3];
        expect(body, file + ' ' + match[1]).toMatch(/\.(safeParse|parse)\(|Schema\b|parse\w*\(/);
      }
    }
  });
});

describe('redirects and outbound requests (SEC-033, SEC-079, SEC-104, SEC-107)', () => {
  test('redirect targets are built by localePath, never from request data', () => {
    for (const hit of hits(/\bredirect\(/)) expect(hit).toMatch(/redirect\(((user\?\.isAdmin|\w+) \? )?(localePath\(|new URL\(|url(, 30[178])?\)|target\)|destination\))/);
    expect(hits(/searchParams\.get\(['"](next|returnTo|redirect|url|to|callback)['"]\)/)).toEqual([]);
  });
  test('the server fetches only fixed hosts', () => {
    expect(hits(/\bfetch\(/).map((hit) => hit!.split(':')[0]).sort()).toEqual([
      'src/components/catalogue/model-runtime.ts', 'src/components/orders/ReceiptDownload.tsx', 'src/lib/admin/client/storage.ts', 'src/lib/admin/storage.ts', 'src/lib/admin/storage.ts',
      'src/lib/email/send.ts', 'src/lib/shipping/canada-post.ts', 'src/lib/shipping/canada-post.ts']);
    // Order e-mails go only to the Resend API (or the isolated test backend).
    expect(code.get('src/lib/email/send.ts')).toContain("const API_URL = 'https://api.resend.com/emails';");
    expect(code.get('src/lib/email/send.ts')).toContain("isolatedCheckoutBackend() ? 'http://127.0.0.1:4312/resend/emails' : API_URL");
    expect(code.get('src/lib/auth/pwned.ts')).toContain("const RANGE_URL = 'https://api.pwnedpasswords.com/range/';");
    // The receipt button fetches only the site's own receipt route, a relative same-origin path.
    expect(code.get('src/components/orders/OrderDetails.tsx')).toContain("<ReceiptDownload href={'/api/orders/' + order.id + '/receipt/?locale=' + locale}");
    expect(code.get('src/components/orders/ReceiptDownload.tsx')).toContain("fetch(href, { credentials: 'same-origin', cache: 'no-store' })");
  });
  test('query strings are read one value at a time', () => {
    expect(hits(/searchParams\.getAll\(/)).toEqual([]);
  });
});

describe('logs and errors (SEC-063, SEC-124, SEC-125)', () => {
  test('application code writes nothing to the console', () => {
    expect(hits(/\bconsole\.(log|error|warn|info|debug|trace)\(/)).toEqual([]);
  });
  test('secrets are compared by the database or the SDK, never with === in code', () => {
    expect(hits(/(TOKEN|SECRET|SALT)[\w.]*\s*[!=]==|[!=]==\s*process\.env\.\w*(TOKEN|SECRET|SALT)/)).toEqual([]);
  });
});

describe('headers and build (SEC-065, SEC-078, SEC-081, SEC-082, SEC-087)', () => {
  const config = read(join(ROOT, 'next.config.ts'));
  test('every response carries the baseline security headers', () => {
    for (const header of ["'X-Content-Type-Options', value: 'nosniff'", "'X-Frame-Options', value: 'DENY'", "'Referrer-Policy', value: 'strict-origin-when-cross-origin'",
      "frame-ancestors 'none'", "source: '/:path*', headers: securityHeaders", 'poweredByHeader: false']) expect(config).toContain(header);
  });
  test('no browser source maps in production', () => {
    expect(config).not.toMatch(/productionBrowserSourceMaps:\s*true/);
  });
  test('the page CSP allows scripts only from this site with a nonce', () => {
    const csp = code.get('src/lib/site/csp.ts')!;
    expect(csp).toMatch(/script-src 'self' 'nonce-\$\{nonce\}'/);
    expect(csp).not.toMatch(/script-src[^`]*https?:/);
    for (const directive of ["frame-ancestors 'none'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-src 'none'"]) expect(csp).toContain(directive);
  });
});

describe('repository and supply chain (SEC-059, SEC-086, SEC-117, SEC-118, SEC-119, SEC-131)', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  test('no environment file is committed and .env* stays ignored', () => {
    expect(tracked.filter((file) => /(^|\/)\.env(\.|$)/.test(file) && !file.endsWith('.env.example'))).toEqual([]);
    expect(read(join(ROOT, '.gitignore'))).toMatch(/^\.env\*$/m);
  });
  test('no live keys or private keys in tracked text files', () => {
    const text = tracked.filter((file) => /\.(ts|tsx|js|mjs|json|md|yml|yaml|sql|css|html)$/.test(file) && existsSync(join(ROOT, file)) && file !== 'package-lock.json');
    const found = text.flatMap((file) => (read(join(ROOT, file)).match(/\b(sk_live_[0-9A-Za-z]{10,}|rk_live_[0-9A-Za-z]{10,}|whsec_[0-9A-Za-z]{20,}|sb_secret_[0-9A-Za-z_-]{10,}|-----BEGIN (RSA |EC )?PRIVATE KEY-----|eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.eyJ[^"'\s]*service_role)/g) ?? []).map((key) => file + ': ' + key.slice(0, 12)));
    expect(found.filter((hit) => !/: (sk|rk)_live_plac/.test(hit))).toEqual([]);
  });
  test('every dependency comes from the public npm registry with an integrity hash', () => {
    const lock = JSON.parse(read(join(ROOT, 'package-lock.json'))) as { packages: Record<string, { resolved?: string; integrity?: string; link?: boolean }> };
    const bad = Object.entries(lock.packages).filter(([path, item]) => path && !item.link
      && (!item.resolved?.startsWith('https://registry.npmjs.org/') || !/^sha512-/.test(item.integrity ?? '')));
    expect(bad.map(([path]) => path)).toEqual([]);
    expect(existsSync(join(ROOT, '.npmrc')) ? read(join(ROOT, '.npmrc')) : '').not.toMatch(/registry\s*=/);
  });
  test('workflows: least privilege, actions pinned by commit, no pull_request_target', () => {
    const dir = join(ROOT, '.github', 'workflows');
    for (const name of readdirSync(dir)) {
      const workflow = read(join(dir, name));
      expect(workflow, name).not.toMatch(/pull_request_target|workflow_run/);
      expect(workflow, name).toMatch(/^permissions:\n(\s+[a-z-]+: (read|none)\n)+/m);
      for (const [, ref] of workflow.matchAll(/uses:\s*([^\s#]+)/g)) expect(ref, name).toMatch(/@[0-9a-f]{40}$/);
      expect(workflow, name).not.toMatch(/\$\{\{\s*github\.event\.(pull_request|issue|comment)\.(title|body|head\.ref)/);
      // Secrets reach only the deploy, which runs after a merge into main.
      if (/secrets\./.test(workflow)) expect(workflow, name).toMatch(/on:\n\s+push:\n\s+branches: \[main\]/);
    }
  });
});

describe('database functions (SEC-027, SEC-114)', () => {
  const migrations = readdirSync(join(ROOT, 'supabase', 'migrations')).map((name) => [name, read(join(ROOT, 'supabase', 'migrations', name))] as const);
  test('no dynamic SQL inside database functions; one-off DDL quotes identifiers', () => {
    for (const [name, sql] of migrations) {
      for (const fn of sql.split(/create (?:or replace )?function/i).slice(1)) expect(fn.split('$$')[1] ?? '', name).not.toMatch(/\bexecute\b/i);
      for (const [statement] of sql.matchAll(/execute format\([^;]*;/gi)) expect(statement, name).not.toMatch(/%s/);
    }
  });
  test('every security definer function pins its search_path', () => {
    for (const [name, sql] of migrations) {
      for (const fn of sql.split(/create (?:or replace )?function/i).slice(1)) {
        const header = fn.slice(0, fn.search(/\bas \$\$|\$\$/));
        if (/security definer/i.test(header)) expect(header, name + ': ' + fn.slice(0, 60)).toMatch(/set search_path\s*=\s*''|set search_path\s*=\s*(public|pg_catalog)/i);
      }
    }
  });
});
