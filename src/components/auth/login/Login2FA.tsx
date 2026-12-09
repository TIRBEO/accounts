'use client';

import React from 'react';
import { formatBackupCode } from '../../../lib/validations';
import { Field, FormNotice, OtpBoxes, PrimaryButton, Segmented } from '../../ui/ig-ui';

interface Login2FAProps {
  twoFactorCode: string;
  setTwoFactorCode: (v: string) => void;
  backupCode: string;
  setBackupCode: (v: string) => void;
  loginWithBackup: boolean;
  setLoginWithBackup: (v: boolean) => void;
  errors: Record<string, string | undefined>;
  touched: Record<string, boolean>;
  handleBlur: (field: string) => void;
  isSubmitting: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onBack: () => void;
  loginNotice?: { msg: string; tone: 'error' | 'success' } | null;
}

export const Login2FA: React.FC<Login2FAProps> = ({
  twoFactorCode, setTwoFactorCode, backupCode, setBackupCode,
  loginWithBackup, setLoginWithBackup, errors, touched, handleBlur,
  isSubmitting, onSubmit, onBack, loginNotice,
}) => {
  const showCodeError = touched.twoFactorCode && errors.twoFactorCode;
  const showBackupError = touched.backupCode && errors.backupCode;
  const backupReady = backupCode.replace(/-/g, '').length === 16;

  return (
    <form onSubmit={onSubmit}>
      <div className="otp-head">
        <h2 className="tb-heading">Two-factor authentication</h2>
        <p className="tb-sub mt-1.5">
          {loginWithBackup
            ? 'Enter one of the backup codes you saved when two-step was set up.'
            : 'Enter the 6-digit code from your authenticator app.'}
        </p>
      </div>

      <div className="signup-fields">
        {/* One switcher for the two factors — the segmented row already is the
           "use a backup code instead" link, so nothing repeats it below. */}
        <Segmented
          value={loginWithBackup ? 'backup' : 'code'}
          onChange={(next) => {
            if (next === 'code') {
              setLoginWithBackup(false);
              setTwoFactorCode('');
            } else {
              setLoginWithBackup(true);
              setBackupCode('');
            }
          }}
          options={[
            { value: 'code', label: 'Authenticator app' },
            { value: 'backup', label: 'Backup code' },
          ]}
        />

        {!loginWithBackup && (
          <OtpBoxes
            label="Authenticator code"
            value={twoFactorCode}
            onChange={setTwoFactorCode}
            error={Boolean(showCodeError)}
            autoSubmit={!isSubmitting}
          />
        )}

        {loginWithBackup && (
          <Field
            label="Backup code"
            placeholder="a9cc-b08c-9939-bdaa" aria-label="Backup code"
            type="text"
            inputMode="text"
            autoComplete="one-time-code"
            spellCheck={false}
            /* The dashes are drawn here, not typed: a code arrives on paper or in
               a downloaded file with its groups, and a field that only took
               alphanumerics cut a 16-character code down to its first group and
               then reported a valid code as invalid. */
            value={backupCode}
            onChange={(e) => setBackupCode(formatBackupCode(e.target.value))}
            onBlur={() => handleBlur('backupCode')}
            maxLength={19}
            className="font-mono tracking-[0.12em]"
            error={showBackupError ? errors.backupCode : undefined}
            hint="16 characters in four groups, dashes optional."
          />
        )}

        {!loginWithBackup && showCodeError && (
          <p role="alert" className="tb-hint tb-error text-center">{errors.twoFactorCode}</p>
        )}

        <FormNotice notice={loginNotice} />

        <PrimaryButton
          type="submit"
          loading={isSubmitting}
          disabled={
            (!loginWithBackup && twoFactorCode.length !== 6) ||
            (loginWithBackup && !backupReady)
          }
        >
          Verify
        </PrimaryButton>
      </div>

      <div className="more-ways">
        <button type="button" className="more-ways-btn" onClick={onBack}>
          Back
        </button>
      </div>
    </form>
  );
};

Login2FA.displayName = 'Login2FA';
