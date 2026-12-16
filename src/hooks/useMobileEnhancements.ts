import { useEffect } from 'react';
import { getPlatform, isNative } from '../utils';

export const useMobileEnhancements = () => {
  useEffect(() => {
    try {
      const native = isNative();
      if (native) {
        document.documentElement.classList.add('is-native');
      } else {
        document.documentElement.classList.remove('is-native');
      }

      // Ensure theme-color meta matches the runtime; this helps status bar coloring on Android / PWAs
      const meta = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement | null;
      if (meta) {
        // choose a darker color for native to match header
        const color = native ? '#0c4a6e' : '#0ea5e9';
        meta.setAttribute('content', color);
      }

      // Example: You could initialize Capacitor native plugins here via dynamic imports.
      // We avoid importing Capacitor plugins eagerly so the web build stays clean.
      // If running on native and you want to call StatusBar plugin, do a dynamic import:
      // if (native) { import('@capacitor/status-bar').then(mod => mod.setBackgroundColor({ color: '#0c4a6e' })); }

      // Provide a CSS hook for platform-specific styles
      document.documentElement.setAttribute('data-platform', getPlatform());
    } catch (e) {
      // no-op: let any errors bubble in dev for visibility
      // But avoid crashing in production
      // eslint-disable-next-line no-console
      console.warn('[mobile] enhancement failed', e);
    }
  }, []);
};