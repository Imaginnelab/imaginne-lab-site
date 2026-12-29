'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import { QuantityControl } from '@/components/cart/QuantityControl';
import { useCart } from '@/components/cart/CartProvider';
import { cartLineKey } from '@/lib/cart/state';
import { rememberCartCheckout, updateCartQuantity } from '@/lib/cart/store';
import { loadCartProducts } from '@/lib/products/actions';
import type { ProductsResult } from '@/lib/products/types';
import { formatPrice } from '@/lib/products/format';
import { cartColor } from '@/lib/cart/color';
import { prepareCheckoutCart } from '@/lib/checkout/cart';
import { createCheckout } from '@/lib/checkout/actions';
import type { CheckoutError } from '@/lib/checkout/schema';
import { localePath, type Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { ShippingOptions } from './ShippingOptions';
import { CouponField, type AppliedCoupon } from './CouponField';
import { OrderPhotoField } from './OrderPhotoField';
import { swatchStyle } from '@/lib/products/swatch';
import { chosenFilaments } from '@/lib/products/filaments';
import { CustomColours } from '@/components/cart/CustomColours';
import type { ShippingChoice } from '@/lib/shipping/schema';
import type { SavedAddress } from '@/lib/addresses/schema';

type Props = {
  locale: Locale; copy: Dictionary['store']['checkout']; cartCopy: Dictionary['store']['cart'];
  signedIn: boolean; configured: boolean; shippingCents: number; carrierEnabled: boolean; canceled: boolean;
  savedAddresses: SavedAddress[];
};

export function CheckoutReview({ locale, copy, cartCopy, signedIn, configured, shippingCents, carrierEnabled, canceled, savedAddresses }: Props) {
  const { lines } = useCart();
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ key: string; result: ProductsResult } | null>(null);
  const [error, setError] = useState<CheckoutError | null>(null);
  const [pending, startTransition] = useTransition();
  const [shippingSelection, setShippingSelection] = useState<{ key: string; choice: ShippingChoice } | null>(null);
  const [shippingAttempt, setShippingAttempt] = useState(0);
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  // Photos being prepared or sent: payment waits for them.
  const [uploads, setUploads] = useState(0);
  const inFlight = useRef(false);
  const request = useRef<{ snapshot: string; id: string } | null>(null);
  const ids = [...new Set(lines.map((line) => line.id))].join(',');
  const key = locale + ':' + ids + ':' + attempt;
  useEffect(() => {
    if (!ids) return;
    let disposed = false;
    const timeout = setTimeout(() => {
      if (!disposed) { disposed = true; setLoaded({ key, result: { ok: false } }); }
    }, 12_000);
    void loadCartProducts({ locale, ids: ids.split(',') }).then(
      (result) => { clearTimeout(timeout); if (!disposed) setLoaded({ key, result }); },
      () => { clearTimeout(timeout); if (!disposed) setLoaded({ key, result: { ok: false } }); },
    );
    return () => { disposed = true; clearTimeout(timeout); };
  }, [locale, ids, key]);

  const result = loaded?.key === key ? loaded.result : null;
  const products = result?.ok ? result.products : [];
  const cart = prepareCheckoutCart(lines, products, locale);
  const byId = new Map(products.map((product) => [product.id, product]));
  const cartKey = JSON.stringify({ locale, lines, products, shippingAttempt });
  const shipping = shippingSelection?.key === cartKey ? shippingSelection.choice : null;
  const deliveryCents = carrierEnabled ? shipping?.amountCents ?? null : shippingCents;
  const subtotalCents = result?.ok && cart.ok ? cart.subtotalCents : null;
  // A coupon counts only for the subtotal it was checked against; it is asked again on a change.
  const couponReady = !coupon || coupon.subtotalCents === subtotalCents;
  const discountCents = coupon && couponReady ? coupon.discountCents : 0;

  function submit() {
    if (!cart.ok || !signedIn || !configured || (carrierEnabled && !shipping) || !couponReady || uploads > 0 || inFlight.current) return;
    inFlight.current = true;
    setError(null);
    const couponInput = coupon ? { code: coupon.code, discountCents: coupon.discountCents } : undefined;
    const snapshot = JSON.stringify({ locale, lines, subtotalCents: cart.subtotalCents, shipping, coupon: couponInput });
    if (request.current?.snapshot !== snapshot) request.current = { snapshot, id: crypto.randomUUID() };
    const requestId = request.current.id;
    startTransition(async () => {
      try {
        const response = await createCheckout({ locale, lines, subtotalCents: cart.subtotalCents, requestId,
          ...(carrierEnabled && shipping ? { shipping } : {}), ...(couponInput ? { coupon: couponInput } : {}) });
        if (response.ok) { rememberCartCheckout(response.sessionId); window.location.assign(response.url); return; }
        setError(response.error);
        if (['shippingChanged', 'shippingUnavailable', 'shippingRequired'].includes(response.error)) {
          setShippingSelection(null); setShippingAttempt((value) => value + 1);
        }
        if (response.error === 'signIn') router.refresh();
        // The coupon has to be applied again (its discount or validity changed meanwhile).
        if (['couponInvalid', 'couponUsed', 'couponChanged'].includes(response.error)) setCoupon(null);
        if (['priceChanged', 'stock', 'colorUnavailable', 'productUnavailable', 'photosRequired'].includes(response.error)) setAttempt((value) => value + 1);
      } catch { setError('unavailable'); }
      finally { inFlight.current = false; }
    });
  }

  if (!lines.length) return <div className="checkout-empty"><h2>{cartCopy.empty}</h2><p>{cartCopy.emptyDescription}</p>
    <NavigationLink className="btn btn-primary" href={localePath(locale, '/products')}>{cartCopy.startShopping}</NavigationLink></div>;

  return <div className="checkout-grid" aria-busy={pending}>
    <section className="checkout-items" aria-labelledby="checkout-items-title">
      <h2 id="checkout-items-title">{copy.items}</h2>
      {!result ? <p role="status">{cartCopy.loading}</p> : !result.ok ? <div role="alert"><p>{cartCopy.error}</p>
        <button className="btn btn-ghost" type="button" onClick={() => setAttempt((value) => value + 1)}>{cartCopy.retry}</button></div> :
        <ul>{lines.map((line) => {
          const product = byId.get(line.id);
          const custom = product?.customColors && line.filaments?.length ? chosenFilaments(line.filaments, product.filaments) : null;
          const color = product && !line.filaments?.length ? cartColor(product.colors, line.colorId, locale) : null;
          return <li key={cartLineKey(line)} className="checkout-item">
            {product ? <>
              <NavigationLink className="checkout-photo" href={localePath(locale, '/products/' + line.id)} tabIndex={-1} aria-hidden="true">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={product.photos[0]} alt="" width={88} height={88} />
              </NavigationLink>
              <div className="checkout-item-info"><NavigationLink href={localePath(locale, '/products/' + line.id)}>{product.name}</NavigationLink>
                {color ? <p className="checkout-item-color"><span className="cart-color-swatch" style={swatchStyle(color)} aria-hidden="true" />{cartCopy.color}: {color.name}</p>
                  : custom ? <CustomColours className="checkout-item-color" filaments={custom} note={line.note} copy={cartCopy} />
                  : (product.colors.length || line.colorId || line.filaments?.length) ? <p>{cartCopy.chooseColor}</p> : null}
                <p>{product.priceCents === null ? cartCopy.onRequest : formatPrice(product.priceCents * line.quantity, locale)}</p>
                <QuantityControl value={line.quantity} copy={cartCopy} name={product.name} onChange={(quantity) => { setError(null); updateCartQuantity(line, quantity); }} disabled={pending} />
                {product.customerPhoto ? <OrderPhotoField line={line} photos={line.photos ?? []} name={product.name} copy={copy.photos} disabled={pending || !signedIn}
                  onBusy={(busy) => { setError(null); setUploads((count) => Math.max(0, count + (busy ? 1 : -1))); }} /> : null}
              </div>
            </> : <p>{cartCopy.unavailable}</p>}
            <button className="cart-remove" type="button" disabled={pending} onClick={() => { setError(null); updateCartQuantity(line, 0); }}
              aria-label={cartCopy.remove + (product ? ': ' + product.name : '')}>{cartCopy.remove}</button>
          </li>;
        })}</ul>}
      {carrierEnabled ? <ShippingOptions locale={locale} copy={copy.carrier} lines={lines} cartKey={cartKey} savedAddresses={savedAddresses} signedIn={signedIn}
        disabled={pending || !signedIn || !configured || !result?.ok || !cart.ok} choice={shipping}
        onChange={(choice) => { setError(null); setShippingSelection(choice ? { key: cartKey, choice } : null); }} /> : null}
    </section>
    <aside className="checkout-summary" aria-labelledby="checkout-summary-title">
      <h2 id="checkout-summary-title">{copy.summary}</h2>
      <dl><div><dt>{cartCopy.subtotal}</dt><dd>{result?.ok && cart.ok ? formatPrice(cart.subtotalCents, locale) : '—'}</dd></div>
        {coupon && couponReady ? <div className="checkout-discount"><dt>{copy.coupon.discount} <span>{coupon.code}</span></dt><dd>−{formatPrice(coupon.discountCents, locale)}</dd></div> : null}
        <div><dt>{carrierEnabled ? copy.carrier.label : copy.shipping}</dt><dd>{deliveryCents === null ? '—' : formatPrice(deliveryCents, locale)}</dd></div>
        <div className="checkout-total"><dt>{copy.total}</dt><dd>{!result?.ok || !cart.ok ? '—'
          : deliveryCents !== null ? formatPrice(cart.subtotalCents - discountCents + deliveryCents, locale)
          // Before a shipping service is chosen: the items with the discount, shipping still to add.
          : <>{formatPrice(cart.subtotalCents - discountCents, locale)} <small className="checkout-total-note">{copy.plusShipping}</small></>}</dd></div></dl>
      {signedIn && configured ? <CouponField locale={locale} copy={copy.coupon} lines={lines} subtotalCents={subtotalCents} value={coupon}
        onChange={(next) => { setError(null); setCoupon(next); }} disabled={pending} /> : null}
      <p>{carrierEnabled ? copy.carrier.reviewNote : copy.deliveryNote}</p>
      {canceled ? <p role="status">{copy.canceled}</p> : null}
      {!configured ? <p role="status">{copy.errors.configuration}</p> : null}
      {!signedIn ? <p>{copy.signInNote}</p> : null}
      {result?.ok && !cart.ok ? <p role="alert">{copy.errors[cart.error]}</p> : null}
      {error ? <p role="alert">{copy.errors[error]}</p> : null}
      <button className="btn btn-primary" type="button" disabled={pending || uploads > 0 || !signedIn || !configured || !result?.ok || !cart.ok || deliveryCents === null || !couponReady}
        aria-busy={pending || uploads > 0 ? 'true' : undefined} onClick={submit}>
        {pending ? copy.redirecting : copy.pay}
      </button>
      <p className="checkout-secure">{copy.secure}</p>
    </aside>
  </div>;
}
