export const getPlatform = (): string => {
  try {
    const cap = (window as any).Capacitor;
    if (cap && typeof cap.getPlatform === 'function') {
      return cap.getPlatform(); // 'ios' | 'android' | 'web'
    }
    // Fallback detection
    if (/android/i.test(navigator.userAgent)) return 'android';
    if (/iPad|iPhone|iPod/.test(navigator.userAgent) && !('MSStream' in window)) return 'ios';
    return 'web';
  } catch {
    return 'web';
  }
};

export const isNative = (): boolean => {
  const p = getPlatform();
  return p !== 'web';
};