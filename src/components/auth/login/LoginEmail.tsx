"use client";

import React from "react";
// LoginEmail — the whole sign-in screen: two fields, one action, then the
// alternatives underneath it, quiet.
import { validateEmail } from "../../../lib/validations";
import type { MoreOptionId } from './LoginMoreOptions';
import {
  Field,
  FormNotice,
  PasswordField,
  PrimaryButton,
} from "../../ui/ig-ui";

interface LoginEmailProps {
  email: string;
  setEmail: (v: string) => void;
  password: string;
  setPassword: (v: string) => void;
  showPassword: boolean;
  setShowPassword: (v: boolean) => void;
  errors: Record<string, string | undefined>;
  touched: Record<string, boolean>;
  handleBlur: (field: string) => void;
  loginProfile: {
    email: string;
    exists: boolean;
    photoUrl?: string | null;
    name?: string | null;
    hasRecoveryEmail?: boolean;
    recoveryEmail?: string | null;
  } | null;
  isSubmitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onForgot: () => void;
  onMoreOptions: () => void;
  /** Inline choice on the password step; checks the email, then goes. */
  onMoreOption?: (option: MoreOptionId) => void;
  noAccountEmail?: string | null;
  onCreateAccount?: () => void;
  loginNotice?: { msg: string; tone: "error" | "success" } | null;
  /** Cloudflare Turnstile widget, or null when no challenge is pending. */
  captcha?: React.ReactNode;
  /** A challenge is pending and hasn't been solved yet — block submit. */
  captchaPending?: boolean;
  /**
   * True when the form is the top half of the sign-in hub. The provider
   * buttons live below it there, so the extra "other ways" link would only
   * repeat them.
   */
  embedded?: boolean;
  /** Only the email field is asked for on the hub; password comes next. */
  emailOnly?: boolean;
  /** Called instead of onSubmit when emailOnly is true. */
  onContinue?: () => void;
}

export const LoginEmail: React.FC<LoginEmailProps> = ({
  email,
  setEmail,
  password,
  setPassword,
  showPassword,
  setShowPassword,
  errors,
  touched,
  handleBlur,
  loginProfile,
  isSubmitting,
  onSubmit,
  onForgot,
  onMoreOptions,
  onMoreOption,
  noAccountEmail,
  onCreateAccount,
  loginNotice,
  captcha,
  captchaPending,
  embedded = false,
  emailOnly = false,
  onContinue,
}) => {
  // No field-level password error on login (no strength rules, no stale
  // signup errors): wrong credentials surface once, as the server notice.
  /* A confirmed "no account" from the address lookup — authoritative, so the
     forgot/more-options/submit paths short-circuit and the field carries the
     one message about it. */
  const emailMissing =
    !!loginProfile && loginProfile.email === email.trim() && loginProfile.exists === false;
  /* Recovery is only offered when this address already has a backup email on
     file; Forgot password already sits by the password field above. */
  const hasRecovery =
    !!loginProfile?.hasRecoveryEmail && loginProfile.email === email.trim();
  const offeredSignup = !!noAccountEmail && noAccountEmail === email;
  const noAccount = emailMissing || offeredSignup;

  const guard = (fn: () => void) => () => {
    if (emailMissing) return;
    fn();
  };

  return (
    <form onSubmit={onSubmit} className="signup-fields">
      <Field
        id="login-email"
        label={emailOnly ? undefined : 'Email'}
        aria-label="Email"
        type="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        onBlur={emailOnly ? undefined : () => handleBlur('email')}
        placeholder="you@example.com"
        autoComplete="email"
        /* On the hub we ask for the address only, with no validation and no
           error text — the check happens on the next screen. */
        error={emailOnly ? undefined : (noAccount ? undefined : (touched.email ? errors.email : undefined))}
        hint={
          emailOnly
            ? undefined
            : noAccount ? (
                <span className="field-note-danger">
                  No account for this email yet —{' '}
                  <button type="button" onClick={onCreateAccount}>
                    create one
                  </button>
                </span>
              ) : undefined
        }
        containerClassName={emailOnly ? 'auth-hub-email' : undefined}
        className={emailOnly ? 'h-14 text-[17px]' : undefined}
      />

      {!emailOnly && (
        <PasswordField
          label="Password"
          aria-label="Password"
          placeholder="Password"
          value={password}
          onChange={setPassword}
          onBlur={() => handleBlur("password")}
          autoComplete="current-password"
          shown={showPassword}
          onToggleShown={() => setShowPassword(!showPassword)}
          labelAction={
            <button
              type="button"
              className="label-action"
              onClick={guard(onForgot)}
              disabled={isSubmitting || emailMissing}
            >
              Forgot password?
            </button>
          }
        />
      )}

      {!emailOnly && <FormNotice notice={loginNotice} />}

      {captcha}

      <PrimaryButton
        type={emailOnly ? 'button' : 'submit'}
        loading={isSubmitting}
        disabled={
          emailOnly
            ? !email.trim()
            : !!validateEmail(email) || !password || captchaPending || emailMissing
        }
        onClick={emailOnly ? onContinue : undefined}
      >
        {emailOnly || embedded ? 'Continue with email' : 'Log in'}
      </PrimaryButton>

      {/* "More ways to sign in" is the entry to the inbox routes (code,
          magic link, forgot password, recovery). It stays off the hub (/login)
          per request; it lives on the password step (/login/email) instead. */}
      {!embedded && onMoreOption && (
        <div className="login-more-inline">
          <div className="login-more-links">
            <button
              type="button"
              className="more-ways-btn login-more-link"
              onClick={() => onMoreOption('magic-link')}
              disabled={isSubmitting || emailMissing}
            >
              Magic link
            </button>
            {hasRecovery && (
              <button
                type="button"
                className="more-ways-btn login-more-link"
                onClick={() => onMoreOption('recovery')}
                disabled={isSubmitting || emailMissing}
              >
                Recovery email
              </button>
            )}
            <button
              type="button"
              className="more-ways-btn login-more-link"
              onClick={() => onMoreOption('code')}
              disabled={isSubmitting || emailMissing}
            >
              One-time code
            </button>
          </div>
        </div>
      )}
      {!embedded && !onMoreOption && (
        <div className="more-ways">
          <button
            type="button"
            className="more-ways-btn"
            onClick={guard(onMoreOptions)}
            disabled={isSubmitting || emailMissing}
          >
            More ways to sign in
          </button>
        </div>
      )}
    </form>
  );
};

LoginEmail.displayName = "LoginEmail";
