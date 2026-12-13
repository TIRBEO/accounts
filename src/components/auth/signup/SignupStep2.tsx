'use client';

import React, { useEffect, useRef, useState } from 'react';
import { DisplayAvatarPlate as SymbolAvatarPlaceholder, DisplayTrash as SymbolTrash, SfCamera, SfCheckmark, SfChevronDown } from '@tirbeo/design-tokens';

/* The plate and the badge are display-size targets, not glyphs in a sentence,
   so they take their box from CSS instead of the line. */
import { PrimaryButton, SecondaryButton, Sheet, SheetActions, SheetOption } from '../../ui/ig-ui';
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
  onBack: () => void;
}

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const CURRENT_YEAR = new Date().getFullYear();
// Year range mirrors `validateDob` (min age 13, max 100 selectable) so a selectable date is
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

/** Gender — Tirbeo design-system sheet: Sheet + SheetOption + SheetActions
 *  (the same composition MyProfile's settings sheets use), staged until Done. */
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
  const [staged, setStaged] = useState(value);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const openSheet = () => {
    setStaged(value);
    setOpen(true);
  };

  const done = () => {
    if (!staged) return;
    onChange(staged);
    onCommit();
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  return (
    <div className="picker">
      <span className="tb-label">Gender</span>
      <button
        type="button"
        ref={triggerRef}
        className={`picker-btn${value ? '' : ' is-empty'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={openSheet}
      >
        <span>{value || 'Select gender'}</span>
        <SfChevronDown />
      </button>
      {open && (
        <Sheet
          title="Gender"
          description="Choose one — it lands when you tap Done."
          onClose={() => setOpen(false)}
          footer={
            <SheetActions
              cancelLabel="Cancel"
              confirmLabel="Done"
              disabled={!staged}
              onCancel={() => setOpen(false)}
              onConfirm={done}
            />
          }
        >
          <div className="-mx-4 list-divide sm:-mx-5" role="radiogroup" aria-label="Gender">
            {GENDER_OPTIONS.map((o) => (
              <SheetOption
                key={o.value}
                selected={staged === o.value}
                onClick={() => setStaged(o.value)}
              >
                {o.label}
              </SheetOption>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** One DOB field as a custom inline dropdown — flush menu under the cell. */
function DobDropdown({
  label,
  placeholder,
  options,
  value,
  disabled,
  abbreviate,
  onSelect,
}: {
  label: string;
  placeholder: string;
  options: { value: string; label: string }[];
  value: string;
  disabled?: boolean;
  abbreviate?: boolean;
  onSelect: (next: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) requestAnimationFrame(() => triggerRef.current?.focus());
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
    requestAnimationFrame(() => {
      listRef.current
        ?.querySelector('[aria-selected="true"]')
        ?.scrollIntoView({ block: 'center' });
      (listRef.current?.querySelector('[aria-selected="true"]') as HTMLElement | null)?.focus();
    });
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value);

  return (
    <div className="dob-dropdown" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        className={`dob-select-btn${value ? '' : ' is-empty'}`}
        onClick={() => (open ? close(true) : setOpen(true))}
        onKeyDown={(e) => {
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span>{current ? (abbreviate ? current.label.slice(0, 3) : current.label) : placeholder}</span>
        <SfChevronDown className={open ? 'is-open' : undefined} />
      </button>
      {open && (
        <ul className="dob-menu" role="listbox" aria-label={label} ref={listRef}>
          {options.map((o) => {
            const selected = o.value === value;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected}
                  tabIndex={-1}
                  className={`dob-option${selected ? ' is-selected' : ''}`}
                  onClick={() => { onSelect(o.value); close(true); }}
                >
                  <span>{o.label}</span>
                  {selected && <SfCheckmark className="dob-check" />}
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
  profilePic, fileInputRef, onFileSelect, onRemoveProfilePic, errors, touched, handleBlur, isSubmitting, step2Complete, onSubmit, onBack,
}) => {
  const genderError = touched.gender ? errors.gender : undefined;

  const parsed = parseDob(dob);
  // Local cells seeded from the canonical ISO value. The composed ISO in `dob`
  // stays the single source the form submits — the selects are only a control
  // surface over it.
  const [mSel, setMSel] = useState(parsed.month >= 0 ? String(parsed.month) : '');
  const [dSel, setDSel] = useState(parsed.day ? String(parsed.day) : '');
  const [ySel, setYSel] = useState(parsed.year ? String(parsed.year) : '');
  const [dobAttempted, setDobAttempted] = useState(false);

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
  // "Required" shows only when it's actually needed: after a Next attempt
  // (or a parent validation error), and never while a date is half-picked —
  // blurring the first DOB select must not shout while the other two are next.
  const dobStarted = mSel !== '' || dSel !== '' || ySel !== '';
  const dobError = dobStarted ? undefined : dobAttempted || errors.dob ? validateDob(dob) : undefined;

  return (
    <form
      onSubmit={(e) => { setDobAttempted(true); onSubmit(e); }}
      className="signup-fields"
      noValidate
    >
      {/* Profile photo — Tirbeo style (like MyProfile): tappable circle
          avatar with a camera badge; tap anywhere on it to pick/change. */}
      <div className="ig-profile">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isSubmitting}
          aria-label={profilePic ? 'Change profile photo' : 'Add profile photo'}
          className="ig-avatar-btn"
        >
          <span className="ig-avatar" aria-hidden="true">
            {profilePic ? (
              <img src={profilePic} alt="" className="size-full object-cover" />
            ) : (
              <SymbolAvatarPlaceholder className="avatar-ph" />
            )}
          </span>
          <span className="ig-avatar-badge" aria-hidden="true">
            <SfCamera />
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
        <p className="ig-avatar-title">Profile photo</p>
        <p className="ig-avatar-hint">Square • JPG, PNG or WebP • 5 MB — optional</p>
        {profilePic && (
          <button
            type="button"
            onClick={onRemoveProfilePic}
            disabled={isSubmitting}
            aria-label="Remove profile photo"
            className="ig-remove"
          >
            <SymbolTrash />
            Remove picture
          </button>
        )}
      </div>

      {/* Gender — full-width dropdown (IG-flat field + option list). */}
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

      {/* Date of birth — hint, then inline Month/Day/Year dropdown fields. */}
      <div>
        <span className="tb-label">Date of birth</span>
        <p className="ig-dob-hint">This helps make sure you have the right experience for your age.</p>
        <div className={`dob-plate${dobError ? ' is-invalid' : ''}`}>
          <div className="dob-cell">
            <DobDropdown
              label="Birth month"
              placeholder="Month"
              options={MONTHS.map((m, i) => ({ value: String(i), label: m }))}
              value={mSel}
              abbreviate
              disabled={isSubmitting}
              onSelect={(v) => { commit(Number(v), day, year); handleBlur('dob'); }}
            />
          </div>
          <div className="dob-cell">
            <DobDropdown
              label="Birth day"
              placeholder="Day"
              options={Array.from({ length: dayCount }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
              value={dSel}
              disabled={isSubmitting}
              onSelect={(v) => { commit(month, Number(v), year); handleBlur('dob'); }}
            />
          </div>
          <div className="dob-cell">
            <DobDropdown
              label="Birth year"
              placeholder="Year"
              options={YEARS.map((y) => ({ value: String(y), label: String(y) }))}
              value={ySel}
              disabled={isSubmitting}
              onSelect={(v) => { commit(month, day, Number(v)); handleBlur('dob'); }}
            />
          </div>
        </div>
        {dobError && (
          <p role="alert" className="tb-hint tb-error">{dobError}</p>
        )}
      </div>

      <div className="signup-actions">
        <SecondaryButton type="button" onClick={onBack}>
          Back
        </SecondaryButton>
        <PrimaryButton type="submit" disabled={!step2Complete} loading={isSubmitting}>
          Next
        </PrimaryButton>
      </div>
    </form>
  );
};

SignupStep2.displayName = 'SignupStep2';
