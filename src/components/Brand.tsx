// Brand lockup: own module so the sign-in screen does not pull the workspace header
// (and with it the offline engine) into its first download (#58 C2).
/* The mark is an "M" signed in one line, whose last stroke turns up in ochre like the tick on an
   accepted quote. One oval nib (round strokes squashed by the matrix) draws both the mark and the
   lettering, so they share slant, contrast and terminals without depending on a font.
   Mark and word are one drawing so their feet stay on the same baseline at any size. Ink comes from
   CSS to follow the light, dark and petrol surfaces. The ochre stroke goes first, behind the M.
   Keep the mark in step with public/mark.svg (favicon and PWA icon). */
export function Brand() {
  return <div className="brand">
    <svg className="brand-lockup" viewBox="1.3 5.2 197.3 67.2" role="img" aria-label="Myllo">
      <g fill="none" stroke="currentColor" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round">
        <g transform="matrix(.92 -.139 -.139 .76 0 0)">
          <path className="brand-accent" d="M54.6 81.3 72.5 47"/>
          <path d="M18.3 74.7 20.8 19.3 35.9 60.8 48.9 21.7 54.6 81.3"/>
        </g>
        <path strokeWidth="7.8" transform="translate(2) matrix(.92 -.139 -.139 .76 0 0)" d="M96.1 59.3L94.8 90.3L95.2 80.9C95.7 68.4 101.4 61.2 107.3 62.3C112.2 63.1 113.9 67.2 113.6 74.8L112.8 93.6L113.2 84.2C113.7 71.6 119.4 64.5 125.3 65.5C130.1 66.4 131.9 70.5 131.6 78L130.8 96.8M145.7 69.1L144.9 87.6C144.6 95.6 147 100.1 151.7 101C157.1 102 162.7 95.6 163.2 83M163.7 72.4L162.4 102.6C162 114.4 156.7 118.6 149.4 117.3C146.5 116.8 144.3 115.8 142.5 114.5M177.5 57.2L175.6 105M190.9 59.7L189 107.5M223.1 98.7C223.5 89.9 219.4 82.7 213.3 81.6C207.2 80.5 202.6 86.1 202.2 94.9C201.8 103.7 206 110.9 212.1 112C218.1 113.1 222.8 107.5 223.1 98.7Z"/>
      </g>
    </svg>
  </div>;
}
