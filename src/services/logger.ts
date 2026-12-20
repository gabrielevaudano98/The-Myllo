// Redacting logger (#49). Single entry point for diagnostics in the browser and
// in api/*. Customer and quote data must never reach the console or any
// telemetry: values are redacted by key name and by shape before output.
// In production only warn/error are emitted, as one structured JSON line with
// no stack, no raw error objects and no free-form payloads.

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;
export type LogSink = (level: LogLevel, line: string) => void;

export const REDACTED = '[redacted]';
const MAX_DEPTH = 4;
const MAX_STRING = 300;

const LEVEL_ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

// Keys whose values are personal data, credentials or quote content.
const SENSITIVE_KEY = /(^|[_-])(e?mail|pec|phone|tel|telefono|cell|mobile|name|nome|cognome|surname|address|indirizzo|via|city|citta|cap|zip|vat|piva|iva|fiscal|cf|iban|token|jwt|secret|password|passwd|pwd|authorization|auth|cookie|session|apikey|api[_-]?key|key|otp|note|notes|html|text|content|body|caption|description|descrizione|title|titolo|pdf|pdfbase64|base64|photo|image|signature|recipient|to|from|subject)(\d*)([_-]|$)|email|phone|password|token|secret|authorization|apikey|base64|notes?$|html$|content$/i;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const PHONE = /(?<![\w])\+?\d[\d\s().-]{6,}\d(?![\w])/g;
const LONG_TOKEN = /\b[A-Za-z0-9+/_-]{32,}={0,2}/g;
const URL_QUERY = /(https?:\/\/[^\s?#]+)[?#][^\s]*/gi;

export function redactString(value: string): string {
  let out = value
    .replace(BEARER, 'Bearer ' + REDACTED)
    .replace(JWT, REDACTED)
    .replace(EMAIL, REDACTED)
    .replace(URL_QUERY, '$1?' + REDACTED)
    .replace(PHONE, REDACTED)
    .replace(LONG_TOKEN, REDACTED);
  if (out.length > MAX_STRING) out = out.slice(0, MAX_STRING) + '…';
  return out;
}

export function redact(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value == null || typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return redactString(value);
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value instanceof Error) {
    return { name: value.name, message: redactString(value.message || ''), ...(typeof (value as unknown as { code?: unknown }).code === 'string' ? { code: (value as unknown as { code: string }).code } : {}) };
  }
  if (typeof value === 'object') {
    if (seen.has(value)) return '[circular]';
    if (depth >= MAX_DEPTH) return '[truncated]';
    seen.add(value);
    if (Array.isArray(value)) return value.slice(0, 20).map(item => redact(item, depth + 1, seen));
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key.replace(/([a-z0-9])([A-Z])/g, '$1_$2')) ? REDACTED : redact(item, depth + 1, seen);
    }
    return out;
  }
  return REDACTED;
}

function detectProduction(): boolean {
  try {
    const meta = (import.meta as unknown as { env?: { PROD?: boolean } }).env;
    if (meta && typeof meta.PROD === 'boolean') return meta.PROD;
  } catch { /* not a bundler context */ }
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.NODE_ENV === 'production' || proc?.env?.VERCEL_ENV === 'production';
}

export type Logger = {
  debug: (event: string, fields?: LogFields) => void;
  info: (event: string, fields?: LogFields) => void;
  warn: (event: string, fields?: LogFields) => void;
  error: (event: string, fields?: LogFields) => void;
  child: (fields: LogFields) => Logger;
};

export type LoggerOptions = { production?: boolean; minLevel?: LogLevel; sink?: LogSink; context?: LogFields };

const consoleSink: LogSink = (level, line) => {
  // eslint-disable-next-line no-console
  (level === 'error' ? console.error : level === 'warn' ? console.warn : console.log)(line);
};

/** Short opaque id to correlate a client action with its API log lines. */
export function newRequestId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return c?.randomUUID ? c.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const production = options.production ?? detectProduction();
  const minLevel: LogLevel = options.minLevel ?? (production ? 'warn' : 'debug');
  const sink = options.sink ?? consoleSink;
  const context = options.context ?? {};
  const emit = (level: LogLevel, event: string, fields?: LogFields) => {
    if (LEVEL_ORDER[level] < LEVEL_ORDER[minLevel]) return;
    const safe = redact({ ...context, ...fields }) as Record<string, unknown>;
    sink(level, JSON.stringify({ level, event: redactString(String(event)), ...safe }));
  };
  return {
    debug: (event, fields) => emit('debug', event, fields),
    info: (event, fields) => emit('info', event, fields),
    warn: (event, fields) => emit('warn', event, fields),
    error: (event, fields) => emit('error', event, fields),
    child: fields => createLogger({ ...options, production, minLevel, sink, context: { ...context, ...fields } }),
  };
}

export const logger = createLogger();

/** Local-only Core Web Vitals hook: values stay on the device, nothing is sent. */
export type WebVitalName = 'LCP' | 'CLS' | 'INP';
export function observeWebVitals(onValue: (name: WebVitalName, value: number) => void): () => void {
  if (typeof PerformanceObserver === 'undefined') return () => {};
  const observers: PerformanceObserver[] = [];
  const watch = (type: string, handle: (entries: PerformanceEntryList) => void, extra: object = {}) => {
    try {
      const observer = new PerformanceObserver(list => handle(list.getEntries()));
      observer.observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
      observers.push(observer);
    } catch { /* entry type unsupported */ }
  };
  watch('largest-contentful-paint', entries => { const last = entries[entries.length - 1]; if (last) onValue('LCP', last.startTime); });
  let cls = 0;
  watch('layout-shift', entries => {
    for (const entry of entries as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) if (!entry.hadRecentInput) cls += entry.value;
    onValue('CLS', cls);
  });
  let inp = 0;
  watch('event', entries => {
    for (const entry of entries) if (entry.duration > inp) inp = entry.duration;
    if (inp) onValue('INP', inp);
  }, { durationThreshold: 40 });
  return () => observers.forEach(observer => observer.disconnect());
}
