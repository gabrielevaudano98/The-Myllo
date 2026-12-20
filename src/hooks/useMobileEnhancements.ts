import { useEffect } from 'react';
import { getPlatform, isNative } from '../utils';
import { themeColorFor } from '../utils/themeColor';
import type { Theme } from '../utils/theme';
import { logger } from '../services/logger';

const syncThemeColor = () => {
  const theme: Theme = document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColorFor(theme));
};

export const useMobileEnhancements = () => {
  useEffect(() => {
    try {
      const native = isNative();
      if (native) {
        document.documentElement.classList.add('is-native');
      } else {
        document.documentElement.classList.remove('is-native');
      }

      // Example: You could initialize Capacitor native plugins here via dynamic imports.
      // We avoid importing Capacitor plugins eagerly so the web build stays clean.
      // If running on native and you want to call StatusBar plugin, do a dynamic import:
      // if (native) { import('@capacitor/status-bar').then(mod => mod.setBackgroundColor({ color: '#0f4a42' })); }

      // Provide a CSS hook for platform-specific styles
      document.documentElement.setAttribute('data-platform', getPlatform());
    } catch (e) {
      // no-op: let any errors bubble in dev for visibility
      // But avoid crashing in production
      // eslint-disable-next-line no-console
      logger.warn('mobile.enhancement_failed', { error: e });
    }
  }, []);

  // Keep the system bar (meta theme-color) in step with the current Myllo theme,
  // whoever toggles the `dark` class on <html>.
  useEffect(() => {
    syncThemeColor();
    const observer = new MutationObserver(syncThemeColor);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
};
