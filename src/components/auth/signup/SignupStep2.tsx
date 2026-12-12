'use client';

import React, { useEffect, useRef, useState } from 'react';
import { DisplayAvatarPlate as SymbolAvatarPlaceholder, DisplayTrash as SymbolTrash, SfCamera, SfChevronDown } from '@tirbeo/design-tokens';

/* The plate and the badge are display-size targets, not glyphs in a sentence,
   so they take their box from CSS instead of the line. */
import { PrimaryButton } from '../../ui/ig-ui';
import { validateDob } from '../../../lib/validations';
import { formatDobLabel } from '../../../lib/dob';
import { GenderMenu, DobMenu } from './PersonalDetailsMenu';

interface SignupStep2Props {
  gender: string;
  setGender: (value: string) => void;
  dob: string;
  setDob: (value: string) => void;
  profilePic: string | null;
  // React 19 types useRef<HTMLInputElement>(null) as RefObject<HTMLInputElement | null>,
  // and RefObject is invariant in T, so the prop must include the null.
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileSelect: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRemoveProfilePic: () => void;
  errors: Record<string, string | undefined>;
  touched: Record<string, boolean>;
  handleBlur: (field: string) => void;
  isSubmitting: boolean;
  step2Complete: boolean;
  onSubmit: (event: React.FormEvent) => void;
}

export const SignupStep2: React.FC<SignupStep2Props> = ({
  gender, setGender, dob, setDob,
  profilePic, fileInputRef, onFileSelect, onRemoveProfilePic, errors, touched, handleBlur, isSubmitting, step2Complete, onSubmit,
}) => {
  const genderError = touched.gender ? errors.gender : undefined;
  const dobError = touched.dob ? validateDob(dob) : undefined;

  /* One dropdown at a time. The answer is committed on pick (gender) or on
     Done (date). The blur that shows required-field errors runs after the new
     answer lands, so it validates the new answer instead of the old one. */
  const [menu, setMenu] = useState<'gender' | 'dob' | null>(null);
  const blurNext = useRef({ gender: false, dob: false });

  useEffect(() => {
    if (blurNext.current.gender) {
      blurNext.current.gender = false;
      handleBlur('gender');
    }
    if (blurNext.current.dob) {
      blurNext.current.dob = false;
      handleBlur('dob');
    }
  }, [gender, dob, handleBlur]);

  const pickGender = (next: string) => {
    setMenu(null);
    if (next === gender) {
      handleBlur('gender');
      return;
    }
    setGender(next);
    blurNext.current.gender = true;
  };

  const pickDob = (next: string) => {
    setMenu(null);
    if (next === dob) {
      handleBlur('dob');
      return;
    }
    setDob(next);
    blurNext.current.dob = true;
  };

  return (
    <form onSubmit={onSubmit} className="signup-fields" noValidate>
      {/* Avatar picker — the plate shows the photo, the overlay carries the
          camera action and a trash badge removes it. */}
      <div className="avatar-pick">
        <div className="avatar-plate">
          {profilePic ? (
            <img src={profilePic} alt="Profile" className="size-full object-cover" />
          ) : (
            <SymbolAvatarPlaceholder className="avatar-ph" />
          )}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isSubmitting}
            aria-label={profilePic ? 'Change profile photo' : 'Upload profile photo'}
            className="avatar-cta"
          >
            <span>
              <SfCamera />
              {profilePic ? 'Change' : 'Upload'}
            </span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/gif,image/webp"
            onChange={onFileSelect}
            disabled={isSubmitting}
            className="hidden"
          />
          {profilePic && (
            <button
              type="button"
              onClick={onRemoveProfilePic}
              disabled={isSubmitting}
              aria-label="Remove profile photo"
              className="avatar-x"
            >
              <SymbolTrash />
            </button>
          )}
        </div>
        <p className="avatar-cap">
          Profile photo
          <span>Square • JPG PNG WebP • 5 MB — optional</span>
        </p>
      </div>

      {/* Gender — a field that opens a one-tap list below it. */}
      <div className="picker">
        <span className="tb-label">Gender</span>
        <button
          type="button"
          className={`picker-btn${gender ? '' : ' is-empty'}`}
          aria-haspopup="listbox"
          aria-expanded={menu === 'gender'}
          onClick={() => setMenu(menu === 'gender' ? null : 'gender')}
          disabled={isSubmitting}
        >
          <span>{gender || 'Select gender'}</span>
          <SfChevronDown className={menu === 'gender' ? 'is-open' : undefined} />
        </button>
        {menu === 'gender' && (
          <GenderMenu
            gender={gender}
            onSelect={pickGender}
            onClose={() => setMenu(null)}
            disabled={isSubmitting}
          />
        )}
        {genderError && (
          <p role="alert" className="tb-hint tb-error">{genderError}</p>
        )}
      </div>

      {/* Date of birth — the same field shape, with three wheels inside. */}
      <div className="picker">
        <span className="tb-label">Date of birth</span>
        <button
          type="button"
          className={`picker-btn${dob ? '' : ' is-empty'}`}
          aria-haspopup="dialog"
          aria-expanded={menu === 'dob'}
          onClick={() => setMenu(menu === 'dob' ? null : 'dob')}
          disabled={isSubmitting}
        >
          <span>{formatDobLabel(dob) || 'Select date of birth'}</span>
          <SfChevronDown className={menu === 'dob' ? 'is-open' : undefined} />
        </button>
        {menu === 'dob' && (
          <DobMenu
            dob={dob}
            onSave={pickDob}
            onClose={() => setMenu(null)}
            disabled={isSubmitting}
          />
        )}
        {dobError && (
          <p role="alert" className="tb-hint tb-error">{dobError}</p>
        )}
      </div>

      <PrimaryButton type="submit" disabled={!step2Complete} loading={isSubmitting}>
        Next
      </PrimaryButton>

    </form>
  );
};

SignupStep2.displayName = 'SignupStep2';
