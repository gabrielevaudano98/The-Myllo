interface ImportMetaEnv {
  readonly VITE_NEON_AUTH_URL?: string;
  readonly VITE_NEON_DATA_API_URL?: string;
  readonly VITE_AUTH_SOCIAL_PROVIDERS?: string;
  readonly VITE_AUTH_MAGIC_LINK?: string;
  /** Public VAPID key of the notifications. Absent = the feature is not switched on. */
  readonly VITE_PUSH_PUBLIC_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv & { readonly PROD: boolean };
}