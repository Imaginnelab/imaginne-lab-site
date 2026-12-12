// Content Security Policy for every page (audit SEC-005 follow-up, 2026-12-12). A fresh nonce
// per request lets Next.js mark its own inline scripts; anything injected into the HTML without
// that nonce does not run. Scripts otherwise come only from this site. The browser talks to
// Supabase (session refresh, storage, 3D models); Stripe and Instagram are plain navigations.

export function createNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

// allowEval: the admin's in-browser 3D optimiser (gltf-transform → ndarray) compiles code with
// Function(); only the admin pages, which require an administrator, get 'unsafe-eval'.
export function contentSecurityPolicy(nonce: string, supabaseUrl: string, development = false, allowEval = false): string {
  const supabase = new URL(supabaseUrl).origin;
  return [
    "default-src 'self'",
    // React needs eval only for its development build.
    `script-src 'self' 'nonce-${nonce}' 'wasm-unsafe-eval'${development || allowEval ? " 'unsafe-eval'" : ''}`,
    // style attributes set by React and the 3D viewer cannot carry a nonce.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabase}`,
    `media-src 'self' blob: ${supabase}`,
    `connect-src 'self' blob: data: ${supabase}${development ? ' ws:' : ''}`,
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(development || !supabase.startsWith('https:') ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}
