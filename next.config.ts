import type { NextConfig } from 'next';

// Defence in depth for every response (audit 2026-10-07, SEC-005). The script-src part of the
// CSP is still open: it needs nonces, which are tracked as a follow-up to the migration.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
];

const nextConfig: NextConfig = {
  // Browser tests use a separate build directory and synthetic backend, alongside local development.
  distDir: process.env.IMAGINNE_STORE_TEST === '1' ? '.next-store' : '.next',
  typescript: { tsconfigPath: process.env.IMAGINNE_STORE_TEST === '1' ? 'tsconfig.store.json' : 'tsconfig.json' },
  // Same URLs as the previous site: /, /pt/, /fr/ (/es/ redirects), /products/, /admin/.
  trailingSlash: true,
  serverExternalPackages: ['pdfkit', 'fontkit'],
  outputFileTracingIncludes: { '/api/orders/*/receipt': ['./public/assets/fonts/outfit-variable.woff2'] },
  // Contact messages carry up to four photos (1 MB each after the browser shrinks them; the
  // action checks each one). Vercel's own request limit is 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: '4.5mb' } },
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/assets/fonts/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
      { source: '/assets/:kind(img|3d)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, stale-while-revalidate=2592000' }] },
    ];
  },
};

export default nextConfig;
