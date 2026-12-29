import { notFound, redirect } from 'next/navigation';
import { getAdminDictionary } from '@/i18n/admin-dictionaries';
import { isLocale, localePath } from '@/i18n/config';
import { requireAdminPage } from '@/lib/admin/guard';
import { listCoupons, listFilaments, listProducts, maintenanceState, mostViewedProductId } from '@/lib/admin/queries';
import { AdminTabs } from '@/components/admin/AdminTabs';
import { MfaPolicyCard } from '@/components/admin/security/MfaPolicyCard';
import { EmailAlert } from '@/components/admin/EmailAlert';
import '@/styles/mfa.css';
import { adminSectionTabs } from '@/components/admin/AdminSections';
import { AdminSection } from '@/components/admin/sections/AdminSection';
import { AdminPanelLoading } from '@/components/admin/AdminTabs';
import { adminTabName, isAdminSection } from '@/lib/admin/tabs';
import { fill } from '@/lib/admin/client/text';
import { Suspense } from 'react';
import { randomUUID } from 'node:crypto';
import '@/styles/orders.css';
import { ProductsPanel } from '@/components/admin/ProductsPanel';
import { CouponsPanel } from '@/components/admin/CouponsPanel';
import { FilamentsPanel } from '@/components/admin/FilamentsPanel';
import { MaintenanceCard } from '@/components/admin/MaintenanceCard';
import { AdminSessionRefresh } from '@/components/admin/AdminSessionRefresh';
import { EmailText } from '@/components/site/EmailText';

type Props = { params: Promise<{ locale: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

// Up to two letters of the administrator's name for the avatar.
const initials = (name: string) => name.trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join('');

// The instant of this request, read as data: the coupon states of the first paint are computed
// from it on both sides, so server and browser agree.
const requestTime = async () => Date.now();

export default async function AdminPage({ params, searchParams }: Props) {
  const [{ locale }, query] = await Promise.all([params, searchParams]);
  const { lang } = query;
  if (!isLocale(locale)) notFound();
  // Links of the previous site: /admin/?lang=pt is now /pt/admin/.
  if (typeof lang === 'string' && isLocale(lang) && lang !== locale) redirect(localePath(lang, '/admin'));
  // The layout already refuses visitors; a page must not depend on that alone.
  const user = await requireAdminPage(locale);
  const [t, products, coupons, filaments, maintenance, star, now, sections] = await Promise.all([
    getAdminDictionary(locale), listProducts().catch(() => null), listCoupons().catch(() => null), listFilaments().catch(() => null),
    maintenanceState().catch(() => null), mostViewedProductId().catch(() => null), requestTime(), adminSectionTabs(locale),
  ]);
  const m = t.interface;
  // The tab of the address. A tab drawn on the server comes with this page, its list streamed in
  // after the rest; the other server tabs are only drawn when they are opened.
  const tab = adminTabName(query.tab);
  const label = sections.find((item) => item.name === tab)?.label ?? '';
  return (
    <>
      <AdminSessionRefresh />
      {/* The site's own header sits above, the same as on every other page. */}
      <div className="wrap admin-main" data-admin-root>
        <p id="admin-status" role="status" aria-live="polite" />
        <section id="admin-content" aria-labelledby="admin-title">
          <div className="admin-heading">
            <h1 className="heading" id="admin-title">{t.pageHeading}</h1>
          </div>
          <p id="admin-welcome" className="lede">{m.welcome}</p>
          <Suspense fallback={null}><EmailAlert locale={locale} copy={t.security.emailAlert} /></Suspense>
          <div className="admin-grid">
            <article className="admin-card admin-account" aria-labelledby="profile-heading">
              <span className="admin-avatar" aria-hidden="true">{initials(user.fullName || user.email || "")}</span>
              <div className="admin-account-text">
                <h2 id="profile-heading" className="visually-hidden">{m.profile}</h2>
                <p id="admin-name" className="admin-account-name">{user.fullName}</p>
                <p id="admin-email" className="admin-account-email"><EmailText value={user.email} /></p>
                <p className="admin-role-badge" id="admin-role">
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 2.8 4.5 5.6v5.6c0 4.7 3.1 8.6 7.5 10 4.4-1.4 7.5-5.3 7.5-10V5.6z" /><path d="m8.8 12 2.2 2.2 4.2-4.4" /></svg>
                  {m.role}</p>
              </div>
            </article>
            <MaintenanceCard initial={maintenance} copy={{
              maintenance: m.maintenance, maintenanceHelp: m.maintenanceHelp, maintenanceOn: m.maintenanceOn, maintenanceOff: m.maintenanceOff,
              maintenanceChecking: m.maintenanceChecking, maintenanceSaving: m.maintenanceSaving, maintenanceLoadError: m.maintenanceLoadError,
              maintenanceSaveError: m.maintenanceSaveError, maintenanceForbidden: m.maintenanceForbidden, maintenanceRetry: m.maintenanceRetry,
              maintenanceConfirmTitle: m.maintenanceConfirmTitle, maintenanceConfirmText: m.maintenanceConfirmText, maintenanceConfirmYes: m.maintenanceConfirmYes, maintenanceCancel: m.maintenanceCancel,
            }} />
          </div>
          <MfaPolicyCard key={String(user.mfaRequired) + user.mfa} required={user.mfaRequired} verified={user.mfa} copy={t.security} mfaCopy={t.mfa} />
          <AdminTabs locale={locale} copy={{ tabs: m.tabs, tabProducts: m.tabProducts, tabCoupons: m.tabCoupons, tabFilaments: m.tabFilaments, tabCount: m.tabCount,
            tabLoading: m.tabLoading, tabFailed: m.tabFailed, tabRetry: m.tabRetry }} initial={tab} sections={sections} drawing={randomUUID()}
            section={isAdminSection(tab) ? { name: tab, node: <Suspense fallback={<AdminPanelLoading label={fill(m.tabLoading, { label })} />}>
              <AdminSection locale={locale} tab={tab} query={query} /></Suspense> } : null}
            initialCounts={{ products: products?.total ?? null, coupons: coupons?.total ?? null, filaments: filaments?.total ?? null }}
            products={<ProductsPanel locale={locale} copy={t.products} pager={t.pager} menuLabel={m.rowActions} initial={products} mostViewedId={star} />}
            coupons={<CouponsPanel locale={locale} copy={t.coupons} pager={t.pager} menuLabel={m.rowActions} initial={coupons} initialNow={now} />}
            filaments={<FilamentsPanel locale={locale} copy={t.filaments} pager={t.pager} menuLabel={m.rowActions} initial={filaments} />} />
        </section>
      </div>
    </>
  );
}
