// The one look of every e-mail the store sends: the order e-mails (built here at send time) and
// the account e-mails that Supabase sends (built once by scripts/email/auth-templates.mts and
// stored in Supabase). Tables and inline styles only, the way mail clients still need them, and
// no imports, so that script can load this file directly.
//
// Every text that comes from outside (product names, addresses, codes) goes through esc() first.
// The layout itself never escapes: its arguments are already HTML.

export const palette = {
  page: '#F4F1E8', card: '#FFFFFF', ink: '#1C2118', soft: '#545B48', faint: '#8A8F7C', line: '#ECE7D8',
  sunken: '#F8F5EC', amber: '#FFCB29', amberInk: '#3A2E05', forest: '#343D30',
} as const;
const font = "'Outfit','Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif";

export const esc = (value: string): string => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type EmailLayout = {
  lang: string;
  // The grey line mail clients show next to the subject.
  preheader: string;
  eyebrow?: string;
  title: string;
  paragraphs: string[];
  // Extra blocks between the text and the button (order lines, tracking code...).
  body?: string;
  button?: { label: string; href: string; ghost?: boolean };
  // Small print under the button (link that expires, "if it wasn't you"...).
  notes?: string[];
  footer: { tagline: string; help: string; site: string };
  siteUrl: string;
  mascotUrl: string;
};

export function emailButton(label: string, href: string, ghost = false): string {
  const fill = ghost ? 'transparent' : palette.amber;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:${ghost ? 14 : 28}px auto 4px"><tr>`
    + `<td align="center"${ghost ? '' : ` bgcolor="${palette.amber}"`} style="border-radius:999px;background:${fill};${ghost ? `border:1.5px solid ${palette.ink};` : ''}">`
    + `<a href="${href}" target="_blank" style="display:inline-block;padding:${ghost ? '13px 30px' : '15px 34px'};font-family:${font};font-size:${ghost ? 15 : 16}px;font-weight:700;`
    + `line-height:1;color:${ghost ? palette.ink : palette.amberInk};text-decoration:none;border-radius:999px">${label}</a></td></tr></table>`;
}

// A soft box with rows of label / value (amounts, code, address).
export function emailPanel(rows: { label: string; value: string; strong?: boolean }[], heading?: string): string {
  const head = heading ? `<tr><td colspan="2" style="padding:0 0 10px;font-family:${font};font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:${palette.faint}">${heading}</td></tr>` : '';
  const body = rows.map((row) => `<tr>`
    + `<td style="padding:7px 0;font-family:${font};font-size:${row.strong ? 17 : 15}px;font-weight:${row.strong ? 700 : 400};color:${row.strong ? palette.ink : palette.soft};vertical-align:top">${row.label}</td>`
    + `<td align="right" style="padding:7px 0 7px 16px;font-family:${font};font-size:${row.strong ? 17 : 15}px;font-weight:${row.strong ? 700 : 500};color:${palette.ink};white-space:nowrap;vertical-align:top">${row.value}</td></tr>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0;background:${palette.sunken};border-radius:16px">`
    + `<tr><td style="padding:20px 22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${head}${body}</table></td></tr></table>`;
}

// Order progress: one dot per stage, the ones reached in amber.
export function emailSteps(steps: string[], reached: number): string {
  const cells = steps.map((label, index) => {
    const done = index <= reached;
    return `<td align="center" valign="top" width="${Math.floor(100 / steps.length)}%" style="padding:0 2px">`
      + `<div style="width:14px;height:14px;margin:0 auto 8px;border-radius:50%;background:${done ? palette.amber : palette.line};${index === reached ? `box-shadow:0 0 0 4px #FFF1C2;` : ''}"></div>`
      + `<div style="font-family:${font};font-size:11px;line-height:1.3;font-weight:${index === reached ? 700 : 500};color:${done ? palette.ink : palette.faint}">${label}</div></td>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 0"><tr>${cells}</tr></table>`;
}

export function emailLayout(mail: EmailLayout): string {
  const paragraphs = mail.paragraphs.map((text) => `<p style="margin:0 0 14px;font-family:${font};font-size:16px;line-height:1.65;color:${palette.soft}">${text}</p>`).join('');
  const notes = (mail.notes ?? []).map((text) => `<p style="margin:14px 0 0;font-family:${font};font-size:13px;line-height:1.6;color:${palette.faint}">${text}</p>`).join('');
  const eyebrow = mail.eyebrow ? `<tr><td align="center" style="padding:0 0 14px"><span style="display:inline-block;padding:6px 14px;border-radius:999px;background:#FFF4CC;`
    + `font-family:${font};font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:${palette.amberInk}">${mail.eyebrow}</span></td></tr>` : '';
  return `<!DOCTYPE html><html lang="${mail.lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${mail.title}</title></head>`
    + `<body style="margin:0;padding:0;background:${palette.page};-webkit-text-size-adjust:100%">`
    + `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${mail.preheader}</div>`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${palette.page}" style="background:${palette.page}"><tr><td align="center" style="padding:36px 14px">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px">`
    // Brand: the mascot and the name.
    + `<tr><td align="center" style="padding:0 0 18px"><a href="${mail.siteUrl}" target="_blank" style="text-decoration:none">`
    + `<img src="${mail.mascotUrl}" width="64" height="97" alt="Imaginne Lab" style="display:block;margin:0 auto 10px;border:0;outline:none;width:64px;height:auto">`
    + `<span style="font-family:${font};font-size:13px;font-weight:700;letter-spacing:.32em;color:${palette.ink}">IMAGINNE&nbsp;LAB</span></a></td></tr>`
    // The card.
    + `<tr><td bgcolor="${palette.card}" style="background:${palette.card};border-radius:24px;padding:40px 36px 36px;border:1px solid ${palette.line}">`
    + `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${eyebrow}`
    + `<tr><td align="center" style="padding:0 0 18px"><h1 style="margin:0;font-family:${font};font-size:27px;line-height:1.25;font-weight:700;color:${palette.ink};letter-spacing:-.01em">${mail.title}</h1></td></tr>`
    + `<tr><td align="center">${paragraphs}</td></tr>`
    + (mail.body ? `<tr><td>${mail.body}</td></tr>` : '')
    + (mail.button ? `<tr><td align="center">${emailButton(mail.button.label, mail.button.href, mail.button.ghost)}</td></tr>` : '')
    + (notes ? `<tr><td align="center">${notes}</td></tr>` : '')
    + `</table></td></tr>`
    // Footer.
    + `<tr><td align="center" style="padding:26px 24px 0">`
    + `<div style="width:36px;height:4px;margin:0 auto 16px;border-radius:4px;background:${palette.amber}"></div>`
    + `<p style="margin:0 0 6px;font-family:${font};font-size:13px;line-height:1.6;color:${palette.soft}">${mail.footer.help}</p>`
    + `<p style="margin:0;font-family:${font};font-size:12px;line-height:1.6;color:${palette.faint}">${mail.footer.tagline} · `
    + `<a href="${mail.siteUrl}" target="_blank" style="color:${palette.faint};text-decoration:underline">${mail.footer.site}</a></p>`
    + `</td></tr></table></td></tr></table></body></html>`;
}
