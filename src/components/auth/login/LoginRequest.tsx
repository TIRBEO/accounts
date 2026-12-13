'use client';

import React from 'react';
import { Field, FormNotice, PrimaryButton, SecondaryButton } from '../../ui/ig-ui';

export type LoginRequestMethod = 'code' | 'magic-link' | 'recovery';

interface LoginRequestProps {
  method: LoginRequestMethod;
  email: string;
  /** Where the code/link actually lands, when it differs from the account email. */
  destinationEmail?: string | null;
  errors: Record<string, string | undefined>;
  touched: Record<string, boolean>;
  handleBlur: (field: string) => void;
  loginNotice?: { msg: string; tone: 'error' | 'success' } | null;
  cooldownRemaining?: number;
  remaining?: number;
  resetsAt?: number;
  onSubmit: () => Promise<void> | void;
  onBack: () => void;
}

const COPY: Record<LoginRequestMethod, { title: string; intro: string; button: string }> = {
  code: {
    title: 'Sign in with a code',
    intro: "We'll email you a 6-digit code to enter on the next page.",
    button: 'Send code',
  },
  'magic-link': {
    title: 'Sign in with a link',
    intro: "We'll email you a link that signs you in directly.",
    button: 'Send sign-in link',
  },
  recovery: {
    title: 'Use your recovery email',
    intro: "We'll send a recovery code to the backup address on your account.",
    button: 'Send recovery code',
  },
};

export const LoginRequest: React.FC<LoginRequestProps> = ({
  method,
  email,
  destinationEmail,
  errors,
  touched,
  handleBlur,
  loginNotice,
  cooldownRemaining = 0,
  remaining,
  resetsAt = 0,
  onSubmit,
  onBack,
}) => {
  const [sending, setSending] = React.useState(false);
  const copy = COPY[method];
  const limitReached = remaining !== undefined && remaining <= 0;
  const disabled = sending || cooldownRemaining > 0 || limitReached;

  const status = cooldownRemaining > 0
    ? `Wait ${cooldownRemaining}s before sending again.`
    : limitReached
      ? resetsAt > 0
        ? `Limit reached — resets at ${new Date(resetsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
        : 'Limit reached for now.'
      : '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled) return;
    setSending(true);
    try {
      await onSubmit();
    } finally {
      setSending(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="otp-head">
        <h2 className="tb-heading">{copy.title}</h2>
        <p className="tb-sub mt-1.5">{copy.intro}</p>
        {method === 'recovery' && destinationEmail ? (
          <p className="otp-email">{destinationEmail}</p>
        ) : null}
      </div>

      <div className="signup-fields">
        <Field
          id="login-email-locked"
          label="Account email"
          aria-label="Account email"
          type="email"
          value={email}
          disabled
          placeholder="you@example.com"
          autoComplete="email"
          error={undefined}
        />

        <FormNotice notice={loginNotice} />

        {status ? <p className="tb-hint text-center">{status}</p> : null}

        <div className="signup-actions">
          <SecondaryButton type="button" onClick={onBack}>
            Back
          </SecondaryButton>
          <PrimaryButton type="submit" loading={sending} disabled={disabled}>
            {copy.button}
          </PrimaryButton>
        </div>
      </div>
    </form>
  );
};

LoginRequest.displayName = 'LoginRequest';
