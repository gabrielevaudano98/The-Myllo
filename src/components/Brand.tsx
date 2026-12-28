// Brand lockup: own module so the sign-in screen does not pull the workspace header
// (and with it the offline engine) into its first download (#58 C2).
/* The mark is four paint samples, one of them a round ochre one; their corners follow the round
   letters of the word. The word is drawn with one round pen, after the shapes of Bagel Fat One at a
   lighter weight: no font is loaded. Ink comes from CSS to follow the light, dark and petrol
   surfaces. Keep the mark in step with public/mark.svg (favicon and PWA icon) and the notification
   images in public/assets. */
export function Brand() {
  return <div className="brand">
    <svg className="brand-lockup" viewBox="0 -1 393 108" role="img" aria-label="Myllo">
      <g fill="currentColor">
        <rect width="47" height="47" rx="14"/>
        <rect x="53" y="53" width="47" height="47" rx="14"/>
      </g>
      <path className="brand-word" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" d="M151 79L151 33C151 13 166.3 13 170.6 27C173.2 40 177.5 73.5 184 73.5C190.5 73.5 194.8 40 197.4 27C201.7 13 217 13 217 33L217 79M236.5 36.6C244.5 47.6 249.5 62.9 270 64.6M274.5 36.6C278.5 47.6 275.5 59.5 272 72.2C267 97.7 245 100.2 239 87.5M297.5 13.5L297.5 79M320.5 13.5L320.5 79M386.5 57.8C386.5 71.4 377.9 79.8 364 79.8C350.1 79.8 341.5 71.4 341.5 57.8C341.5 44.2 350.1 35.8 364 35.8C377.9 35.8 386.5 44.2 386.5 57.8Z"/>
      <rect className="brand-tint" y="53" width="47" height="47" rx="14"/>
      <circle className="brand-accent" cx="76.5" cy="23.5" r="24"/>
    </svg>
  </div>;
}
