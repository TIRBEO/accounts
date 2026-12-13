import React, { useEffect, useState } from 'react';
import { SfCheckmarkCircleFill, SfEnvelope } from '@tirbeo/design-tokens';
import { getCurrentUser, apiPost, verifyMagicLink } from '../lib/api';
import { isAllowedRedirectTarget, unwrapHandoffTarget, DEFAULT_DASHBOARD_URL } from '../lib/redirect';
import { haptic } from '../lib/haptics';
import type { ToastType } from '../lib/toast';
import { trackEvent, trackError } from '../lib/telemetry';
import { announceSignIn } from '../hooks/useSession';
import { GitHubIcon, GoogleIcon, DiscordIcon } from './SocialIcons';
import { AuthShell, PrimaryButton, SecondaryButton, Spinner } from './ui/ig-ui';

const PROVIDER_LABELS: Record<string, string> = { github: 'GitHub', google: 'Google', discord: 'Discord' };
const PROVIDER_ICONS: Record<string, React.ReactNode> = {
  github: <GitHubIcon className="size-5.5 text-fg" />,
  google: <GoogleIcon className="size-5.5" />,
  discord: <DiscordIcon className="h-5 w-5 text-[#5865F2]" />,
};

function getParam(key: string): string { return new URLSearchParams(window.location.search).get(key) || ''; }
/** Drop a one-time credential from the address bar. Left alone, a hand-off
    token survives in browser history, in any link copied from the bar, and in
    the referrer of whatever page opens next. */
function scrubParams(...names: string[]) {
  try {
    const q = new URLSearchParams(window.location.search);
    for (const name of names) q.delete(name);
    const rest = q.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`);
  } catch {}
}
function sanitizeTarget(raw: string): string { if (!raw) return DEFAULT_DASHBOARD_URL; const clean = unwrapHandoffTarget(raw); if (isAllowedRedirectTarget(clean)) return clean; return DEFAULT_DASHBOARD_URL; }
const verifiedMagicTokens = new Set<string>();

interface CallbackViewProps { onToast?: (msg: string, type: ToastType) => void; }

export const CallbackView: React.FC<CallbackViewProps> = ({ onToast }) => {
  const [checking, setChecking] = useState(true);
  // Non-empty string means this callback is NOT allowed — holds the plain-language reason.
  const [denied, setDenied] = useState('');
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState('');

  const isMerge = getParam('oauth') === 'merge';
  const mergeMode: 'login' | 'transfer' = getParam('mode') === 'transfer' ? 'transfer' : 'login';
  // Read once, into state: the URL is scrubbed below, and a hand-off token
  // re-read from an emptied query string would silently become ''.
  const [mergeToken] = useState(() => getParam('token'));
  const [magicToken] = useState(() => getParam('magic_token'));
  const provider = getParam('provider') || '';
  const providerLabel = PROVIDER_LABELS[provider] || provider || 'sign-in';
  const redirectTo = sanitizeTarget(getParam('redirect_to'));

  const [magicStatus, setMagicStatus] = useState<'idle' | 'verifying' | 'success' | 'error'>('idle');
  const [magicError, setMagicError] = useState('');

  useEffect(() => {
    if (magicToken) {
      if (verifiedMagicTokens.has(magicToken)) return;
      verifiedMagicTokens.add(magicToken);
      setChecking(true); setMagicStatus('verifying');
      scrubParams('magic_token');
      verifyMagicLink(magicToken).then((res) => {
        if (res.ok) {
          trackEvent('auth.login_success', { metadata: { method: 'magic_link' } });
          setMagicStatus('success'); haptic('success');
          onToast?.(`Magic link verified${res.email ? ' for ' + res.email : ''} — redirecting...`, 'success');
          void announceSignIn();
          setTimeout(() => { window.location.href = redirectTo; }, 900);
        } else {
          // Spent (single-use) is not the end if a session already exists:
          // a mail scanner or a StrictMode second mount can open the link
          // first and burn it, while the real browser still holds a live
          // session cookie. Ask the API who is signed in before showing the
          // expired screen — only a true no-session spent link errors here.
          if (res.error && (res.error.includes('already') || res.code === 'magic_link_spent')) {
            getCurrentUser().then((s) => {
              if (s.ok && s.data) { setMagicStatus('success'); setTimeout(() => { window.location.href = redirectTo; }, 900); }
              else { const msg = res.error || 'This magic link is invalid, expired, or already used.'; setMagicStatus('error'); setMagicError(msg); onToast?.(msg, 'error'); haptic('error'); }
              setChecking(false);
            }); return;
          }
          const msg = res.error || 'This magic link is invalid, expired, or already used. Please request a new one.';
          trackEvent('auth.login_failed', { metadata: { reason: 'magic_link_invalid', method: 'magic_link' } });
          setMagicStatus('error'); setMagicError(msg); onToast?.(msg, 'error'); haptic('error');
        }
        setChecking(false);
      }).catch((err) => { trackError('callback:magic-link-verify', err); setMagicStatus('error'); setMagicError('Could not verify magic link. Please try again.'); setChecking(false); });
      return;
    }
    if (isMerge) { scrubParams('token'); setChecking(false); return; }

    // Explicit denial carried in the callback URL (provider refused / consent denied).
    const deniedParam = getParam('error') || getParam('denied');
    if (deniedParam) { setDenied('This sign-in was not allowed. ' + deniedParam.replace(/[_.-]+/g, ' ').trim()); setChecking(false); return; }
    // Unknown / unsupported provider reaching the callback.
    if (provider && !PROVIDER_LABELS[provider]) { setDenied('We don\'t recognise that sign-in provider, so this request isn\'t allowed.'); setChecking(false); return; }

    let cancelled = false;
    // Verify the session, then hand off automatically. No intermediate step.
    getCurrentUser().then((res) => {
      if (cancelled) return;
      if (res.ok && res.data) {
        // OAuth handoff finished: the API session cookie is live. Provider id
        // only — never the account email.
        trackEvent('auth.oauth_complete', { metadata: { provider: provider || 'unknown' } });
        window.location.href = redirectTo; return;
      }
      trackEvent('auth.login_failed', { metadata: { reason: 'callback_session_missing', provider: provider || 'unknown' } });
      const block = (res as { block?: { kind?: string; reason?: string | null } }).block;
      if (block) {
        const kind = block.kind === 'banned' ? 'banned' : block.kind === 'deleted' ? 'deleted' : 'suspended';
        setDenied(`This account is ${kind}${block.reason ? ` — ${block.reason}` : '.'} Sign-in is not allowed.`);
      } else {
        const status = (res as { status?: number }).status;
        setDenied(status === 401 || status === 403
          ? 'We couldn\'t confirm you\'re signed in, so we can\'t open this section.'
          : 'We couldn\'t complete your sign-in, so this request isn\'t allowed.');
      }
      setChecking(false);
    });
    return () => { cancelled = true; };
  }, []);

  const handleMergeConfirm = async () => {
    setError(''); setMerging(true);
    const result = mergeMode === 'transfer' ? await apiPost<{ ok: boolean }>('/api/integrations/merge', { merge_token: mergeToken, action: 'merge' }) : await apiPost<{ ok: boolean; redirect_to: string }>('/api/auth/oauth/merge', { token: mergeToken });
    if (!result.ok) { const msg = result.error || 'Could not complete the merge. Please sign in again.'; setError(msg); onToast?.(msg, 'error'); setMerging(false); return; }
    window.location.href = mergeMode === 'transfer' ? `${DEFAULT_DASHBOARD_URL}/settings/connected-apps?connected=${encodeURIComponent(provider)}` : sanitizeTarget((result.data as { redirect_to?: string })?.redirect_to || DEFAULT_DASHBOARD_URL);
  };
  const handleMergeCancel = () => { window.location.href = mergeMode === 'transfer' ? `${DEFAULT_DASHBOARD_URL}/settings/connected-apps` : '/'; };

  const cardCls = 'relative z-10 w-full';

  if (magicToken) {
    return (
      <AuthShell wide>
        <div className={cardCls}>
          {magicStatus === 'verifying' || checking ? (
            <div className="flex flex-col items-center gap-5 py-8 text-center">
              <div className="grid size-16 place-items-center rounded-2xl border border-border bg-card">
                <SfEnvelope scale={1.7} className="text-text-2" />
              </div>
              <div>
                <h1 className="tb-heading">Verifying magic link</h1>
                <p className="tb-sub mt-1.5">One-time link — please wait</p>
              </div>
              <span className="inline-flex items-center gap-2 text-callout text-text-3">
                <Spinner /> Verifying…
              </span>
            </div>
          ) : magicStatus === 'success' ? (
            <div className="flex flex-col items-center gap-5 py-8 text-center">
              <div className="grid size-16 place-items-center rounded-2xl border border-border bg-card">
                <SfCheckmarkCircleFill scale={1.7} className="text-success" />
              </div>
              <div>
                <h1 className="tb-heading">You&apos;re signed in</h1>
                <p className="tb-sub mt-1.5">Magic link verified — opening your workspace.</p>
              </div>
              <p className="text-callout text-text-4">Redirecting to {redirectTo.replace(/^https?:\/\//,'').slice(0,32)}…</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-5 py-8 text-center">
              <div className="grid size-16 place-items-center rounded-2xl border border-border" style={{ background: 'color-mix(in srgb, var(--danger) 10%, transparent)' }}>
                <SfEnvelope scale={1.7} className="text-danger" />
              </div>
              <div>
                <h1 className="tb-heading">Link expired or already used</h1>
                <p className="tb-sub mx-auto mt-2 max-w-md">{magicError || 'This magic link is invalid or already used. Each link works once only.'}</p>
                <p className="tb-sub mt-1.5">Requesting a new link is safe — any older links stop working.</p>
              </div>
              <div className="mx-auto mt-2 flex w-full max-w-md flex-col gap-3">
                <PrimaryButton type="button" onClick={() => { window.location.href = `/login/magic-link?email=${encodeURIComponent(getParam('email')||'')}`; }}>Request a new link</PrimaryButton>
                <SecondaryButton type="button" onClick={() => { window.location.href = '/login'; }}>Back to login</SecondaryButton>
              </div>
            </div>
          )}
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell wide>
      <div className={cardCls}>
        {denied ? (
          <div role="alert" className="flex flex-col items-stretch gap-5 py-8 text-center">
            <div>
              <h1 className="tb-heading">Not allowed</h1>
              <p className="tb-sub mt-1.5">{denied}</p>
            </div>
            <div className="mx-auto mt-2 flex w-full max-w-md flex-col gap-3">
              <PrimaryButton type="button" onClick={() => { window.location.href = '/login'; }}>Back to login</PrimaryButton>
              <SecondaryButton type="button" onClick={() => { window.location.reload(); }}>Try again</SecondaryButton>
            </div>
          </div>
        ) : isMerge ? (
          <>
            <div className="mb-5 flex flex-col items-center text-center">
              <div className="mb-4 grid size-16 place-items-center rounded-xl border border-border bg-card">
                {PROVIDER_ICONS[provider] || <SfCheckmarkCircleFill scale={1.35} className="text-text-2" />}
              </div>
              <h1 className="tb-heading">{mergeMode === 'transfer' ? `Transfer ${providerLabel} here?` : `Merge ${providerLabel} account?`}</h1>
              <p className="mt-2 max-w-xs text-callout text-text-3">
                {mergeMode === 'transfer' ? `This ${providerLabel} account is linked to another account. Transfer moves sign-in to your current account.` : `An existing account shares this email. Merging links ${providerLabel} sign-in to it.`}
              </p>
            </div>
            {error && <p role="alert" className="mb-3 text-center text-small text-danger-text">{error}</p>}
            <PrimaryButton type="button" onClick={handleMergeConfirm} disabled={merging} loading={merging}>
              {mergeMode === 'transfer' ? 'Transfer here' : 'Merge & continue'}
            </PrimaryButton>
            <div className="mt-3">
              <SecondaryButton type="button" onClick={handleMergeCancel} disabled={merging}>Cancel</SecondaryButton>
            </div>
            <p className="mt-3 text-center text-callout text-text-4">Accounts are only merged when emails match exactly.</p>
          </>
        ) : (
          <div role="status" aria-live="polite" className="flex flex-col items-center gap-3 py-7 text-center">
            <Spinner size={20} />
            <p className="text-callout text-text-3">Signing in…</p>
          </div>
        )}
      </div>
    </AuthShell>
  );
};
