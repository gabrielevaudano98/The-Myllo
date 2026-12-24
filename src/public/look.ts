// «Aspetto del PDF» on the customer page: same colour, layout and lettering as the company's PDF.
// The default look sets nothing, so the page keeps its own tokens. Custom properties set from script are
// allowed by the CSP and only ever receive colours computed here (never text from the payload).
import { contrast, DEFAULT_PDF_STYLE, hexToRgb, mix, pdfPalette, readableOn, rgbToHex, samePdfStyle, type PdfStyle } from '../domain/pdfStyle.ts';

export function applyLook(root: HTMLElement, look: PdfStyle) {
  root.dataset.template = look.template;
  root.dataset.font = look.font;
  if (samePdfStyle({ ...look, logoSize: 'm' }, DEFAULT_PDF_STYLE)) return;
  const dark = document.documentElement.classList.contains('dark');
  const surface = getComputedStyle(root).getPropertyValue('--color-sunken').trim();
  const background = /^#[0-9a-f]{6}$/i.test(surface) ? hexToRgb(surface) : dark ? hexToRgb('#1c2b28') : hexToRgb('#eceee6');
  const palette = pdfPalette(look);
  root.style.setProperty('--look-accent', rgbToHex(readableOn(hexToRgb(look.color), background, dark ? [255, 255, 255] : [0, 0, 0])));
  root.style.setProperty('--look-fill', rgbToHex(palette.fill));
  root.style.setProperty('--look-on-fill', rgbToHex(palette.onFill));
  // Away from the text colour, so the button stays readable while it answers to the pointer.
  root.style.setProperty('--look-fill-hover', rgbToHex(mix(palette.fill, contrast(palette.onFill, [0, 0, 0]) > contrast(palette.onFill, [255, 255, 255]) ? [0, 0, 0] : [255, 255, 255], .15)));
}
