import React, { type ReactNode } from 'react';
import { cn, Skeleton } from '@tirbeo/design-tokens/kit';
import { startOAuth, type OAuthProvider } from '../../lib/oauth';
import { haptic } from '../../lib/haptics';
import { GitHubIcon, GoogleIcon, DiscordIcon } from '../SocialIcons';

/* ═══════════════════════════════════════════════════════════════════════
   Tirbeo Accounts — the shared kit, plus the auth-only pieces

   Buttons, fields, OTP boxes, sheets and the page chrome come from
   @tirbeo/design-tokens/kit — the same module MyProfile imports, so an
   input here and an input in settings are the same control. What is
   defined below is only the auth shell and the provider row, which have
   no counterpart in the settings app.
   ═══════════════════════════════════════════════════════════════════════ */

export * from '@tirbeo/design-tokens/kit';

/* ── Loading plate ────────────────────────────────────────────────────── */

/** The shape the auth card will take — a title, a lede, two 48px fields and
    a 42px pill — so a chunk fetch or a session probe is a waiting card, not
    a blank canvas. */
export function AuthCardSkeleton() {
  return (
    <div className="login-card" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading…</span>
      <header className="login-head">
        <Skeleton className="mx-auto h-[1.15em] w-[62%] rounded-full" />
        <Skeleton className="mx-auto mt-[0.9em] h-[0.85em] w-[84%] rounded-full" />
      </header>
      <div className="login-form space-y-3">
        {/* OAuth provider row — three equal pill buttons */}
        <div className="oauth-list">
          {[0, 1, 2].map((i) => (
            <div key={i} className="oauth-item">
              <Skeleton className="size-[22px] rounded-full" />
              <Skeleton className="mt-1 h-[0.7em] w-[60%] rounded-full" />
            </div>
          ))}
        </div>
        {/* Divider */}
        <div className="or-divider flex items-center gap-3" role="separator">
          <Skeleton className="h-px flex-1 rounded-full" />
          <Skeleton className="h-[0.7em] w-6 rounded-full" />
          <Skeleton className="h-px flex-1 rounded-full" />
        </div>
        {/* Fields */}
        <Skeleton className="h-12 rounded-lg" />
        <Skeleton className="h-12 rounded-lg" />
        {/* Submit */}
        <Skeleton className="mt-1 h-11 rounded-lg" />
      </div>
    </div>
  );
}

/* ── Steppers ─────────────────────────────────────────────────────────── */

/** Range slider with its label and live value. */
export function RangeSlider({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  format,
  disabled,
  className = '',
}: {
  label?: string;
  value: number;
  onChange: (next: number) => void;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  disabled?: boolean;
  className?: string;
}) {
  const id = React.useId();
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  return (
    <div className={className}>
      {label ? (
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <label htmlFor={id} className="tb-label mb-0">
            {label}
          </label>
          {format ? (
            <span className="text-subhead tabular-nums text-text-3">{format(value)}</span>
          ) : null}
        </div>
      ) : null}
      <div className="relative flex h-6 items-center">
        <span aria-hidden className="absolute inset-x-0 h-1 rounded-full bg-track" />
        <span
          aria-hidden
          className="absolute left-0 h-1 rounded-full bg-accent"
          style={{ width: `${pct}%` }}
        />
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className="tb-range relative h-6 w-full"
        />
      </div>
    </div>
  );
}

/* ── OAuth ────────────────────────────────────────────────────────────── */

export const OAUTH: { id: OAuthProvider; name: string; fill: string; hover: string; icon: ReactNode }[] = [
  { id: 'google', name: 'Google', fill: '#4285F6', hover: '#3179E3', icon: <GoogleIcon className="size-[22px]" /> },
  { id: 'github', name: 'GitHub', fill: '#24292F', hover: '#15191D', icon: <GitHubIcon className="size-[22px] text-fg" /> },
  { id: 'discord', name: 'Discord', fill: '#5865F2', hover: '#4752C4', icon: <DiscordIcon className="size-[22px] text-[#5865F2]" /> },
];

/**
 * Compact 3-up provider buttons — provider glyph over the provider name,
 * all three on one row (see .oauth-list in index.css).
 */
export function OAuthRow({ disabled = false }: { disabled?: boolean }) {
  return (
    <div className="oauth-list">
      {OAUTH.map((p) => (
        <button
          key={p.id}
          type="button"
          disabled={disabled}
          onClick={() => { haptic("light"); startOAuth(p.id); }}
          aria-label={`Continue with ${p.name}`}
          className="oauth-item"
        >
          <span className="oauth-ico" aria-hidden="true">{p.icon}</span>
          <span className="oauth-label">{p.name}</span>
        </button>
      ))}
    </div>
  );
}

/** Divider with a centred label. */
export function OrDivider({ label = 'or' }: { label?: string }) {
  return (
    <div className="or-divider flex items-center gap-3" role="separator">
      <span className="h-px flex-1 bg-divider" />
      <span className="text-caption1 font-medium tracking-[0.01em] text-text-3">
        {label}
      </span>
      <span className="h-px flex-1 bg-divider" />
    </div>
  );
}

/* ── Brand ────────────────────────────────────────────────────────────── */

/** The Tirbeo wordmark. `onCanvas` swaps between the two ink cuts so the
    mark stays legible when the page flips light. */
export function BrandMark({
  size = 'md',
  className = '',
  onCanvas = false,
}: {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onCanvas?: boolean;
}) {
  const glyph = { sm: 'h-[1.4em]', md: 'h-[1.8em]', lg: 'h-[2.2em]' }[size];
  const shared = {
    alt: 'Tirbeo',
    width: 600,
    height: 200,
    decoding: 'async' as const,
  };
  if (!onCanvas) {
    return <img {...shared} src="/logo-white.webp" className={cn('w-auto object-contain', glyph, className)} />;
  }
  return (
    <>
      <img {...shared} src="/logo-dark.webp" className={cn('brand-mark brand-mark--ink w-auto object-contain', glyph, className)} />
      <img {...shared} src="/logo-white.webp" className={cn('brand-mark brand-mark--paper w-auto object-contain', glyph, className)} />
    </>
  );
}

/**
 * Auth frame — a bare column on the shared canvas. The app shell (App.tsx)
 * owns the header, centring and footer; this only lays out the form.
 */
export function AuthShell({
  title,
  subtitle,
  kicker,
  children,
  footer,
  wide = false,
  step,
  onBack,
  className = '',
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  kicker?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  step?: { index: number; total: number; label?: string };
  onBack?: () => void;
  className?: string;
}) {
  return (
    <div className={cn('login-card animate-fade-in', className)} data-wide={wide || undefined}>
      {(step || onBack) ? (
        <div className="wizard-rail">
          <div className={cn('wizard-row', !step && 'wizard-row--back-only')}>
            <div
              className="wizard-segs"
              role="progressbar"
              aria-valuenow={step?.index}
              aria-valuemin={1}
              aria-valuemax={step?.total}
              aria-label={step?.label ? `${step.label} — step ${step?.index} of ${step?.total}` : undefined}
            >
              {Array.from({ length: step?.total ?? 0 }, (_, i) => (
                <i key={i} className={cn('wizard-seg', i < (step?.index ?? 0) && 'is-done')} />
              ))}
            </div>
            {onBack ? (
              <button type="button" onClick={onBack} className="wizard-back">
                <svg viewBox="0 0 16 16" aria-hidden className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10 3.5 5.5 8 10 12.5" />
                </svg>
                Back
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {(kicker || title || subtitle) ? (
        <header className="login-head">
          {kicker ? <p className="login-kicker mt-0">{kicker}</p> : null}
          {title ? <h1 className={cn('tb-heading', kicker ? 'mt-[0.42em]' : 'mt-0')}>{title}</h1> : null}
          {subtitle ? <p className="tb-sub mt-[0.7em]">{subtitle}</p> : null}
        </header>
      ) : null}
      <div className="login-form">
        {children}
        {footer ? <div className="login-terms">{footer}</div> : null}
      </div>
    </div>
  );
}
