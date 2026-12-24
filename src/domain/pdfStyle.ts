import type { PdfStyle } from '../../types';

/**
 * «Aspetto del PDF»: how the company's documents look. Pure, shared by the PDF generator, the settings
 * screen and the customer page, so the three always show the same choice. The style only changes
 * colours, lettering and decoration: texts, amounts, order and legal parts are the same in every style.
 */
export type { PdfStyle };
export type Rgb = [number, number, number];

export const DEFAULT_PDF_STYLE: Readonly<PdfStyle> = Object.freeze({ template: 'classico', color: '#0f4a42', font: 'elegante', logoSize: 'm' });

/** Complete looks: a layout with its own colour and lettering, ready to use or to adjust. */
export const PDF_TEMPLATES: readonly { value: PdfStyle['template']; label: string; hint: string; color: string; font: PdfStyle['font'] }[] = [
  { value: 'classico', label: 'Classico', hint: 'Testata bianca, colore nei dettagli.', color: '#0f4a42', font: 'elegante' },
  { value: 'fascia', label: 'Moderno', hint: 'Testata piena di colore.', color: '#1f4e8c', font: 'moderno' },
  { value: 'essenziale', label: 'Minimalista', hint: 'Solo linee sottili, poco inchiostro.', color: '#2b2f33', font: 'moderno' },
  { value: 'laterale', label: 'Alternativo', hint: 'Striscia di colore sul lato, titolo a sinistra.', color: '#b4531a', font: 'moderno' },
  { value: 'centrato', label: 'Elegante', hint: 'Testata al centro, come una carta intestata.', color: '#6b3f7c', font: 'tradizionale' },
  { value: 'riquadri', label: 'Tecnico', hint: 'Riquadri e tabella a griglia.', color: '#2f6f3e', font: 'moderno' },
];
export const PDF_COLORS: readonly { value: string; label: string }[] = [
  { value: '#0f4a42', label: 'Petrolio' },
  { value: '#1f4e8c', label: 'Blu' },
  { value: '#2f6f3e', label: 'Verde' },
  { value: '#a3302b', label: 'Rosso' },
  { value: '#b4531a', label: 'Terracotta' },
  { value: '#e0a526', label: 'Ocra' },
  { value: '#6b3f7c', label: 'Viola' },
  { value: '#2b2f33', label: 'Grafite' },
];
export const PDF_FONTS: readonly { value: PdfStyle['font']; label: string }[] = [
  { value: 'elegante', label: 'Misto' },
  { value: 'moderno', label: 'Lineare' },
  { value: 'tradizionale', label: 'Tradizionale' },
];
export const PDF_LOGO_SIZES: readonly { value: PdfStyle['logoSize']; label: string }[] = [
  { value: 's', label: 'Piccolo' },
  { value: 'm', label: 'Medio' },
  { value: 'l', label: 'Grande' },
];
/** Logo box in millimetres; the medium one is the box used before the choice existed. */
export const PDF_LOGO_BOXES: Record<PdfStyle['logoSize'], { width: number; height: number }> = {
  s: { width: 28, height: 11 }, m: { width: 40, height: 16 }, l: { width: 60, height: 24 },
};

const HEX = /^#[0-9a-f]{6}$/;
const oneOf = <T extends string>(options: readonly { value: T }[], value: unknown, fallback: T): T =>
  options.some(option => option.value === value) ? value as T : fallback;

/** Any stored value (absent, partial, written by another version) as a complete, safe style. */
export function normalizePdfStyle(value: unknown): PdfStyle {
  const style = (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as Partial<Record<keyof PdfStyle, unknown>>;
  const color = typeof style.color === 'string' ? style.color.trim().toLowerCase() : '';
  return {
    template: oneOf(PDF_TEMPLATES, style.template, DEFAULT_PDF_STYLE.template),
    color: HEX.test(color) ? color : DEFAULT_PDF_STYLE.color,
    font: oneOf(PDF_FONTS, style.font, DEFAULT_PDF_STYLE.font),
    logoSize: oneOf(PDF_LOGO_SIZES, style.logoSize, DEFAULT_PDF_STYLE.logoSize),
  };
}

export const samePdfStyle = (a: PdfStyle, b: PdfStyle) =>
  a.template === b.template && a.color === b.color && a.font === b.font && a.logoSize === b.logoSize;

const presetOf = (template: PdfStyle['template']) => PDF_TEMPLATES.find(item => item.value === template) ?? PDF_TEMPLATES[0];

/** The template as it comes, with its own colour and lettering. The logo size belongs to the logo, not to the template. */
export const templatePreset = (style: PdfStyle, template = style.template): PdfStyle => {
  const { color, font } = presetOf(template);
  return { template, color, font, logoSize: style.logoSize };
};

/** Another template: what the user has not touched follows it, a colour or lettering chosen by hand stays. */
export function withTemplate(style: PdfStyle, template: PdfStyle['template']): PdfStyle {
  const from = presetOf(style.template);
  const to = presetOf(template);
  return { ...style, template, color: style.color === from.color ? to.color : style.color, font: style.font === from.font ? to.font : style.font };
}

export const hexToRgb = (hex: string): Rgb => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)) as Rgb;
export const rgbToHex = (rgb: Rgb) => `#${rgb.map(channel => channel.toString(16).padStart(2, '0')).join('')}`;
export const mix = (from: Rgb, to: Rgb, amount: number) => from.map((channel, i) => Math.round(channel + (to[i] - channel) * amount)) as Rgb;

/** WCAG 2 contrast ratio. */
export function contrast(a: Rgb, b: Rgb): number {
  const luminance = (rgb: Rgb) => {
    const [r, g, bl] = rgb.map(channel => { const v = channel / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * bl;
  };
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + .05) / (low + .05);
}

/** `color`, moved towards `target` only as much as needed to reach `ratio` on `background`. */
export function readableOn(color: Rgb, background: Rgb, target: Rgb, ratio = 4.5): Rgb {
  for (let step = 0; step < 20; step++) {
    const candidate = mix(color, target, step / 20);
    if (contrast(candidate, background) >= ratio) return candidate;
  }
  return target;
}

export interface PdfPalette {
  ink: Rgb; muted: Rgb; rule: Rgb; hairline: Rgb;
  /** Accent for texts and rules on white (and on `tint`): always readable. */
  petrol: Rgb;
  /** Short mark under the document title. */
  ochre: Rgb;
  /** Pale background of the headline total. */
  ivory: Rgb;
  /** Filled areas and the text on them. */
  fill: Rgb; onFill: Rgb; onFillMuted: Rgb;
}

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const DARK: Rgb = [24, 27, 31];
// The Myllo palette adapted for print (#46): near-black petrol ink, ochre as brand mark, ivory behind the headline total.
const MYLLO = {
  ink: [19, 46, 42], muted: [77, 96, 91], petrol: [15, 74, 66], ochre: [153, 90, 28], rule: [150, 164, 158], hairline: [214, 220, 212], ivory: [244, 241, 231],
} satisfies Record<string, Rgb>;
// Neutral greys for every other colour.
const NEUTRAL = { ink: [28, 31, 35], muted: [84, 90, 97], rule: [155, 160, 166], hairline: [217, 220, 224] } satisfies Record<string, Rgb>;

export function pdfPalette(style: PdfStyle): PdfPalette {
  const color = hexToRgb(style.color);
  // Text on the filled areas: white when it reads well, dark ink on light colours, else a darker fill.
  const light = contrast(WHITE, color) >= 4.5;
  const dark = !light && contrast(DARK, color) >= 4.5;
  const fill = light || dark ? color : readableOn(color, WHITE, BLACK);
  const onFill = dark ? DARK : WHITE;
  const filled = { fill, onFill, onFillMuted: readableOn(mix(onFill, fill, .2), fill, onFill) };
  if (style.color === DEFAULT_PDF_STYLE.color) return { ...MYLLO, ...filled };
  const ivory = mix(WHITE, color, .08);
  const accent = readableOn(color, ivory, BLACK);
  return { ...NEUTRAL, petrol: accent, ochre: color, ivory, ...filled };
}
