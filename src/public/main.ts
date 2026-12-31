// Customer page entry (client.html, route /c/#<token>). No framework, no app bundle: it must open from
// WhatsApp on an old Android in under 3 s on 4G. Talks only to /api/public-quote; the token stays in the
// URL fragment (never sent in a URL, a log or a Referer) and travels in the X-Myllo-Share header.
// User content is always inserted as text (textContent), never as HTML.
import './client.css';
import { label, publicLang, type LabelKey, type PublicLang } from './i18n.ts';
import { buildQuoteView, questionLinks, type PublicQuotePayload, type QuoteView, type ViewRow } from './document.ts';
import { applyLook } from './look.ts';
import { imageSize, SAFE_TEXT_IMAGE } from '../domain/richText.ts';
import { privacyNotice } from './privacy.ts';

const ENDPOINT = '/api/public-quote';

type Child = Node | string | null | undefined | false;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string | boolean | undefined> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    if (name === 'class') node.className = String(value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) node.append(child);
  return node;
}

const app = document.getElementById('app') as HTMLElement;
let lang: PublicLang = publicLang(navigator.language);
const t = (key: LabelKey, values?: Record<string, string>) => label(lang, key, values);

function readToken(): string {
  // SECURITY-REVIEW-004 S-08: a broken percent-escape (a link cut by a chat app) must show «link not valid»,
  // not throw while the module loads and leave a blank page.
  let raw = '';
  try { raw = decodeURIComponent(location.hash.replace(/^#\/?/, '')).trim(); } catch { return ''; }
  return /^[A-Za-z0-9_-]{43}$/.test(raw) ? raw : '';
}
const token = readToken();

async function fetchQuote(): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(ENDPOINT, {
    headers: { 'X-Myllo-Share': token }, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
  });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  return { status: response.status, data };
}

function show(...nodes: Node[]) {
  app.replaceChildren(...nodes);
  app.setAttribute('aria-busy', 'false');
}

function message(title: LabelKey, text: LabelKey, retry = false) {
  document.title = `${t(title)} · Myllo`;
  const heading = el('h1', { class: 'c-title', tabindex: '-1' }, t(title));
  show(el('section', { class: 'c-card c-message' }, heading, el('p', {}, t(text)),
    retry ? el('button', { class: 'c-btn c-btn-secondary', type: 'button', id: 'retry' }, t('retry')) : null));
  app.querySelector('#retry')?.addEventListener('click', () => void load());
  heading.focus();
}

const MARKS: Record<string, 'strong' | 'em' | 'u' | 's' | 'mark'> = { B: 'strong', STRONG: 'strong', I: 'em', EM: 'em', U: 'u', S: 's', MARK: 'mark' };

/** Words with their marks and links, rebuilt one by one: nothing of the original markup is inserted. */
function inline(node: Node): Child[] {
  return Array.from(node.childNodes).flatMap((child): Child[] => {
    if (!(child instanceof HTMLElement)) return [child.textContent ?? ''];
    const href = child.tagName === 'A' ? child.getAttribute('href') ?? '' : '';
    if (/^(?:https?:\/\/|mailto:|tel:)/i.test(href)) return [el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, ...inline(child))];
    const mark = MARKS[child.tagName];
    return mark ? [el(mark, {}, ...inline(child))] : inline(child);
  });
}

/** Rich text of the professional shown with the few elements the editor knows. */
function richText(html: string): Node[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  const out: Node[] = [];
  for (const node of Array.from(doc.body.childNodes)) {
    if (node instanceof HTMLElement && (node.tagName === 'UL' || node.tagName === 'OL')) {
      const list = el(node.tagName === 'UL' ? 'ul' : 'ol', { class: 'c-list' });
      for (const item of Array.from(node.querySelectorAll('li'))) list.append(el('li', {}, ...inline(item)));
      out.push(list);
    } else if (node instanceof HTMLImageElement) {
      const src = node.getAttribute('src') ?? '';
      if (SAFE_TEXT_IMAGE.test(src)) out.push(el('img', { class: 'c-picture', src, alt: node.alt, 'data-size': imageSize(node.dataset.size) }));
    } else if (node instanceof HTMLHRElement) {
      out.push(el('hr', { class: 'c-rule' }));
    } else if ((node.textContent ?? '').trim()) {
      const title = node instanceof HTMLElement && /^H[1-4]$/.test(node.tagName);
      out.push(title ? el('h4', {}, ...inline(node)) : el('p', { class: 'c-pre' }, ...(node instanceof HTMLElement ? inline(node) : [(node.textContent ?? '').trim()])));
    }
  }
  return out;
}

function clauses(modules: QuoteView['modules'], title: string) {
  return modules.length ? el('section', {}, el('h2', {}, title),
    ...modules.flatMap(module => [module.title ? el('h3', {}, module.title) : null, ...richText(module.html)].filter(Boolean) as Node[])) : null;
}

function rowsTable(rows: ViewRow[], caption: string) {
  return el('table', { class: 'c-rows' },
    el('caption', { class: 'c-sr' }, caption),
    el('tbody', {}, ...rows.map(row => el('tr', {},
      el('th', { scope: 'row' }, el('span', { class: 'c-row-name' }, row.name),
        row.detail ? el('span', { class: 'c-row-detail' }, row.detail) : null,
        el('span', { class: 'c-row-qty' }, row.quantity)),
      el('td', {}, row.amount)))));
}

function totalsList(items: { label: string; amount: string; strong?: boolean }[]) {
  return el('dl', { class: 'c-totals' }, ...items.flatMap(item => [
    el('dt', { class: item.strong ? 'c-strong' : undefined }, item.label),
    el('dd', { class: item.strong ? 'c-strong' : undefined }, item.amount),
  ]));
}

function renderQuote(payload: PublicQuotePayload) {
  const view = buildQuoteView(payload);
  lang = view.lang;
  document.documentElement.lang = lang;
  document.title = `${t('quote')}${view.ref ? ` ${t('number')} ${view.ref}` : ''} · ${view.company.name || 'Myllo'}`;
  applyLook(app, view.look);
  const c = view.company;

  const header = el('header', { class: 'c-company' },
    c.logo ? el('img', { class: 'c-logo', src: c.logo, alt: c.name ? `Logo ${c.name}` : 'Logo' }) : null,
    el('div', {},
      c.name ? el('p', { class: 'c-company-name' }, c.name) : null,
      ...c.lines.map(line => el('p', { class: 'c-meta' }, line)),
      el('p', { class: 'c-contacts' },
        c.phone ? el('a', { href: `tel:${c.phone.replace(/[^\d+]/g, '')}` }, c.phone) : null,
        c.email ? el('a', { href: `mailto:${c.email}` }, c.email) : null,
        c.website ? el('span', {}, c.website) : null)));

  const meta = el('dl', { class: 'c-facts' },
    ...(view.clientName ? [el('dt', {}, t('for')), el('dd', {}, view.clientName)] : []),
    ...(view.date ? [el('dt', {}, t('date')), el('dd', {}, view.date)] : []),
    ...(view.validUntil ? [el('dt', {}, t('validUntil')), el('dd', {}, view.validUntil)] : []),
    ...(view.revisionNo > 1 ? [el('dt', {}, t('revision')), el('dd', {}, String(view.revisionNo))] : []));

  const title = el('h1', { class: 'c-title', tabindex: '-1' },
    `${t('quote')}${view.ref ? ` ${t('number')} ${view.ref}` : ''}`);
  const doc = el('article', { class: 'c-card c-doc', 'aria-labelledby': 'c-doc-title' },
    title,
    view.subject ? el('p', { class: 'c-subject' }, view.subject) : null,
    meta,
    el('div', { class: 'c-headline' },
      el('span', {}, view.headline.label),
      el('strong', {}, view.headline.amount),
      view.vatNote ? el('span', { class: 'c-meta' }, view.vatNote) : null),
    pdfAction(payload),
    clauses(view.modules.filter(module => !module.end), t('works')),
    el('section', {}, el('h2', {}, t('detail')),
      ...view.sections.map(section => el('div', { class: 'c-section' },
        section.title ? el('h3', { class: 'c-section-head' }, el('span', {}, section.title), section.amount ? el('span', {}, section.amount) : null) : null,
        section.rows.length ? rowsTable(section.rows, section.title || t('detail')) : null,
        section.note ? el('p', { class: 'c-meta c-pre' }, section.note) : null)),
      totalsList(view.totals),
      view.payment.length ? el('div', {}, el('h3', {}, t('payment')), totalsList(view.payment)) : null),
    view.optional.length ? el('section', {}, el('h2', {}, t('optional')), el('p', { class: 'c-meta' }, t('optionalNote')), rowsTable(view.optional, t('optional'))) : null,
    clauses(view.modules.filter(module => module.end), t('moreInfo')),
    view.notes ? el('section', {}, el('h2', {}, t('notes')), el('p', { class: 'c-pre' }, view.notes)) : null,
    view.conditions ? el('section', {}, el('h2', {}, t('conditions')), el('p', { class: 'c-pre' }, view.conditions)) : null,
    view.bankInfo ? el('section', {}, el('h2', {}, t('payment')), el('p', { class: 'c-pre' }, view.bankInfo)) : null);
  title.id = 'c-doc-title';

  show(header, doc, contactCard(view), privacyCard(view), el('footer', { class: 'c-footer' }, t('madeWith')));
  title.focus({ preventScroll: true });
}

/** «Scarica PDF»: the PDF engine and fonts are downloaded only when the customer asks for them. */
function pdfAction(payload: PublicQuotePayload) {
  const button = el('button', { class: 'c-btn c-btn-secondary', type: 'button' }, t('downloadPdf'));
  const status = el('p', { class: 'c-meta', role: 'status' });
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = t('preparingPdf');
    try {
      const { downloadQuotePdf } = await import('./pdf.ts');
      await downloadQuotePdf(payload);
      status.textContent = '';
    } catch {
      status.textContent = t('pdfError');
    }
    button.disabled = false;
  });
  return el('div', { class: 'c-download' }, button, status);
}

/** Read-only page: the customer answers the company directly; nothing is sent to or recorded by Myllo. */
function contactCard(view: QuoteView) {
  const target = questionLinks(view);
  return el('section', { class: 'c-card c-contact', 'aria-labelledby': 'c-contact-title' },
    el('h2', { id: 'c-contact-title' }, t('contactTitle')),
    el('p', {}, t('contactIntro')),
    el('div', { class: 'c-actions' },
      target.whatsapp ? el('a', { class: 'c-btn c-btn-primary', href: target.whatsapp, target: '_blank', rel: 'noopener noreferrer', 'data-channel': 'whatsapp' }, t('viaWhatsapp')) : null,
      target.phone ? el('a', { class: 'c-btn c-btn-secondary', href: target.phone, 'data-channel': 'phone' }, t('viaPhone')) : null,
      target.email ? el('a', { class: 'c-btn c-btn-secondary', href: target.email, 'data-channel': 'email' }, t('viaEmail')) : null));
}

/** Short notice always visible, full notice of the company (GDPR art. 13) one tap away. */
function privacyCard(view: QuoteView) {
  const notice = privacyNotice(lang, view.company);
  return el('section', { class: 'c-card c-privacy', 'aria-labelledby': 'c-privacy-title' },
    el('h2', { id: 'c-privacy-title' }, notice.title),
    el('p', {}, notice.short),
    el('details', {},
      el('summary', {}, notice.open),
      ...notice.sections.flatMap(section => [el('h3', {}, section.title), el('p', {}, section.text)]),
      el('p', { class: 'c-meta' }, notice.version)));
}

async function load() {
  app.setAttribute('aria-busy', 'true');
  app.replaceChildren(el('p', { class: 'c-loading', role: 'status' }, t('loading')));
  if (!token) return message('notFoundTitle', 'notFoundText');
  try {
    const { status, data } = await fetchQuote();
    if (status === 200 && data.status === 'ok') return renderQuote(data as unknown as PublicQuotePayload);
    if (status === 404) return message('notFoundTitle', 'notFoundText');
    if (status === 410) return message('supersededTitle', 'supersededText');
    if (status === 429) return message('rateLimitedTitle', 'rateLimitedText', true);
    if (status === 503 && data.status === 'not_configured') return message('notActiveTitle', 'notActiveText');
    return message('unavailableTitle', 'unavailableText', true);
  } catch {
    return message('unavailableTitle', 'unavailableText', true);
  }
}

if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) document.documentElement.classList.add('dark');
void load();
