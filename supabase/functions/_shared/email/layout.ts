// Branded email layout. Templates describe an email as a small list of blocks made of PLAIN TEXT;
// this file turns the same blocks into (1) table-based, inline-styled HTML that works in Gmail,
// Outlook and Apple Mail, light and dark, with no remote images or fonts, and (2) a plain-text
// alternative. Because templates never hand us raw HTML, every value is escaped in exactly one place.

import { escapeHtml, headerSafe } from './escape.ts';

export type Inline = string | { strong: string } | { link: { href: string; label: string } };

export type Block =
  | { type: 'p'; content: Inline | Inline[] }
  /** A paragraph of plain text written by a person (ministry updates): its line breaks are kept. */
  | { type: 'text'; content: string }
  | { type: 'details'; rows: Array<[label: string, value: string]> }
  | { type: 'button'; label: string; href: string }
  | { type: 'note'; content: Inline | Inline[] };

export interface EmailDocument {
  subject: string;
  /** Inbox preview line (hidden in the body). */
  preheader: string;
  heading: string;
  blocks: Block[];
  /** Footer line: why the recipient is getting this email. */
  reason: string;
  siteUrl: string;
  /** Marketing/subscription mail only: the human unsubscribe page. */
  unsubscribeUrl?: string;
  /** Used for the copyright year so rendering is deterministic for a given row. */
  year: number;
}

export const BRAND = {
  name: 'Jesus Reigns TV',
  midnight: '#10131C',
  ivory: '#F8F7F3',
  gold: '#C7AA75',
  white: '#FFFFFF',
  // Body copy on white / ivory. #30343F on #FFFFFF is ~12:1.
  text: '#30343F',
  // Secondary copy. #5F6370 on #F8F7F3 is ~5.6:1 (AA for small text).
  muted: '#5F6370',
  rule: '#E7E4DC',
  cardBorder: '#E2DFD5',
  // Dark-mode equivalents (used through prefers-color-scheme and Outlook.com's data-ogsc hooks).
  darkPage: '#0B0D14',
  darkCard: '#151926',
  darkText: '#ECEAE4',
  darkMuted: '#A9ACB6',
  darkRule: '#2A2F3D',
} as const;

const SERIF = "Georgia, 'Times New Roman', Times, serif";
const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif";

function inlines(content: Inline | Inline[]): Inline[] {
  return Array.isArray(content) ? content : [content];
}

function inlineHtml(content: Inline | Inline[], linkColor: string): string {
  return inlines(content)
    .map((part) => {
      if (typeof part === 'string') return escapeHtml(part);
      if ('strong' in part) return `<strong style="font-weight:600;">${escapeHtml(part.strong)}</strong>`;
      return `<a href="${escapeHtml(part.link.href)}" class="link" style="color:${linkColor};text-decoration:underline;">${escapeHtml(part.link.label)}</a>`;
    })
    .join('');
}

function inlineText(content: Inline | Inline[]): string {
  return inlines(content)
    .map((part) => {
      if (typeof part === 'string') return part;
      if ('strong' in part) return part.strong;
      return `${part.link.label} (${part.link.href})`;
    })
    .join('');
}

function blockHtml(block: Block): string {
  switch (block.type) {
    case 'p':
      return `<p class="text" style="margin:0 0 18px 0;font-family:${SANS};font-size:16px;line-height:26px;color:${BRAND.text};">${inlineHtml(block.content, BRAND.midnight)}</p>`;
    case 'text':
      return `<p class="text" style="margin:0 0 18px 0;font-family:${SANS};font-size:16px;line-height:26px;color:${BRAND.text};">${escapeHtml(block.content).replace(/\r?\n/g, '<br>')}</p>`;
    case 'note':
      return `<p class="muted" style="margin:0 0 18px 0;font-family:${SANS};font-size:14px;line-height:22px;color:${BRAND.muted};">${inlineHtml(block.content, BRAND.muted)}</p>`;
    case 'details': {
      if (block.rows.length === 0) return '';
      const rows = block.rows
        .map(
          ([label, value], i) => `<tr>
<td class="muted rule" valign="top" style="padding:12px 16px 12px 0;${i ? `border-top:1px solid ${BRAND.rule};` : ''}font-family:${SANS};font-size:14px;line-height:20px;color:${BRAND.muted};width:38%;">${escapeHtml(label)}</td>
<td class="text rule" valign="top" style="padding:12px 0;${i ? `border-top:1px solid ${BRAND.rule};` : ''}font-family:${SANS};font-size:15px;line-height:22px;color:${BRAND.text};font-weight:600;word-break:break-word;">${escapeHtml(value).replace(/\n/g, '<br>')}</td>
</tr>`,
        )
        .join('\n');
      return `<table role="presentation" class="details" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 24px 0;border-top:1px solid ${BRAND.rule};border-bottom:1px solid ${BRAND.rule};border-collapse:collapse;">
${rows}
</table>`;
    }
    case 'button':
      // "Bulletproof" button: the cell carries the colour so it survives clients that drop <a> padding.
      return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 26px 0;">
<tr><td class="btn" bgcolor="${BRAND.gold}" style="background:${BRAND.gold};border-radius:6px;">
<a href="${escapeHtml(block.href)}" class="btn-link" style="display:inline-block;padding:14px 28px;font-family:${SANS};font-size:16px;line-height:20px;font-weight:700;color:${BRAND.midnight};text-decoration:none;border-radius:6px;">${escapeHtml(block.label)}</a>
</td></tr></table>`;
  }
}

function blockText(block: Block): string {
  switch (block.type) {
    case 'p':
    case 'note':
      return inlineText(block.content);
    case 'text':
      return block.content;
    case 'details':
      return block.rows.map(([label, value]) => `${label}: ${value.replace(/\n/g, ', ')}`).join('\n');
    case 'button':
      return `${block.label}: ${block.href}`;
  }
}

export function renderHtml(doc: EmailDocument): string {
  const body = doc.blocks.map(blockHtml).filter(Boolean).join('\n');
  const site = escapeHtml(doc.siteUrl);
  const siteLabel = escapeHtml(doc.siteUrl.replace(/^https?:\/\//, '').replace(/\/$/, ''));
  const unsubscribe = doc.unsubscribeUrl
    ? `<br><a href="${escapeHtml(doc.unsubscribeUrl)}" class="muted" style="color:${BRAND.muted};text-decoration:underline;">Unsubscribe from these emails</a>`
    : '';
  // Hidden preheader, padded so clients don't pull body text into the preview.
  const preheaderPad = '&#8199;&#65279;&#847; '.repeat(40);

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(headerSafe(doc.subject))}</title>
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  body { margin:0; padding:0; width:100% !important; -webkit-text-size-adjust:100%; -ms-text-size-adjust:100%; }
  table { border-collapse:collapse; }
  a { text-decoration:underline; }
  @media only screen and (max-width: 620px) {
    .px { padding-left:24px !important; padding-right:24px !important; }
    .outer { padding:0 !important; }
    .h1 { font-size:26px !important; line-height:32px !important; }
  }
  @media only screen and (max-width: 480px) {
    .details td { display:block !important; width:auto !important; padding:2px 0 !important; border-top:0 !important; }
    .details tr td:first-child { padding-top:12px !important; }
    .details tr + tr td:first-child { border-top:1px solid ${BRAND.rule} !important; }
    .details tr td:last-child { padding-bottom:12px !important; }
  }
  @media only screen and (max-width: 480px) and (prefers-color-scheme: dark) {
    .details tr + tr td:first-child { border-top-color:${BRAND.darkRule} !important; }
  }
  @media (prefers-color-scheme: dark) {
    .page { background:${BRAND.darkPage} !important; }
    .card { background:${BRAND.darkCard} !important; }
    .text, .h1 { color:${BRAND.darkText} !important; }
    .muted { color:${BRAND.darkMuted} !important; }
    .link { color:${BRAND.gold} !important; }
    .rule, .details { border-color:${BRAND.darkRule} !important; }
  }
  [data-ogsc] .page { background:${BRAND.darkPage} !important; }
  [data-ogsc] .card { background:${BRAND.darkCard} !important; }
  [data-ogsc] .text, [data-ogsc] .h1 { color:${BRAND.darkText} !important; }
  [data-ogsc] .muted { color:${BRAND.darkMuted} !important; }
  [data-ogsc] .link { color:${BRAND.gold} !important; }
</style>
</head>
<body class="page" style="margin:0;padding:0;background:${BRAND.ivory};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all;font-size:1px;line-height:1px;color:${BRAND.ivory};">${escapeHtml(doc.preheader)}${preheaderPad}</div>
<table role="presentation" class="page" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${BRAND.ivory}" style="background:${BRAND.ivory};">
<tr><td align="center" class="outer" style="padding:32px 12px;">
<!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;">
<tr><td class="px" bgcolor="${BRAND.midnight}" style="background:${BRAND.midnight};padding:22px 40px;border-radius:6px 6px 0 0;">
<a href="${site}" style="font-family:${SERIF};font-size:22px;line-height:28px;color:${BRAND.ivory};text-decoration:none;">Jesus Reigns <span style="font-family:${SANS};font-size:14px;font-weight:700;color:${BRAND.gold};">TV</span></a>
</td></tr>
<tr><td style="height:2px;line-height:2px;font-size:0;background:${BRAND.gold};">&nbsp;</td></tr>
<tr><td class="card px rule" bgcolor="${BRAND.white}" style="background:${BRAND.white};padding:40px 40px 20px 40px;border:1px solid ${BRAND.cardBorder};border-top:0;border-radius:0 0 6px 6px;">
<h1 class="h1" style="margin:0 0 22px 0;font-family:${SERIF};font-weight:400;font-size:30px;line-height:38px;color:${BRAND.midnight};">${escapeHtml(doc.heading)}</h1>
${body}
</td></tr>
<tr><td class="px" style="padding:24px 40px 8px 40px;">
<p class="muted" style="margin:0 0 10px 0;font-family:${SANS};font-size:13px;line-height:20px;color:${BRAND.muted};">${escapeHtml(doc.reason)}${unsubscribe}</p>
<p class="muted" style="margin:0;font-family:${SANS};font-size:13px;line-height:20px;color:${BRAND.muted};">&copy; ${doc.year} ${escapeHtml(BRAND.name)} &middot; <a href="${site}" class="muted" style="color:${BRAND.muted};text-decoration:underline;">${siteLabel}</a></p>
</td></tr>
</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

export function renderText(doc: EmailDocument): string {
  const parts = [BRAND.name, '', doc.heading, '', ...doc.blocks.map(blockText).filter(Boolean).flatMap((t) => [t, ''])];
  parts.push('--', doc.reason);
  if (doc.unsubscribeUrl) parts.push(`Unsubscribe: ${doc.unsubscribeUrl}`);
  parts.push(`${BRAND.name} · ${doc.siteUrl}`);
  return parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
