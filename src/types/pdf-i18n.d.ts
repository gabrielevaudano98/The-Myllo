declare module "../i18n/pdf" {
  export function translateLabel(lang: string | undefined, key: string, replacements?: Record<string, string>): string;
  export function translateHtml(html: string, lang: string | undefined): string;
}

declare module "src/i18n/pdf" {
  export function translateLabel(lang: string | undefined, key: string, replacements?: Record<string, string>): string;
  export function translateHtml(html: string, lang: string | undefined): string;
}