import { isLocale } from '@/i18n/config';
import { getOrderDictionary } from '@/i18n/order-dictionaries';
import { getMyOrderReceipt } from '@/lib/orders/queries';
import { createReceiptPdf } from '@/lib/orders/receipt';
import { siteOpen } from '@/lib/dal';

export const runtime = 'nodejs';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex, nofollow' };

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const locale = new URL(request.url).searchParams.get('locale') ?? 'en';
  if (!isLocale(locale)) return new Response(null, { status: 400, headers });
  const { id } = await context.params;
  // Closed under maintenance like the order pages that link here.
  if (!(await siteOpen())) return new Response(null, { status: 503, headers: { ...headers, 'Retry-After': '600' } });
  const result = await getMyOrderReceipt(id);
  if (!result.ok) {
    const status = result.error === 'signIn' ? 401 : result.error === 'notFound' ? 404 : 503;
    return new Response(null, { status, headers });
  }
  try {
    const copy = await getOrderDictionary(locale);
    const pdf = await createReceiptPdf(result.order, locale, copy.receipt);
    return new Response(new Uint8Array(pdf), { headers: { ...headers,
      'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="receipt-IMG-' + result.order.number + '.pdf"',
    } });
  } catch { return new Response(null, { status: 503, headers }); }
}
