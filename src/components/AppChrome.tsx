import { SiteFooter as SharedSiteFooter, SiteHeader as SharedSiteHeader } from '@tirbeo/design-tokens/kit';
import { ThemeToggle } from './ThemeToggle';

/**
 * The tirbeo.com chrome, reused on every accounts screen.
 *
 * The markup and classes live in the shared kit, so the same 64px sticky
 * header, wordmark, theme control and hairline footer are drawn by MyProfile
 * too — moving between the two apps is a palette-preserving transition, not a
 * different product.
 */
export function SiteHeader() {
  return <SharedSiteHeader themeControl={<ThemeToggle />} />;
}

export function SiteFooter() {
  return <SharedSiteFooter />;
}
