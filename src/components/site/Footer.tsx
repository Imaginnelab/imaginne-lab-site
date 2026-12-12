import { CONTACT_EMAIL, INSTAGRAM_URL } from '@/lib/contact/schema';
import { NavigationLink } from '@/components/navigation/NavigationLink';
import { SectionLink } from '@/components/navigation/SectionLink';
import type { Locale } from '@/i18n/config';
import { localePath } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';

type Props = { locale: Locale; anchors: Dictionary['anchors']; copy: Dictionary['site']['footer']  };

export function Footer({ locale, anchors, copy }: Props) {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <div className="footer-grid">
          <div className="footer-brand">
            <SectionLink className="brand" href={localePath(locale)}>
              <img src="/assets/img/logo-icon.svg" alt={copy.alt001} />
              <span>
                {copy.text001}
              </span>
            </SectionLink>
            <p>
              {copy.text002}
            </p>
            <a className="footer-social" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
              <svg className="icon" viewBox="0 0 256 256">
                <path fill="currentColor" d="M128,80a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160ZM176,24H80A56.06,56.06,0,0,0,24,80v96a56.06,56.06,0,0,0,56,56h96a56.06,56.06,0,0,0,56-56V80A56.06,56.06,0,0,0,176,24Zm40,152a40,40,0,0,1-40,40H80a40,40,0,0,1-40-40V80A40,40,0,0,1,80,40h96a40,40,0,0,1,40,40ZM192,76a12,12,0,1,1-12-12A12,12,0,0,1,192,76Z">
                </path>
              </svg>
              {' '}{copy.text003}{' '}
            </a>
          </div>
          <div className="footer-col">
            <h4>
              {copy.text004}
            </h4>
            <ul>
              <li>
                <SectionLink href={localePath(locale) + "#"+anchors.products}>
                  {copy.text005}
                </SectionLink>
              </li>
              <li>
                <SectionLink href={localePath(locale) + "#"+anchors.process}>
                  {copy.text006}
                </SectionLink>
              </li>
              <li>
                <SectionLink href={localePath(locale) + "#"+anchors.customization}>
                  {copy.text007}
                </SectionLink>
              </li>
            </ul>
          </div>
          <div className="footer-col">
            <h4>
              {copy.text008}
            </h4>
            <ul>
              <li>
                <NavigationLink href={localePath(locale, '/products')}>
                  {copy.text009}
                </NavigationLink>
              </li>
            </ul>
          </div>
          <div className="footer-col">
            <h4>
              {copy.text010}
            </h4>
            <ul>
              <li>
                <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
                  {copy.text011}
                </a>
              </li>
              <li>
                <a href={'mailto:' + CONTACT_EMAIL}>
                  {CONTACT_EMAIL}
                </a>
              </li>
              <li>
                <SectionLink href={localePath(locale) + '#' + anchors.contact}>
                  {copy.text012}
                </SectionLink>
              </li>
            </ul>
          </div>
        </div>
        <div className="footer-bottom">
          <span>
            {copy.text013}
          </span>
          <span>
            {copy.text014}
          </span>
        </div>
      </div>
    </footer>
  );
}
