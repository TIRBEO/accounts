/* The one thing worth carrying between auth screens is the address the person
   just typed. Passwords and one-time codes are never written here — they live
   in component state for as long as the screen is open and are dropped when it
   closes. sessionStorage (not localStorage) keeps the address for this tab and
   lets it go when the browser session ends. */
const KEY = 'tirbeo:auth:last-email';

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

export function rememberAuthEmail(email: string): void {
  const value = normalize(email);
  if (!value || !value.includes('@')) return;
  try {
    sessionStorage.setItem(KEY, value);
  } catch {
    /* private mode / storage disabled — the in-memory form still works */
  }
}

export function readAuthEmail(): string {
  try {
    return sessionStorage.getItem(KEY) || '';
  } catch {
    return '';
  }
}

export function forgetAuthEmail(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing to clean up */
  }
}
