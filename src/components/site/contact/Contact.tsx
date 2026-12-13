import type { Locale } from '@/i18n/config';
import type { Dictionary } from '@/i18n/dictionaries';
import { CONTACT_EMAIL, INSTAGRAM_URL } from '@/lib/contact/schema';
import { phoneCountries } from '@/lib/contact/phone';
import { BulbMascot } from '../Mascot';
import { ContactForm } from './ContactForm';

type Props = { locale: Locale; anchors: Dictionary['anchors']; copy: Dictionary['home']['contact'] };

// The page ends with a conversation: the mascot and the ways to reach the studio on one side
// (email and Instagram only, no street address), the message form on the other.
export function Contact({ locale, anchors, copy }: Props) {
  return (
    <section className="section cta-band" id={anchors.contact} aria-labelledby="contact-title">
      <div className="wrap contact-stage">
        <div className="contact-intro">
          <BulbMascot className="cta-mascot contact-mascot" />
          <h2 id="contact-title">{copy.text001}</h2>
          <p className="contact-lede">{copy.lede}</p>
          <ul className="contact-channels">
            <li>
              <a className="contact-channel" href={'mailto:' + CONTACT_EMAIL}>
                <svg className="icon" viewBox="0 0 256 256" aria-hidden="true">
                  <path fill="currentColor" d="M224,48H32a8,8,0,0,0-8,8V192a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V56A8,8,0,0,0,224,48Zm-96,85.15L52.57,64H203.43ZM98.71,128,40,181.81V74.19Zm11.84,10.85,12,11.05a8,8,0,0,0,10.82,0l12-11.05,58,53.15H52.57ZM157.29,128,216,74.18V181.82Z" />
                </svg>
                <span><small>{copy.emailLabel}</small>{CONTACT_EMAIL}</span>
              </a>
            </li>
            <li>
              <a className="contact-channel" href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer">
                <svg className="icon" viewBox="0 0 256 256" aria-hidden="true">
                  <path fill="currentColor" d="M128,80a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160ZM176,24H80A56.06,56.06,0,0,0,24,80v96a56.06,56.06,0,0,0,56,56h96a56.06,56.06,0,0,0,56-56V80A56.06,56.06,0,0,0,176,24Zm40,152a40,40,0,0,1-40,40H80a40,40,0,0,1-40-40V80A40,40,0,0,1,80,40h96a40,40,0,0,1,40,40ZM192,76a12,12,0,1,1-12-12A12,12,0,0,1,192,76Z" />
                </svg>
                <span><small>{copy.instagramLabel}</small>@imaginne.lab</span>
              </a>
            </li>
          </ul>
        </div>
        <ContactForm locale={locale} copy={copy.form} countries={phoneCountries(locale)} />
      </div>
    </section>
  );
}
