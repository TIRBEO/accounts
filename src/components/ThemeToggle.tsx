import { useEffect, useSyncExternalStore } from 'react';
import { Auto, LightMode, Moon } from '@tirbeo/design-tokens';
import { ThemeControl } from '@tirbeo/design-tokens/kit';
import {
  applyTheme,
  readTheme,
  subscribeTheme,
  DEFAULT_THEME,
  type ThemeId,
} from '../lib/theme';

const ORDER: ThemeId[] = ['system', 'light', 'dark'];
const ICON = { system: Auto, light: LightMode, dark: Moon };
const LABEL = { system: 'Auto', dark: 'Dark', light: 'Light' };

/**
 * The header's theme control — the shared 44px circle MyProfile draws too.
 * The saved choice lives in localStorage, so it is read through
 * useSyncExternalStore and both apps flip together.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => DEFAULT_THEME);

  // Correct a stale data-theme (e.g. a choice saved by another Tirbeo app on
  // the same origin) even when nothing dispatches a change.
  useEffect(() => {
    applyTheme(readTheme());
  }, []);

  const Icon = ICON[theme];

  return (
    <ThemeControl
      label={`Theme: ${LABEL[theme]}. Click to change.`}
      icon={<Icon className="size-5" />}
      onClick={() => {
        const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
        applyTheme(next);
      }}
    />
  );
}
