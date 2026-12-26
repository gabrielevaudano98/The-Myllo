// Brand lockup: own module so the sign-in screen does not pull the workspace header
// (and with it the offline engine) into its first download (#58 C2).
/* The mark is an "M" signed with one oval nib (round strokes squashed by the matrix): a curled
   entry, then the last leg completed in ochre by a tick, as on an accepted quote.
   The word is outlines from Fraunces (SIL OFL 1.1), re-spaced and with shorter ascenders: no font is
   loaded.
   Mark and word are one drawing so their feet stay on the same baseline at any size. Ink comes from
   CSS to follow the light, dark and petrol surfaces. Keep the mark in step with public/mark.svg
   (favicon and PWA icon). */
export function Brand() {
  return <div className="brand">
    <svg className="brand-lockup" viewBox="0 5 192 68" role="img" aria-label="Myllo">
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" transform="matrix(.927 -.117 -.117 .813 0 0)">
        <path strokeWidth="7.6" d="M8.2 26.5C8.7 17.4 13.5 12.9 19.3 15.9C23.3 18.2 25.1 23.4 27 28.6L35.8 53.2L46.3 24.6C48.1 19.6 52 20.6 52.7 26.8L53.5 42.9M19.2 16.4L17.7 67.9"/>
        <path className="brand-accent" strokeWidth="7.6" d="M54.2 57.4L54.9 73C63.2 68.9 69 59.2 70 45.8"/>
      </g>
      <path fill="currentColor" transform="scale(.04)" d="M1972 854v421q0 26 4 37 5 12 18 17l20 7q20 12 20 34 0 36-36 36h-214q-18 0-29-10-10-9-10-26 0-14 6-23 6-9 18-16l19-6q13-4 18-15 6-10 6-35v-291q0-21-6-30-5-9-18-13l-28-2q-13-6-19-14-6-8-6-19 0-14 9-24 8-9 29-17l95-36q25-9 40-13 14-4 26-4 18 0 28 12 10 11 10 30zM1955 1006l-34-40 27-27q68-70 125-100 58-30 111-30 73 0 117 48 43 49 43 136v282q0 26 5 37 5 12 18 17l20 7q20 12 20 34 0 36-36 36h-213q-36 0-36-36 0-22 20-34l20-7q13-5 18-17 5-11 5-37v-242q0-52-24-79-23-27-63-27-28 0-59 14-30 14-63 44zM2328 1006l-34-40 26-27q68-70 126-100 58-30 111-30 73 0 116 48 44 49 44 136v282q0 25 6 35 5 10 18 15l19 6q11 8 18 16 6 9 6 23 0 17-10 26-11 10-30 10h-213q-37 0-37-36 0-22 21-34l20-7q13-5 17-17 5-11 5-37v-242q0-52-23-79-24-27-63-27-28 0-59 14-31 14-63 45zM3181 1325l-97 157-225-532q-10-24-19-33-9-10-31-19-14-8-19-16-5-8-5-20 0-19 11-29 10-11 28-11h245q18 0 28 10 10 9 10 26 0 14-8 22-7 8-22 15l-19 7q-19 7-23 23-5 16 6 43zM3044 1549l50-124 36-76 145-383q9-24 5-40-4-16-25-25l-21-6q-15-7-21-15-6-8-6-22 0-17 11-26 11-10 30-10h155q19 0 29 10 11 9 11 26 0 12-5 20-6 8-20 17-23 10-34 24-10 13-25 49l-231 573q-28 70-56 111-28 41-62 59-33 18-78 18-71 0-111-41-40-41-40-102 0-38 17-60 18-22 50-22 24 0 39 13 15 13 28 49l10 27q6 25 17 34 10 9 26 9 15 0 27-8 12-8 24-27 12-20 25-52zM3678 481v794q0 25 5 35 5 11 18 15l19 6q12 7 18 16 7 9 7 23 0 17-11 26-10 10-29 10h-215q-18 0-29-10-10-9-10-26 0-14 6-23 6-9 18-16l19-6q13-4 18-15 6-10 6-35v-672q0-20-6-28-5-9-18-13l-28-2q-13-5-19-13-6-7-6-18 0-13 8-22 9-9 29-16l96-34q25-9 40-12 14-4 26-4 18 0 28 11 10 11 10 29zM4013 481v794q0 25 5 35 6 11 18 15l19 6q12 7 18 16 7 9 7 23 0 17-11 26-10 10-29 10h-215q-18 0-29-10-10-9-10-26 0-14 6-23 6-9 18-16l19-6q13-4 18-15 6-10 6-35v-672q0-20-6-28-5-9-18-13l-27-2q-14-5-20-13-6-7-6-18 0-13 9-22 8-9 29-16l96-34q25-9 39-12 14-4 26-4 18 0 28 11 10 11 10 29zM4426 809q89 0 157 39 68 39 106 108 38 69 38 159 0 85-39 154-39 69-108 109-69 40-160 40-90 0-158-39-67-39-105-108-38-69-38-159 0-86 39-154 38-69 107-109 70-40 161-40zM4472 1331q37-7 61-40 23-33 30-85 6-52-8-119-15-72-42-117-27-46-63-64-36-19-76-11-37 8-61 40-24 33-30 85-6 52 8 120 15 72 42 117 27 45 63 64 36 18 76 10z"/>
    </svg>
  </div>;
}
