import React from 'react';
import { OAUTH } from '../../ui/ig-ui';
import { startOAuth } from '../../../lib/oauth';
import { haptic } from '../../../lib/haptics';

interface LoginMethodPickerProps {
  disabled?: boolean;
}

/**
 * The provider buttons under the email form: one full-width button per
 * provider, same flat shape, no divider text and no email button — the form
 * above it is the email route.
 */
export const LoginMethodPicker: React.FC<LoginMethodPickerProps> = ({ disabled = false }) => {
  return (
    <div className="auth-provider-stack" role="group" aria-label="Continue with a provider">
      {OAUTH.map((provider) => (
        <button
          key={provider.id}
          type="button"
            className="auth-provider-btn"
          disabled={disabled}
          onClick={() => {
            haptic('light');
            startOAuth(provider.id);
          }}
          aria-label={`Continue with ${provider.name}`}
        >
            <span className="auth-provider-ico" aria-hidden="true">{provider.icon}</span>
            <span className="auth-provider-label">Continue with {provider.name}</span>
        </button>
      ))}
    </div>
  );
};

LoginMethodPicker.displayName = 'LoginMethodPicker';
