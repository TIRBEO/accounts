'use client';

import React from 'react';
import { Field, FormNotice } from '../../ui/ig-ui';

export type MoreOptionId = 'code' | 'magic-link' | 'forgot' | 'recovery';

interface LoginMoreOptionsProps {
  email: string;
  setEmail: (v: string) => void;
  errors: Record<string, string | undefined>;
  touched: Record<string, boolean>;
  handleBlur: (field: string) => void;
  loginNotice?: { msg: string; tone: 'error' | 'success' } | null;
  onChoose: (option: MoreOptionId) => void;
  onBack: () => void;
}

export const MORE_OPTIONS: { id: MoreOptionId; label: string; detail: string }[] = [
  { id: 'forgot', label: 'Forgot password?', detail: 'Reset your password via email' },
  { id: 'magic-link', label: 'Magic link', detail: 'A sign-in link that logs you in directly' },
  { id: 'recovery', label: 'Recovery email', detail: 'A code sent to the backup email on your account' },
  { id: 'code', label: 'One-time code', detail: 'A 6-digit code sent to your inbox' },
];

/**
 * More ways opens with the account email first, in the same shape as the
 * forgot-password page. No email checks run here — picking an option goes
 * straight to its page (checks live only on /login/email).
 */
export const LoginMoreOptions: React.FC<LoginMoreOptionsProps> = ({
  email, setEmail, errors, touched, handleBlur, loginNotice, onChoose, onBack,
}) => {

  return (
    <div className="more-options-page">
      <div className="otp-head">
        <h2 className="tb-heading">More ways to sign in</h2>
        <p className="tb-sub mt-1.5">Choose where you want the next step to happen.</p>
      </div>

      <section className="more-email-check" aria-label="Account email check">
      <div className="signup-fields">
        <Field
          id="login-email"
          aria-label="Email"
          label="Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          onBlur={() => handleBlur('email')}
          placeholder="you@example.com"
          autoComplete="email"
          error={undefined}
        />
      </div>

      <FormNotice notice={loginNotice} />
      </section>

      <div className="choice-list">
        {MORE_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className="choice-row"
            onClick={() => onChoose(opt.id)}
          >
            <span className="choice-label">{opt.label}</span>
            <span className="choice-detail">{opt.detail}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

LoginMoreOptions.displayName = 'LoginMoreOptions';
