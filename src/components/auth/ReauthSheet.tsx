'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Fingerprint, KeyRound, ShieldCheck, X } from 'lucide-react';
import {
  PrimaryButton,
  SecondaryButton,
  Field,
  PasswordField,
  OtpBoxes,
  Segmented,
  TextButton,
  FormNotice,
  Spinner,
} from '../ui/ig-ui';
import { formatBackupCode } from '../../lib/validations';
import { getReauthToken, PasskeyError } from '../../lib/passkeys';
import { sendReauthCode, type ReauthMethod, type ReauthProof } from '../../lib/reauth';

interface ReauthSheetProps {
  open: boolean;
  /** Only the doors the server said this account can open. */
  methods: ReauthMethod[];
  title?: string;
  description?: string;
  /** Attempt the action with the collected proof. `ok:false` keeps the sheet
   *  open and shows `error` inline (wrong password/code, expiry, rate limit). */
  onProve: (proof: ReauthProof) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

const LABELS: Record<ReauthMethod, string> = {
  passkey: 'Passkey',
  password: 'Password',
  totp: 'Authenticator',
  code: 'Email code',
};

const ORDER: ReauthMethod[] = ['passkey', 'password', 'totp', 'code'];

export const ReauthSheet: React.FC<ReauthSheetProps> = ({
  open,
  methods,
  title = 'Confirm it’s you',
  description = 'Removing a passkey is a security change, so verify your identity first.',
  onProve,
  onClose,
}) => {
  const choices = ORDER.filter((m) => methods.includes(m));
  const [active, setActive] = useState<ReauthMethod>(choices[0] ?? 'password');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totp, setTotp] = useState('');
  const [backup, setBackup] = useState('');
  const [useBackup, setUseBackup] = useState(false);
  const [emailCode, setEmailCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [notice, setNotice] = useState<{ msg: string; tone: 'error' | 'success' } | null>(null);

  /* Dismiss is an animation, not an unmount: the sheet stays mounted for the
     260ms the scrim and panel take to leave, then tells the parent. Same
     recipe as myprofile's Sheet, so `.sheet-panel`/`.sheet-scrim` in
     index.css drive both directions instead of an animation library. */
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<number | null>(null);
  useEffect(() => () => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }, []);

  function startClose() {
    if (closing) return;
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setClosing(false);
      onClose();
    }, 260);
  }

  // Reset every field each time the sheet opens, so a stale proof never lingers.
  useEffect(() => {
    if (!open) return;
    const first = ORDER.filter((m) => methods.includes(m))[0] ?? 'password';
    setActive(first);
    setPassword('');
    setShowPassword(false);
    setTotp('');
    setBackup('');
    setUseBackup(false);
    setEmailCode('');
    setSentTo('');
    setBusy(false);
    setSendingCode(false);
    setNotice(null);
  }, [open, methods]);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') startClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose, closing]);

  /* A backup code is 16 characters in four groups; the dashes are drawn as it
     is typed, so the count is taken with them stripped. */
  const backupReady = backup.replace(/-/g, '').length === 16;

  const handleSendCode = async () => {
    if (sendingCode) return;
    setSendingCode(true);
    setNotice(null);
    const res = await sendReauthCode();
    if (res.ok) {
      setSentTo(res.email || 'your email');
      setNotice({ msg: res.message || 'A code is on its way.', tone: 'success' });
    } else {
      setNotice({ msg: res.error || 'Could not send a code.', tone: 'error' });
    }
    setSendingCode(false);
  };

  const buildProof = async (): Promise<ReauthProof | null> => {
    if (active === 'password') return password ? { password } : null;
    if (active === 'totp') {
      if (useBackup) return backupReady ? { backupCode: backup.trim() } : null;
      return totp.length === 6 ? { code: totp } : null;
    }
    if (active === 'code') return emailCode.length === 6 ? { reauthCode: emailCode } : null;
    if (active === 'passkey') {
      // Runs the WebAuthn ceremony to mint a reauthToken.
      setBusy(true);
      try {
        const token = await getReauthToken();
        return { reauthToken: token };
      } catch (err) {
        const failure = err instanceof PasskeyError ? err : new PasskeyError('Could not use that passkey.');
        if (!failure.cancelled) setNotice({ msg: failure.message, tone: 'error' });
        return null;
      } finally {
        setBusy(false);
      }
    }
    return null;
  };

  const handleConfirm = async () => {
    if (busy) return;
    setNotice(null);
    const proof = await buildProof();
    if (!proof) return;
    setBusy(true);
    const res = await onProve(proof);
    setBusy(false);
    if (!res.ok) {
      // Wrong password / code / expiry / rate limit — stay open, let them fix it.
      setNotice({ msg: res.error || 'That did not match. Please try again.', tone: 'error' });
      // A code is single-use: clear it so a spent code is never resent.
      if (active === 'code') setEmailCode('');
      if (active === 'totp' && useBackup) setBackup('');
      if (active === 'passkey') { /* token is fresh each try */ }
      return;
    }
    startClose();
  };

  const canSubmit =
    !busy &&
    (active === 'passkey' ||
      (active === 'password' && !!password) ||
      (active === 'totp' && (useBackup ? backupReady : totp.length === 6)) ||
      (active === 'code' && emailCode.length === 6));

  if (!open && !closing) return null;
  const out = closing ? ' is-closing' : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reauth-title"
    >
      <button
        type="button"
        aria-label="Cancel"
        onClick={startClose}
        className={`sheet-scrim${out} absolute inset-0 cursor-default bg-scrim backdrop-blur-sm`}
      />

      <div
        className={`sheet-panel${out} relative z-10 flex w-full max-w-md flex-col overflow-hidden rounded-t-[20px] border border-border bg-card text-fg sm:rounded-xl`}
      >
        {/* iOS grabber — marks the sheet as dismissible. */}
        <div
          aria-hidden="true"
          className="mx-auto mt-3 h-1 w-9 rounded-full bg-border-strong sm:hidden"
        />
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-divider px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-field text-text-3">
              <ShieldCheck className="size-[18px]" />
            </div>
            <h2 id="reauth-title" className="truncate text-lg font-semibold text-fg">{title}</h2>
          </div>
          <button
            type="button"
            onClick={startClose}
            aria-label="Close"
            className="shrink-0 cursor-pointer rounded-md p-2 text-muted-foreground transition-colors hover:bg-fill hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </header>

        <div className="px-5 py-5 sm:px-6">
          <p className="mb-4 text-[15px] leading-relaxed text-text-3">{description}</p>

          {choices.length > 1 && (
            <div className="mb-5">
              <Segmented<ReauthMethod>
                value={active}
                onChange={(v) => { setActive(v); setNotice(null); }}
                options={choices.map((m) => ({ value: m, label: LABELS[m] }))}
                label="Choose a way to verify"
              />
            </div>
          )}

          {active === 'password' && (
            <PasswordField
              aria-label="Password"
              placeholder="Your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              shown={showPassword}
              onToggleShown={() => setShowPassword((v) => !v)}
            />
          )}

          {active === 'totp' && (
            <div className="space-y-4">
              {/* The second factor is one door with two keys, and a phone that
                  lost its authenticator app still has the eight codes it was
                  given at setup. */}
              <Segmented
                value={useBackup ? 'backup' : 'code'}
                onChange={(v) => {
                  setUseBackup(v === 'backup');
                  setNotice(null);
                }}
                options={[
                  { value: 'code', label: 'Authenticator app' },
                  { value: 'backup', label: 'Backup code' },
                ]}
                label="Which second factor"
              />
              {useBackup ? (
                <Field
                  label="Backup code"
                  placeholder="a9cc-b08c-9939-bdaa"
                  aria-label="Backup code"
                  type="text"
                  inputMode="text"
                  autoComplete="one-time-code"
                  spellCheck={false}
                  value={backup}
                  onChange={(e) => setBackup(formatBackupCode(e.target.value))}
                  maxLength={19}
                  className="font-mono tracking-[0.12em]"
                  hint="One of the eight codes saved at setup. It works once."
                />
              ) : (
                <>
                  <OtpBoxes label="Authenticator code" value={totp} onChange={setTotp} />
                  <p className="text-center text-[13px] text-text-4">The 6-digit code from your authenticator app.</p>
                </>
              )}
            </div>
          )}

          {active === 'code' && (
            <div className="space-y-4">
              {sentTo ? (
                <p className="text-center text-[14px] text-text-3">
                  We emailed a code to <span className="font-semibold text-fg">{sentTo}</span>.{' '}
                  <TextButton onClick={handleSendCode} disabled={sendingCode}>
                    {sendingCode ? 'Sending…' : 'Resend'}
                  </TextButton>
                </p>
              ) : (
                <SecondaryButton type="button" onClick={handleSendCode} disabled={sendingCode}>
                  <span className="inline-flex items-center justify-center gap-2">
                    {sendingCode ? <Spinner size={16} /> : <KeyRound size={16} />}
                    Email me a code
                  </span>
                </SecondaryButton>
              )}
              <OtpBoxes label="Emailed code" value={emailCode} onChange={setEmailCode} />
            </div>
          )}

          {active === 'passkey' && (
            <div className="flex flex-col items-center gap-2 py-2 text-center">
              <div className="grid size-14 place-items-center rounded-xl border border-border bg-field text-text-3">
                <Fingerprint className="size-6" />
              </div>
              <p className="text-[14px] leading-relaxed text-text-3">
                Confirm with the passkey on this device to continue.
              </p>
            </div>
          )}

          <FormNotice notice={notice} />

          <div className="mt-5">
            <PrimaryButton type="button" onClick={handleConfirm} loading={busy} disabled={!canSubmit}>
              {active === 'passkey' ? 'Verify with passkey' : 'Confirm'}
            </PrimaryButton>
          </div>
          <div className="mt-2 text-center">
            <TextButton onClick={startClose} disabled={busy}>Cancel</TextButton>
          </div>
        </div>
      </div>
    </div>
  );
};

ReauthSheet.displayName = 'ReauthSheet';
