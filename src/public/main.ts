// Customer page entry (client.html, route /c/#<token>). No framework, no app bundle: it must open from
// WhatsApp on an old Android in under 3 s on 4G. Talks only to /api/public-quote; the token stays in the
// URL fragment (never sent in a URL, a log or a Referer) and travels in the X-Myllo-Share header.
// User content is always inserted as text (textContent), never as HTML.
import './client.css';
import { CONSENT_TEXT, CONSENT_VERSION, type PublicLang } from './consent.ts';
import { CREATOR_FLAG } from './constants.ts';
import { label, publicLang, type LabelKey } from './i18n.ts';
import { buildQuoteView, formatInstant, questionLinks, type PublicQuotePayload, type QuoteView, type ViewRow } from './document.ts';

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

async function call(method: 'GET' | 'POST', body?: Record<string, unknown>): Promise<{ status: number; data: Record<string, unknown> }> {
  const response = await fetch(ENDPOINT, {
    method,
    headers: { 'X-Myllo-Share': token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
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

/** Rich text of the professional (sanitized by the editor) shown as plain paragraphs and lists. */
function richText(html: string): Node[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
  const out: Node[] = [];
  for (const node of Array.from(doc.body.childNodes)) {
    if (node instanceof HTMLElement && (node.tagName === 'UL' || node.tagName === 'OL')) {
      const list = el(node.tagName === 'UL' ? 'ul' : 'ol', { class: 'c-list' });
      for (const item of Array.from(node.querySelectorAll('li'))) list.append(el('li', {}, item.textContent ?? ''));
      out.push(list);
    } else {
      const value = (node.textContent ?? '').trim();
      if (value) out.push(el('p', { class: 'c-pre' }, value));
    }
  }
  return out;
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

function decisionBanner(view: QuoteView) {
  const accepted = view.state.status === 'accepted';
  const at = formatInstant(view.response?.at ?? view.state.at, lang);
  return el('div', { class: `c-banner ${accepted ? 'c-banner-ok' : 'c-banner-muted'}`, role: 'status' },
    el('strong', {}, t(accepted ? 'acceptedTitle' : 'rejectedTitle')),
    el('span', {}, t(accepted ? 'acceptedText' : 'rejectedText')),
    at ? el('span', { class: 'c-meta' }, t(accepted ? 'acceptedOn' : 'rejectedOn', { date: at })) : null);
}

function renderQuote(payload: PublicQuotePayload) {
  const view = buildQuoteView(payload);
  lang = view.lang;
  document.documentElement.lang = lang;
  document.title = `${t('quote')}${view.ref ? ` ${t('number')} ${view.ref}` : ''} · ${view.company.name || 'Myllo'}`;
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
    view.modules.length ? el('section', {}, el('h2', {}, t('works')),
      ...view.modules.flatMap(module => [module.title ? el('h3', {}, module.title) : null, ...richText(module.html)].filter(Boolean) as Node[])) : null,
    el('section', {}, el('h2', {}, t('detail')),
      ...view.sections.map(section => el('div', { class: 'c-section' },
        section.title ? el('h3', { class: 'c-section-head' }, el('span', {}, section.title), section.amount ? el('span', {}, section.amount) : null) : null,
        section.rows.length ? rowsTable(section.rows, section.title || t('detail')) : null,
        section.note ? el('p', { class: 'c-meta c-pre' }, section.note) : null)),
      totalsList(view.totals),
      view.payment.length ? el('div', {}, el('h3', {}, t('payment')), totalsList(view.payment)) : null),
    view.optional.length ? el('section', {}, el('h2', {}, t('optional')), el('p', { class: 'c-meta' }, t('optionalNote')), rowsTable(view.optional, t('optional'))) : null,
    view.notes ? el('section', {}, el('h2', {}, t('notes')), el('p', { class: 'c-pre' }, view.notes)) : null,
    view.conditions ? el('section', {}, el('h2', {}, t('conditions')), el('p', { class: 'c-pre' }, view.conditions)) : null,
    view.bankInfo ? el('section', {}, el('h2', {}, t('payment')), el('p', { class: 'c-pre' }, view.bankInfo)) : null);
  title.id = 'c-doc-title';

  const answer = el('section', { class: 'c-card c-answer', 'aria-labelledby': 'c-answer-title' },
    el('h2', { id: 'c-answer-title' }, t('answerTitle')));
  renderAnswer(answer, view);

  show(header, doc, answer, el('footer', { class: 'c-footer' }, t('madeWith')));
  title.focus({ preventScroll: true });
  markOpened();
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

function renderAnswer(container: HTMLElement, view: QuoteView, notice?: string) {
  const heading = container.querySelector('h2') as HTMLElement;
  container.replaceChildren(heading);
  if (notice) container.append(el('p', { class: 'c-alert', role: 'alert' }, notice));
  if (view.state.status !== 'sent') {
    container.append(decisionBanner(view));
    if (view.state.status === 'accepted') container.append(el('p', { class: 'c-meta' }, CONSENT_TEXT[lang].notice));
    return;
  }
  container.append(el('p', {}, t('answerIntro')));
  const actions = el('div', { class: 'c-actions' },
    el('button', { class: 'c-btn c-btn-primary', type: 'button', 'data-open': 'accept', 'aria-expanded': 'false' }, t('accept')),
    el('button', { class: 'c-btn c-btn-secondary', type: 'button', 'data-open': 'question', 'aria-expanded': 'false' }, t('question')),
    el('button', { class: 'c-btn c-btn-quiet', type: 'button', 'data-open': 'reject', 'aria-expanded': 'false' }, t('reject')));
  const panel = el('div', { class: 'c-panel', id: 'c-panel' });
  container.append(actions, el('p', { class: 'c-meta' }, CONSENT_TEXT[lang].notice), panel);
  actions.querySelectorAll<HTMLButtonElement>('[data-open]').forEach(button => button.addEventListener('click', () => {
    actions.querySelectorAll('[data-open]').forEach(other => other.setAttribute('aria-expanded', String(other === button)));
    button.setAttribute('aria-controls', 'c-panel');
    const kind = button.dataset.open as 'accept' | 'reject' | 'question';
    panel.replaceChildren(kind === 'accept' ? acceptForm(container, view) : kind === 'reject' ? rejectForm(container, view) : questionForm(view));
    (panel.querySelector('input, select, textarea, a, button') as HTMLElement | null)?.focus();
  }));
}

function field(id: string, text: string, control: HTMLElement, hint?: string) {
  if (hint) control.setAttribute('aria-describedby', `${id}-hint`);
  return el('div', { class: 'c-field' }, el('label', { for: id }, text), hint ? el('span', { class: 'c-meta', id: `${id}-hint` }, hint) : null, control);
}

async function submit(container: HTMLElement, view: QuoteView, form: HTMLFormElement, body: Record<string, unknown>) {
  const button = form.querySelector('button[type=submit]') as HTMLButtonElement;
  const idle = button.textContent;
  button.disabled = true;
  button.textContent = t('sending');
  try {
    const { status, data } = await call('POST', { op: 'respond', ...body });
    if (status === 200 || status === 409) {
      const kind = data.kind === 'reject' ? 'reject' : 'accept';
      const at = typeof data.at === 'string' ? data.at : new Date().toISOString();
      const next: QuoteView = { ...view, state: { status: kind === 'accept' ? 'accepted' : 'rejected', at }, response: { kind, at } };
      renderAnswer(container, next, status === 409 ? t('alreadyDecided', { state: t(kind === 'accept' ? 'acceptedTitle' : 'rejectedTitle').toLowerCase() }) : undefined);
      (container.querySelector('[role=status]') as HTMLElement | null)?.setAttribute('tabindex', '-1');
      (container.querySelector('[role=status]') as HTMLElement | null)?.focus();
      return;
    }
    if (status === 404) return message('notFoundTitle', 'notFoundText');
    if (status === 410) return message('supersededTitle', 'supersededText');
    formError(form, t(status === 400 ? 'invalid' : status === 429 ? 'rateLimitedText' : 'genericError'));
  } catch {
    formError(form, t('genericError'));
  }
  button.disabled = false;
  button.textContent = idle;
}

function formError(form: HTMLFormElement, text: string) {
  let box = form.querySelector('.c-alert');
  if (!box) {
    box = el('p', { class: 'c-alert', role: 'alert' });
    form.prepend(box);
  }
  box.textContent = text;
}

function acceptForm(container: HTMLElement, view: QuoteView) {
  const name = el('input', { id: 'c-name', name: 'name', type: 'text', autocomplete: 'name', maxlength: '120', required: true, class: 'c-input' });
  const terms = el('input', { id: 'c-terms', name: 'terms', type: 'checkbox', required: true });
  const form = el('form', { class: 'c-form', novalidate: true },
    el('h3', {}, t('acceptTitle')),
    field('c-name', t('fullName'), name, t('fullNameHint')),
    el('div', { class: 'c-check' }, terms, el('label', { for: 'c-terms' }, CONSENT_TEXT[lang].checkbox)),
    el('p', { class: 'c-notice' }, CONSENT_TEXT[lang].notice),
    el('div', { class: 'c-form-actions' },
      el('button', { class: 'c-btn c-btn-primary', type: 'submit' }, t('confirmAccept'))));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const typed = name.value.replace(/\s+/g, ' ').trim();
    name.setAttribute('aria-invalid', String(typed.length < 2));
    terms.setAttribute('aria-invalid', String(!terms.checked));
    if (typed.length < 2) { formError(form, t('nameRequired')); name.focus(); return; }
    if (!terms.checked) { formError(form, t('termsRequired')); terms.focus(); return; }
    void submit(container, view, form, { kind: 'accept', name: typed, termsAccepted: true, consentVersion: CONSENT_VERSION });
  });
  return form;
}

function rejectForm(container: HTMLElement, view: QuoteView) {
  const reasons: [string, LabelKey][] = [['', 'rejectWhy'], ['price', 'reasonPrice'], ['timing', 'reasonTiming'], ['competitor', 'reasonCompetitor'], ['postponed', 'reasonPostponed'], ['other', 'reasonOther']];
  const reason = el('select', { id: 'c-reason', name: 'reason', class: 'c-input' }, ...reasons.map(([value, key]) => el('option', { value }, value ? t(key) : '—')));
  const note = el('textarea', { id: 'c-reject-note', name: 'message', maxlength: '2000', rows: '3', class: 'c-input' });
  const form = el('form', { class: 'c-form', novalidate: true },
    el('h3', {}, t('rejectTitle')),
    field('c-reason', t('rejectWhy'), reason),
    field('c-reject-note', t('rejectMessage'), note),
    el('div', { class: 'c-form-actions' }, el('button', { class: 'c-btn c-btn-secondary', type: 'submit' }, t('confirmReject'))));
  form.addEventListener('submit', event => {
    event.preventDefault();
    void submit(container, view, form, { kind: 'reject', reason: reason.value || null, message: note.value.trim() || null });
  });
  return form;
}

function questionForm(view: QuoteView) {
  const note = el('textarea', { id: 'c-question', name: 'message', maxlength: '1000', rows: '3', class: 'c-input' });
  const links = el('div', { class: 'c-actions' });
  const status = el('p', { class: 'c-meta', role: 'status' });
  const refresh = () => {
    const target = questionLinks(view, note.value);
    links.replaceChildren(...[
      target.whatsapp ? el('a', { class: 'c-btn c-btn-primary', href: target.whatsapp, target: '_blank', rel: 'noopener noreferrer', 'data-channel': 'whatsapp' }, t('viaWhatsapp')) : null,
      target.phone ? el('a', { class: 'c-btn c-btn-secondary', href: target.phone, 'data-channel': 'phone' }, t('viaPhone')) : null,
      target.email ? el('a', { class: 'c-btn c-btn-secondary', href: target.email, 'data-channel': 'email' }, t('viaEmail')) : null,
    ].filter((node): node is HTMLAnchorElement => node !== null));
  };
  refresh();
  note.addEventListener('input', refresh);
  let recorded = false;
  // The question is recorded for the professional (once per page), then the chosen channel opens.
  links.addEventListener('click', event => {
    if (!(event.target as HTMLElement).closest('a') || recorded) return;
    recorded = true;
    void call('POST', { op: 'respond', kind: 'question', message: note.value.trim() || null })
      .then(({ status: code }) => { if (code === 200) status.textContent = t('questionSent'); })
      .catch(() => undefined);
  });
  return el('div', { class: 'c-form' }, el('h3', {}, t('questionTitle')), el('p', {}, t('questionIntro')),
    field('c-question', t('questionMessage'), note), links, status);
}

/** «Aperto il»: an explicit beacon from this script, never the HTML request (link previews do not run it). */
function markOpened() {
  try {
    if (localStorage.getItem(CREATOR_FLAG)) return;
  } catch { /* storage blocked: count the open */ }
  void call('POST', { op: 'opened' }).catch(() => undefined);
}

async function load() {
  app.setAttribute('aria-busy', 'true');
  app.replaceChildren(el('p', { class: 'c-loading', role: 'status' }, t('loading')));
  if (!token) return message('notFoundTitle', 'notFoundText');
  try {
    const { status, data } = await call('GET');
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
