'use client';

import React, { useEffect, useRef, useState } from 'react';
import { DisplayAvatarPlate as SymbolAvatarPlaceholder, DisplayTrash as SymbolTrash, SfCamera, SfChevronDown } from '@tirbeo/design-tokens';

/* The plate and the badge are display-size targets, not glyphs in a sentence,
   so they take their box from CSS instead of the line. */
import { PrimaryButton } from '../../ui/ig-ui';
import { GENDERS } from '../../../lib/profile-fields';
import { validateDob } from '../../../lib/validations';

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

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const CURRENT_YEAR = new Date().getFullYear();
// Year range mirrors `validateDob` (min age 13, max 150) so a selectable date is
// always a valid one.
const MAX_AGE_YEAR = CURRENT_YEAR - 13;
const MIN_AGE_YEAR = CURRENT_YEAR - 100;
// Mirrors `GENDERS` in apps/myprofile/app/settings/edit-profile/page.tsx.
// The stored value IS the label, so a signup answer matches what the settings
// app's Gender picker compares against instead of painting an unselected
// `male`.
const GENDER_OPTIONS = GENDERS.map((g) => ({ value: g, label: g }));

function parseDob(v: string) {
  if (!v) return { year: 0, month: -1, day: 0 };
  const p = v.split('-').map(Number);
  return { year: p[0] || 0, month: p.length > 1 && p[1] ? p[1] - 1 : -1, day: p.length > 2 ? p[2] || 0 : 0 };
}
function formatDate(y: number, m: number, d: number) {
  if (y <= 0 || m < 0 || m > 11 || d <= 0) return '';
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function daysInMonth(y: number, m: number) {
  return new Date(y, m + 1, 0).getDate();
}
/** How many days to offer for a month — Feb depends on the chosen year, so fall
 *  back to 29 (the leap-day bound) until a year is picked. */
function daysFor(m: number, y: number) {
  if (m < 0) return 31;
  if (m === 1) return y > 0 ? daysInMonth(y, 1) : 29;
  return daysInMonth(2000, m);
}

const YEARS = Array.from({ length: MAX_AGE_YEAR - MIN_AGE_YEAR + 1 }, (_, i) => MAX_AGE_YEAR - i);

/**
 * A theme picker: a plate that shows the current answer and opens a list.
 * Native selects are kept for date of birth (three cells read faster than one
 * long list), so this is only used where the list is short and the answer is
 * a single word — gender.
 */
function GenderPicker({
  value,
  onChange,
  onCommit,
  disabled,
}: {
  value: string;
  onChange: (next: string) => void;
  onCommit: () => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  /* Closing by keyboard or by choosing an answer hands focus back to the
     trigger; closing because the pointer went elsewhere leaves focus alone. */
  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const openMenu = () => {
    // Open on the current answer when there is one, otherwise on the first row.
    const selected = GENDER_OPTIONS.findIndex((o) => o.value === value);
    setActive(selected >= 0 ? selected : 0);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close(true);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  // Focus follows the highlighted row, so the list is walked with the arrow
  // keys the way a native menu is.
  useEffect(() => {
    if (open) optionRefs.current[active]?.focus();
  }, [open, active]);

  const choose = (next: string) => {
    onChange(next);
    onCommit();
    close(true);
  };

  return (
    <div className="picker" ref={rootRef}>
      <span className="tb-label">Gender</span>
      <button
        type="button"
        ref={triggerRef}
        className={`picker-btn${value ? '' : ' is-empty'}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? close(true) : openMenu())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            // Open on the arrow itself, like a native select; the first painted
            // row is focused by the effect above.
            e.preventDefault();
            if (!open) openMenu();
          }
        }}
      >
        <span>{value || 'Select gender'}</span>
        <SfChevronDown className={open ? 'is-open' : undefined} />
      </button>
      {open && (
        <ul
          className="picker-menu"
          role="listbox"
          aria-label="Gender"
          onKeyDown={(e) => {
            const last = GENDER_OPTIONS.length - 1;
            switch (e.key) {
              case 'ArrowDown':
                e.preventDefault();
                setActive((i) => (i >= last ? 0 : i + 1));
                break;
              case 'ArrowUp':
                e.preventDefault();
                setActive((i) => (i <= 0 ? last : i - 1));
                break;
              case 'Home':
                e.preventDefault();
                setActive(0);
                break;
              case 'End':
                e.preventDefault();
                setActive(last);
                break;
              case 'Tab':
                // Leaving the list is a dismissal, not a choice.
                close(false);
                break;
            }
          }}
        >
          {GENDER_OPTIONS.map((o, i) => {
            const selected = value === o.value;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  tabIndex={-1}
                  ref={(el) => { optionRefs.current[i] = el; }}
                  className={`picker-option${selected ? ' is-selected' : ''}${i === active ? ' is-active' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => choose(o.value)}
                >
                  <span>{o.label}</span>
                  {/* The same radio the Tirbeo sheets use to show a choice. */}
                  <span className="picker-radio" aria-hidden>
                    <span />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export const SignupStep2: React.FC<SignupStep2Props> = ({
  gender, setGender, dob, setDob,
  profilePic, fileInputRef, onFileSelect, onRemoveProfilePic, errors, touched, handleBlur, isSubmitting, step2Complete, onSubmit,
}) => {
  const genderError = touched.gender ? errors.gender : undefined;

  const parsed = parseDob(dob);
  // Local cells seeded from the canonical ISO value. The composed ISO in `dob`
  // stays the single source the form submits — the selects are only a control
  // surface over it.
  const [mSel, setMSel] = useState(parsed.month >= 0 ? String(parsed.month) : '');
  const [dSel, setDSel] = useState(parsed.day ? String(parsed.day) : '');
  const [ySel, setYSel] = useState(parsed.year ? String(parsed.year) : '');

  const month = mSel === '' ? -1 : Number(mSel);
  const year = ySel === '' ? 0 : Number(ySel);
  const day = dSel === '' ? 0 : Number(dSel);

  const commit = (nextM: number, nextD: number, nextY: number) => {
    // Respect the chosen month's length: clamp the day when it would overflow.
    let d = nextD;
    if (nextM >= 0 && nextY > 0) d = Math.min(d, daysInMonth(nextY, nextM));
    setMSel(nextM >= 0 ? String(nextM) : '');
    setDSel(d > 0 ? String(d) : '');
    setYSel(nextY > 0 ? String(nextY) : '');
    setDob(nextM >= 0 && d > 0 && nextY > 0 ? formatDate(nextY, nextM, d) : '');
  };

  const dayCount = daysFor(month, year);
  // dobError is read live from the canonical value once touched, so a partially
  // built date never shows a premature "required" while the picker is mid-use.
  const dobError = touched.dob ? validateDob(dob) : undefined;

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

      {/* Gender — a themed listbox rather than the UA's native select menu. */}
      <div>
        <GenderPicker
          value={gender}
          onChange={(next) => { if (!next) return; setGender(next); }}
          onCommit={() => handleBlur('gender')}
          disabled={isSubmitting}
        />
        {genderError && (
          <p role="alert" className="tb-hint tb-error">{genderError}</p>
        )}
      </div>

      {/* Date of birth — three separate plates composing one ISO value. */}
      <div>
        <span className="tb-label">Date of birth</span>
        <div className={`dob-plate${dobError ? ' is-invalid' : ''}`}>
          <div className="dob-cell">
            <select
              aria-label="Birth month"
              className={mSel === '' ? 'placeholder' : ''}
              value={mSel}
              onChange={(e) => commit(e.target.value === '' ? -1 : Number(e.target.value), day, year)}
              onBlur={() => handleBlur('dob')}
            >
              <option value="">Month</option>
              {MONTHS.map((m, i) => (
                <option key={m} value={String(i)}>{m}</option>
              ))}
            </select>
            <SfChevronDown />
          </div>
          <div className="dob-cell">
            <select
              aria-label="Birth day"
              className={dSel === '' ? 'placeholder' : ''}
              value={dSel}
              onChange={(e) => commit(month, e.target.value === '' ? 0 : Number(e.target.value), year)}
              onBlur={() => handleBlur('dob')}
            >
              <option value="">Day</option>
              {Array.from({ length: dayCount }, (_, i) => i + 1).map((d) => (
                <option key={d} value={String(d)}>{d}</option>
              ))}
            </select>
            <SfChevronDown />
          </div>
          <div className="dob-cell">
            <select
              aria-label="Birth year"
              className={ySel === '' ? 'placeholder' : ''}
              value={ySel}
              onChange={(e) => commit(month, day, e.target.value === '' ? 0 : Number(e.target.value))}
              onBlur={() => handleBlur('dob')}
            >
              <option value="">Year</option>
              {YEARS.map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </select>
            <SfChevronDown />
          </div>
        </div>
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
