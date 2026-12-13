import { useCallback, useEffect, useState } from 'react';
import {
  applyTheme,
  DARK_MEDIA_QUERY,
  readThemePreference,
  saveThemePreference,
  type ThemePreference,
} from '@/lib/theme';

/**
 * The theme preference (stored in localStorage) and a setter. Keeps the `dark` class on <html>
 * in step, and while the preference is System it follows `prefers-color-scheme` changes live.
 */
export function useTheme(): {
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
} {
  const [preference, setPreferenceState] = useState<ThemePreference>(readThemePreference);

  useEffect(() => {
    const media = window.matchMedia(DARK_MEDIA_QUERY);
    const apply = () => {
      applyTheme(preference, media.matches);
    };
    apply();
    if (preference !== 'system') return undefined;
    media.addEventListener('change', apply);
    return () => {
      media.removeEventListener('change', apply);
    };
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    saveThemePreference(next);
    setPreferenceState(next);
  }, []);

  return { preference, setPreference };
}
