import { NextResponse, type NextRequest } from 'next/server';
import { defaultLocale, isLocale, retiredLocales } from '@/i18n/config';
import { refreshSession } from '@/lib/supabase/proxy';
import { SUPABASE_URL } from '@/lib/env';
import { contentSecurityPolicy, createNonce } from '@/lib/site/csp';

// Routing by language. English has no prefix: /products/ is served by /en/products/ behind the
// scenes, and /en/... is sent to the clean address. /pt/ and /fr/ pass straight through.
// Spanish was retired: /es/... keeps working as a permanent redirect to the English page.
function localeResponse(request: NextRequest, headers: Headers): NextResponse {
  const { pathname } = request.nextUrl;
  const first = pathname.split('/')[1] ?? '';
  if (first === defaultLocale || (retiredLocales as readonly string[]).includes(first)) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice(first.length + 1) || '/';
    return NextResponse.redirect(url, 308);
  }
  if (isLocale(first)) return NextResponse.next({ request: { headers } });
  const url = request.nextUrl.clone();
  url.pathname = `/${defaultLocale}${pathname}`;
  return NextResponse.rewrite(url, { request: { headers } });
}

export async function proxy(request: NextRequest) {
  // The page reads the nonce from the request's own CSP header; the browser enforces the copy
  // on the response.
  const admin = /^\/(?:(?:en|pt|fr)\/)?admin(?:\/|$)/.test(request.nextUrl.pathname);
  const policy = contentSecurityPolicy(createNonce(), SUPABASE_URL, process.env.NODE_ENV === 'development', admin);
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = localeResponse(request, headers);
  response.headers.set('Content-Security-Policy', policy);
  // A response that carries a refreshed session must never be stored by a shared cache.
  if (request.cookies.getAll().some((cookie) => cookie.name.startsWith('sb-'))) {
    await refreshSession(request, response);
    response.headers.set('Cache-Control', 'private, no-store');
  }
  return response;
}

export const config = {
  // Pages only: skip Next internals, API routes and anything with a file extension.
  matcher: ['/((?!api|_next|_vercel|assets|.*\\..*).*)'],
};