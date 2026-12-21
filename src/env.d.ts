interface ImportMetaEnv {
  readonly VITE_NEON_AUTH_URL?: string;
  readonly VITE_NEON_DATA_API_URL?: string;
  readonly VITE_AUTH_SOCIAL_PROVIDERS?: string;
  readonly VITE_AUTH_MAGIC_LINK?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv & { readonly PROD: boolean };
}