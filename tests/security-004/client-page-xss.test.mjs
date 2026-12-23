// P4-A (docs/SECURITY-REVIEW-004.md): the customer page (client.html, src/public/**) renders hostile quote
// content as TEXT. The real page script runs against a tiny recording DOM: any HTML sink (innerHTML…)
// throws, every element it creates is inspected. Plus static checks on the page sources and its CSP.
// Synthetic data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { build } from 'esbuild';
import { buildQuoteView, questionLinks } from '../../src/public/document.ts';

const TOKEN = 'Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE';
const XSS = ['<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '"><svg onload=alert(1)>', "javascript:alert('x')", '{{constructor.constructor("alert(1)")()}}'];

// ---- A minimal recording DOM -------------------------------------------------------------------------
class Text { constructor(data) { this.nodeType = 3; this.data = String(data); } get textContent() { return this.data; } }
class Element {
  constructor(tag) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attributes = new Map(); this.children = []; this.listeners = {}; this.dataset = {}; this.disabled = false; }
  set innerHTML(_) { throw new Error('innerHTML used'); }
  get innerHTML() { throw new Error('innerHTML read'); }
  set outerHTML(_) { throw new Error('outerHTML used'); }
  insertAdjacentHTML() { throw new Error('insertAdjacentHTML used'); }
  set className(v) { this.attributes.set('class', String(v)); }
  get className() { return this.attributes.get('class') ?? ''; }
  set id(v) { this.attributes.set('id', String(v)); }
  get id() { return this.attributes.get('id') ?? ''; }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = String(value);
  }
  getAttribute(name) { return this.attributes.has(name) ? this.attributes.get(name) : null; }
  append(...nodes) { for (const n of nodes) this.children.push(typeof n === 'string' ? new Text(n) : n); }
  prepend(...nodes) { this.children.unshift(...nodes.map(n => (typeof n === 'string' ? new Text(n) : n))); }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  get textContent() { return this.children.map(c => c.textContent).join(''); }
  set textContent(v) { this.children = [new Text(v)]; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  focus() {}
  matches(selector) {
    return selector.split(',').map(s => s.trim()).some(s => {
      const m = /^([a-z0-9]*)(?:#([\w-]+))?(?:\.([\w-]+))?(?:\[([\w-]+)(?:=([^\]]+))?\])?$/i.exec(s);
      if (!m) throw new Error(`selector not supported by the test DOM: ${s}`);
      const [, tag, id, cls, attr, val] = m;
      return (!tag || this.tagName === tag.toUpperCase()) && (!id || this.id === id)
        && (!cls || this.className.split(/\s+/).includes(cls))
        && (!attr || (this.attributes.has(attr) && (val === undefined || this.attributes.get(attr) === val)));
    });
  }
  *walk() { for (const c of this.children) if (c instanceof Element) { yield c; yield* c.walk(); } }
  querySelectorAll(selector) { return [...this.walk()].filter(e => e.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function payload() {
  return {
    status: 'ok', lang: 'it',
    company: { name: XSS[1], address: XSS[0], city: XSS[2], email: 'javascript:alert(1)//@x.it', phone: '+39 011 <b>1</b>', website: XSS[3],
      disclaimer: XSS[2], footnote: XSS[4], bankInfo: XSS[0], logo: 'javascript:alert(1)' },
    client: { name: XSS[0] },
    quote: { type: 'GENERICA', subject: XSS[0], notes: XSS[2], date: XSS[1], discount: 0,
      workItems: [{ id: 'w1', name: XSS[1], title: XSS[2], price: 100, qty: 1, billing: 'fixed' }] },
    revision: { no: 2, printedRef: XSS[1], sentAt: '2026-12-01T10:00:00Z', validUntil: null },
    totals: { gross: 10000 }, state: { status: 'sent', at: null }, response: null, expiresAt: '2027-01-01T00:00:00Z',
  };
}

async function renderPage() {
  const compiled = await build({
    entryPoints: ['src/public/main.ts'], bundle: true, external: ['./pdf.ts'], // lazy PDF engine, not under test here
    write: false, format: 'esm', platform: 'neutral',
    plugins: [{ name: 'css', setup(b) { b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })); } }],
  });
  const app = new Element('main');
  const calls = [];
  const saved = {};
  const globals = {
    document: { getElementById: id => (id === 'app' ? app : null), createElement: tag => new Element(tag), title: '',
      documentElement: { lang: 'it', classList: { add() {} } } },
    window: {}, navigator: { language: 'it-IT' }, location: { hash: `#${TOKEN}` },
    localStorage: { getItem: () => null }, DOMParser: class { parseFromString() { throw new Error('no modules in this payload'); } },
    HTMLElement: Element,
    fetch: async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify(payload()), { status: 200 }); },
  };
  for (const [k, v] of Object.entries(globals)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
  try {
    await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`);
    for (let i = 0; i < 20 && !app.querySelector('article'); i++) await new Promise(r => setTimeout(r, 5));
  } finally {
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
  return { app, calls };
}

test('client page: hostile subject, notes, names and company data are rendered as text, never as markup', async () => {
  const { app, calls } = await renderPage();
  assert.ok(app.querySelector('article'), 'the quote was rendered');
  const elements = [...app.walk()];
  const tags = new Set(elements.map(e => e.tagName));
  for (const forbidden of ['SCRIPT', 'SVG', 'IFRAME', 'OBJECT', 'EMBED', 'B', 'I']) assert.ok(!tags.has(forbidden), `element <${forbidden}> created from content`);
  for (const e of elements) {
    for (const [name, value] of e.attributes) {
      assert.ok(!/^on/i.test(name), `event handler attribute ${name}`);
      if (name === 'href') assert.match(value, /^(tel:\+?\d*$|mailto:|https:\/\/wa\.me\/)/, `unexpected link ${value}`);
      if (name === 'src') assert.match(value, /^data:image\/(png|jpeg);base64,/, `unexpected image source ${value}`);
    }
  }
  // The hostile strings are there, verbatim, as text (escaped by the browser when serialized).
  const text = app.textContent;
  for (const s of [XSS[0], XSS[1], XSS[2]]) assert.ok(text.includes(s), `missing text ${s}`);
  // Token only in the X-Myllo-Share header, never in the URL; no credentials, no referrer.
  assert.equal(calls.length, 1, 'read-only page: one request, nothing else is sent');
  for (const { url, init } of calls) {
    assert.equal(init.method ?? 'GET', 'GET');
    assert.equal(url, '/api/public-quote');
    assert.equal(init.headers['X-Myllo-Share'], TOKEN);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
  }
});

test('client page: a logo that is not a PNG/JPEG data URL is dropped by the view model', () => {
  for (const logo of ['javascript:alert(1)', 'https://evil.example/x.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PHNjcmlwdD4=']) {
    assert.equal(buildQuoteView({ ...payload(), company: { name: 'X', logo } }).company.logo, undefined, logo);
  }
  const ok = 'data:image/png;base64,iVBORw0KGgo=';
  assert.equal(buildQuoteView({ ...payload(), company: { name: 'X', logo: ok } }).company.logo, ok);
});

test('client page: contact links cannot become javascript: or carry extra mail headers', () => {
  const view = buildQuoteView({ ...payload(), company: { name: 'X', phone: '+39 011 <b>123456</b>', email: 'javascript:alert(1)//@x.it' }, quote: { ...payload().quote, subject: 'ciao\r\nBcc: spam@x.it' } });
  const links = questionLinks(view);
  assert.match(links.whatsapp, /^https:\/\/wa\.me\/\d+\?text=/);
  assert.match(links.phone, /^tel:\+\d+$/);
  if (links.email) {
    assert.match(links.email, /^mailto:/);
    assert.ok(!/[\r\n]/.test(links.email) && !links.email.includes('Bcc:'), 'header injection in mailto');
  }
});

test('client page sources: no HTML sinks, inert parsing only, strict CSP, token read from the fragment', () => {
  const files = readdirSync('src/public').filter(f => f.endsWith('.ts')).map(f => [f, readFileSync(`src/public/${f}`, 'utf8')]);
  for (const [name, src] of files) {
    assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|document\.write|\beval\(|new Function\(|dangerouslySetInnerHTML/.test(src), `HTML sink in ${name}`);
    assert.ok(!/setAttribute\(\s*['"]on/i.test(src), `event attribute in ${name}`);
  }
  const main = readFileSync('src/public/main.ts', 'utf8');
  // Rich text goes through DOMParser (an inert document: no scripts, no loads) and comes out as textContent.
  assert.match(main, /new DOMParser\(\)\.parseFromString\(html, 'text\/html'\)/);
  assert.match(main, /location\.hash/);
  assert.ok(!/location\.(search|href)/.test(main), 'token must come only from the fragment');
  const html = readFileSync('client.html', 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
  for (const directive of ["default-src 'none'", "script-src 'self'", "connect-src 'self'", "base-uri 'none'", "form-action 'none'", "img-src 'self' data:"]) {
    assert.ok(csp.includes(directive), `CSP without ${directive}`);
  }
  assert.ok(!/script-src[^;]*'unsafe-(inline|eval)'/.test(csp), 'scripts must not be inline or eval');
  assert.match(html, /<meta name="referrer" content="no-referrer"/);
});

test('client page: a malformed percent-escape in the fragment does not break the page', async () => {
  // decodeURIComponent('%E0%A4%A') throws URIError: the page must show «link not valid», not a blank screen.
  const compiled = await build({
    entryPoints: ['src/public/main.ts'], bundle: true, external: ['./pdf.ts'], // lazy PDF engine, not under test here
    write: false, format: 'esm', platform: 'neutral',
    plugins: [{ name: 'css', setup(b) { b.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' })); } }],
  });
  const app = new Element('main');
  let fetched = false;
  const globals = {
    document: { getElementById: () => app, createElement: tag => new Element(tag), title: '', documentElement: { lang: 'it', classList: { add() {} } } },
    window: {}, navigator: { language: 'it-IT' }, location: { hash: '#%E0%A4%A' }, localStorage: { getItem: () => null },
    HTMLElement: Element, fetch: async () => { fetched = true; return new Response('{}'); },
  };
  const saved = {};
  for (const [k, v] of Object.entries(globals)) { saved[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); }
  try {
    await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text + '\n//2').toString('base64')}`);
  } finally {
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
  }
  assert.equal(fetched, false, 'no request without a valid token');
  assert.ok(app.querySelector('h1'), 'an explanatory message is shown');
});
