import { useEffect, useSyncExternalStore } from 'react';
import { haptic } from '../lib/haptics';
import { Auto, LightMode, Moon } from '@tirbeo/design-tokens';
import {
  applyTheme,
  readTheme,
  subscribeTheme,
  DEFAULT_THEME,
  type ThemeId,
} from '../lib/theme';

const ORDER: ThemeId[] = ['system', 'light', 'dark'];
/* One fixed box for all three states — the symbols differ in aspect ratio, so
   sizing them through the text line made Auto look small and Light huge. */
const ICON = { system: Auto, light: LightMode, dark: Moon };
const LABEL = { system: 'Auto', dark: 'Dark', light: 'Light' };

/**
 * The landing header's theme control — same order, icon and hit area.
 *
 * The saved choice lives in localStorage, so it is read through
 * useSyncExternalStore: a tablet open on the landing page and this app share
 * the same `tirbeo:theme` key and flip together.
 */
export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribeTheme, readTheme, () => DEFAULT_THEME);

  // Correct a stale data-theme (e.g. a choice saved by another Tirbeo app on
  // the same origin) even when nothing dispatches a change.
  useEffect(() => {
    applyTheme(readTheme());
  }, []);

  function cycle() {
    const next = ORDER[(ORDER.indexOf(theme) + 1) % ORDER.length];
    applyTheme(next);
  }

  const Icon = ICON[theme];

  return (
    <button
      type="button"
      onClick={() => {
        haptic('light');
        cycle();
      }}
      aria-label={`Theme: ${LABEL[theme]}. Click to change.`}
      title={`Theme: ${LABEL[theme]}`}
      className="icon-btn"
    >
      <Icon className="size-[19px]" />
    </button>
  );
}
