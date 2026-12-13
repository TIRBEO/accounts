'use client';

import React from 'react';
import { Field, FormNotice, PrimaryButton, SecondaryButton } from '../../ui/ig-ui';

interface LoginForgotProps {
  email: string;
  onEmailChange?: (value: string) => void;
  errors: Record<string, string | undefined>;
  touched: Record<string, boolean>;
  handleBlur: (field: string) => void;
  isSubmitting: boolean;
  /** Seconds until another reset code may be sent (0 = ready). */
  cooldownRemaining?: number;
  onSubmit: (e: React.FormEvent) => Promise<void> | void;
  onBack: () => void;
  loginNotice?: { msg: string; tone: 'error' | 'success' } | null;
}

export const LoginForgot: React.FC<LoginForgotProps> = ({
  email, onEmailChange, errors, touched, handleBlur, isSubmitting, cooldownRemaining = 0, onSubmit, onBack, loginNotice,
}) => {

  return (
    <form onSubmit={onSubmit}>
      <div className="otp-head">
        <h2 className="tb-heading">Reset your password</h2>
        <p className="tb-sub mt-1.5">
          Enter your account email and we&apos;ll send you a reset code.
        </p>
      </div>

      <div className="signup-fields">
        <Field
          aria-label="Email"
          label="Email"
          type="email"
          value={email}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onEmailChange?.(e.target.value)}
          onBlur={() => handleBlur('email')}
          placeholder="you@example.com"
          autoComplete="email"
          error={touched.email ? errors.email : undefined}
        />

        <FormNotice notice={loginNotice} />

        <div className="signup-actions">
          <SecondaryButton type="button" onClick={onBack}>
            Back
          </SecondaryButton>
          <PrimaryButton
            type="submit"
            loading={isSubmitting}
            disabled={cooldownRemaining > 0}
          >
            {cooldownRemaining > 0 ? `Wait ${cooldownRemaining}s` : 'Send reset code'}
          </PrimaryButton>
        </div>
      </div>
    </form>
  );
};

LoginForgot.displayName = 'LoginForgot';
