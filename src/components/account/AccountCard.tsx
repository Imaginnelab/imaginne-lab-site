import { BulbMascot } from '@/components/site/Mascot';

// The card of the account pages: the mascot, the brand, a title and what follows.
export function AccountCard({ title, text, children }: { title: string; text?: string; children?: React.ReactNode }) {
  return <section className="account-card" aria-labelledby="account-card-title">
    <BulbMascot className="account-card-mascot" />
    <p className="account-card-brand">Imaginne Lab</p>
    <h1 id="account-card-title" tabIndex={-1}>{title}</h1>
    {text ? <p className="account-card-text">{text}</p> : null}
    {children}
  </section>;
}
