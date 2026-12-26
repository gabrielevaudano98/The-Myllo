// Brand lockup: own module so the sign-in screen does not pull the workspace header
// (and with it the offline engine) into its first download (#58 C2).
/* The mark is an "M" signed with one oval nib (round strokes squashed by the matrix): a curled
   entry, then the last leg completed in ochre by a tick, as on an accepted quote.
   The word is outlines from Outfit (SIL OFL 1.1), spaced by eye: no font is loaded.
   Mark and word are one drawing so their feet stay on the same baseline at any size. Ink comes from
   CSS to follow the light, dark and petrol surfaces. Keep the mark in step with public/mark.svg
   (favicon and PWA icon). */
export function Brand() {
  return <div className="brand">
    <svg className="brand-lockup" viewBox="0 5 197 68" role="img" aria-label="Myllo">
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" transform="matrix(.927 -.117 -.117 .813 0 0)">
        <path strokeWidth="7.6" d="M8.2 26.5C8.7 17.4 13.5 12.9 19.3 15.9C23.3 18.2 25.1 23.4 27 28.6L35.8 53.2L46.3 24.6C48.1 19.6 52 20.6 52.7 26.8L53.5 42.9M19.2 16.4L17.7 67.9"/>
        <path className="brand-accent" strokeWidth="7.6" d="M54.2 57.4L54.9 73C63.2 68.9 69 59.2 70 45.8"/>
      </g>
      <path fill="currentColor" transform="scale(.02)" d="M4150 2805v-1700h162l720 1183h-110l720-1183h161v1700h-230v-1296l54 15-568 933h-162l-568-933 51-15v1296zM6582 2815l-504-1174h245l375 919h-79l395-919h244l-543 1174zM6249 3292l343-703 123 226-221 477zM7518 2805v-1749h221v1749zM8052 2805v-1749h221v1749zM9142 2830q-171 0-308-81-138-81-218-220-81-138-81-309 0-169 81-305 80-136 218-217 137-81 308-81 169 0 308 80 138 79 219 216 81 138 81 307 0 171-81 309-81 139-219 220-139 81-308 81zM9142 2616q110 0 196-51 86-51 135-141 49-89 49-204 0-113-50-201-51-89-135-139-85-50-195-50-110 0-196 50-86 50-134 139-49 88-49 201 0 115 49 204 48 90 134 141 86 51 196 51z"/>
    </svg>
  </div>;
}
