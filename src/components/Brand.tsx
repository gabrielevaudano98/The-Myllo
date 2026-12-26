// Brand lockup: own module so the sign-in screen does not pull the workspace header
// (and with it the offline engine) into its first download (#58 C2).
/* The mark is an "M" signed with one oval nib (round strokes squashed by the matrix): a curled
   entry, then the last leg completed in ochre by a tick, as on an accepted quote.
   The word is outlines from Marcellus (SIL OFL 1.1), spaced by eye: no font is loaded.
   Mark and word are one drawing so their feet stay on the same baseline at any size. Ink comes from
   CSS to follow the light, dark and petrol surfaces. Keep the mark in step with public/mark.svg
   (favicon and PWA icon). */
export function Brand() {
  return <div className="brand">
    <svg className="brand-lockup" viewBox="0 5 210 68" role="img" aria-label="Myllo">
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" transform="matrix(.927 -.117 -.117 .813 0 0)">
        <path strokeWidth="7.6" d="M8.2 26.5C8.7 17.4 13.5 12.9 19.3 15.9C23.3 18.2 25.1 23.4 27 28.6L35.8 53.2L46.3 24.6C48.1 19.6 52 20.6 52.7 26.8L53.5 42.9M19.2 16.4L17.7 67.9"/>
        <path className="brand-accent" strokeWidth="7.6" d="M54.2 57.4L54.9 73C63.2 68.9 69 59.2 70 45.8"/>
      </g>
      <path fill="currentColor" transform="scale(.02)" d="M4150 2800q13-19 30-56 16-37 26-94 13-83 29-187 16-104 33-218 17-113 34-233 18-119 34-234 16-116 30-223 15-107 27-196 12-89 20-155 7-66 11-99h150l746 1394 740-1394h112l195 1408q8 67 18 114 9 48 19 81 9 34 18 56 9 22 17 36v5h-299v-5q6-13 12-42 5-30 5-72 0-15-1-31-1-16-4-35l-150-1136-700 1316-82-9-704-1319q-41 281-72 520-13 102-26 203-13 101-23 189-10 88-16 155-6 67-6 99 0 40 2 71 3 31 5 52 4 25 7 44h-237zM7138 2791l-417-913q-22-52-49-100-26-48-49-86-23-38-41-64-17-25-23-32v-5h310v5q-2 6-3 18-2 11-2 21 0 37 12 81 11 45 42 111l327 711 299-702q19-43 38-96 20-52 20-105 0-15-2-26-3-10-5-13v-5h213v5q-21 22-54 80-32 57-69 144l-566 1347q-19 43-38 96-20 52-20 105 0 16 3 26 2 10 4 13v5h-221v-5q22-22 55-79 32-56 69-141zM8006 1496q0-101-3-176-3-75-8-130-4-54-10-91-7-37-14-62v-4h274v4q-7 25-13 62-6 37-11 91-4 55-7 130-2 75-2 176v845q0 101 2 177 3 75 7 129 5 55 11 92 6 36 13 61v5h-274v-5q7-25 14-61 6-37 10-92 5-54 8-129 3-76 3-177zM8615 1496q0-101-3-176-2-75-7-130-4-54-10-91-7-37-14-62v-4h274v4q-7 25-13 62-6 37-11 91-5 55-7 130-2 75-2 176v845q0 101 2 177 2 75 7 129 5 55 11 92 6 36 13 61v5h-274v-5q7-25 14-61 6-37 10-92 5-54 7-129 3-76 3-177zM9094 2196q0-134 50-249 50-114 137-198 87-84 206-132 118-47 255-47 134 0 252 44 118 45 205 126 88 82 138 200 51 117 51 263 0 122-43 235-43 112-126 199-83 86-203 138-120 51-277 51-133 0-250-44-117-43-205-125-88-82-139-199-51-117-51-262zM9767 2740q84 0 154-33 71-34 122-96 51-63 79-153 29-90 29-204 0-128-28-238-27-110-81-190-54-80-136-125-81-45-190-45-85 0-155 33-69 32-121 94-52 62-80 151-28 90-28 204 0 128 27 238 28 110 83 191 54 81 135 127 82 46 190 46z"/>
    </svg>
  </div>;
}
