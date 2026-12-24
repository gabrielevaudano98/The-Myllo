// Brand mark and wordmark: own module so the sign-in screen does not pull the workspace header
// (and with it the offline engine) into its first download (#58 C2).
/* The mark: an "M" written in one go like a signature on a quote. Rising strokes are wide like a
   brush, falling strokes thin like a pen; the last stroke rises in ochre (paint, and growth).
   Transparent, ink from CSS so it follows the light, dark and petrol surfaces. Keep in step with
   public/mark.svg (favicon and PWA icon). */
export function BrandMark() {
  return <svg className="brand-mark" viewBox="0 0 64 64" width="40" height="40" aria-hidden="true" focusable="false">
    <g fill="none" stroke="currentColor" strokeLinecap="round">
      <path strokeWidth="8" d="M8 52 26 13M23 52 41 11"/>
      <path strokeWidth="3.5" d="M26 13 23 52M41 11 38 52"/>
      <path className="brand-mark-accent" strokeWidth="8" d="M38 52 57 21"/>
    </g>
  </svg>;
}

/* Wordmark drawn as strokes (same arch as the mark's "m"), so it looks the same on every
   platform without depending on a font, and takes its colour from the surrounding text. */
export function Brand() {
  return <div className="brand">
    <BrandMark/>
    <svg className="brand-wordmark" viewBox="-0.5 0 96 46" role="img" aria-label="Myllo">
      <g fill="none" stroke="currentColor" strokeWidth="5.5">
        <path d="M2.5 33V22a6 6 0 0 1 12 0v11m0-11a6 6 0 0 1 12 0v11"/>
        <path d="M35 13v9a6 6 0 0 0 12 0v-9m0 9v14a6 6 0 0 1-6 6h-4"/>
        <path d="M57 3v30M67.5 3v30"/>
        <circle cx="84.5" cy="23" r="7.5"/>
      </g>
    </svg>
  </div>;
}
