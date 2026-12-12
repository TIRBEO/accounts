'use client';

import React, { useEffect, useRef, useState } from 'react';
import { GENDERS } from '../../../lib/profile-fields';
import { validateDob } from '../../../lib/validations';
import { MONTHS, YEARS, parseDob, formatDate, daysFor, formatDobLabel } from '../../../lib/dob';

/* ═══════════════════════════════════════════════════════════════════════
   Personal details — two plain dropdowns under their fields. Grey surface
   with white ink in the dark theme, white surface with grey ink in daylight.
   ═══════════════════════════════════════════════════════════════════════ */

/* Escape and a click outside close the menu. The trigger is the field button,
   so its own click is already handled by the parent. */
function useDismiss(ref: React.RefObject<HTMLDivElement | null>, onClose: () => void) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current();
      }
    };
    const onDown = (e: PointerEvent) => {
      const node = ref.current;
      if (!node) return;
      const target = e.target as Node;
      if (node.contains(target)) return;
      const trigger = node.parentElement?.querySelector('.picker-btn');
      if (trigger && trigger.contains(target)) return;
      closeRef.current();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [ref]);
}

function Check() {
  return (
    <svg className="dd-check" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m3 8.5 3.2 3L13 4.5" />
    </svg>
  );
}

/* ── Gender: a list of rows, one tap answers and closes ────────────────── */

export function GenderMenu({
  gender,
  onSelect,
  onClose,
  disabled = false,
}: {
  gender: string;
  onSelect: (value: string) => void;
  onClose: () => void;
  disabled?: boolean;
}) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  useDismiss(menuRef, onClose);

  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('.dd-option')?.focus();
  }, []);

  return (
    <div ref={menuRef} className="dd-menu" role="listbox" aria-label="Gender">
      {GENDERS.map((option) => {
        const selected = gender === option;
        return (
          <button
            key={option}
            type="button"
            role="option"
            aria-selected={selected}
            disabled={disabled}
            className={`dd-option${selected ? ' is-selected' : ''}`}
            onClick={() => onSelect(option)}
          >
            <span>{option}</span>
            {selected && <Check />}
          </button>
        );
      })}
    </div>
  );
}

/* ── Date of birth: three scroll wheels inside the same dropdown ───────── */

function Wheel({
  label,
  items,
  value,
  onChange,
  disabled,
}: {
  label: string;
  items: { value: number; label: string }[];
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
}) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef(new Map<number, HTMLButtonElement | null>());

  // The current answer starts in the middle of the wheel.
  useEffect(() => {
    const list = listRef.current;
    const selected = itemRefs.current.get(value);
    if (!list || !selected) return;
    list.scrollTop = selected.offsetTop - list.clientHeight / 2 + selected.offsetHeight / 2;
    // Only on mount: after that the wheel belongs to the finger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="dd-wheel">
      <span className="dd-wheel-cap" aria-hidden>{label}</span>
      <div ref={listRef} className="dd-wheel-list" role="listbox" aria-label={label}>
        {items.map((item) => {
          const selected = item.value === value;
          return (
            <button
              key={item.value}
              type="button"
              role="option"
              aria-selected={selected}
              disabled={disabled}
              ref={(el) => { itemRefs.current.set(item.value, el); }}
              className={`dd-wheel-item${selected ? ' is-selected' : ''}`}
              onClick={() => onChange(item.value)}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function DobMenu({
  dob,
  onSave,
  onClose,
  disabled = false,
}: {
  dob: string;
  onSave: (value: string) => void;
  onClose: () => void;
  disabled?: boolean;
}) {
  const parsed = parseDob(dob);
  const [m, setM] = useState(parsed.month);
  const [d, setD] = useState(parsed.day);
  const [y, setY] = useState(parsed.year);

  const menuRef = useRef<HTMLDivElement | null>(null);
  useDismiss(menuRef, onClose);

  const dayCount = daysFor(m, y);
  const day = Math.min(d, dayCount);
  const value = formatDate(y, m, day);
  const dateError = value ? validateDob(value) : undefined;
  const complete = value !== '' && !dateError;

  const pickMonth = (next: number) => {
    setM(next);
    setD((cur) => (cur ? Math.min(cur, daysFor(next, y)) : cur));
  };
  const pickYear = (next: number) => {
    setY(next);
    setD((cur) => (cur ? Math.min(cur, daysFor(m, next)) : cur));
  };

  return (
    <div ref={menuRef} className="dd-menu dd-menu--dob" role="dialog" aria-label="Date of birth">
      <div className="dd-head">
        <span className="dd-title">Date of birth</span>
        <span className="dd-value">{formatDobLabel(value) || 'Not set'}</span>
      </div>

      <div className="dd-wheels">
        <Wheel
          label="Month"
          value={m}
          disabled={disabled}
          onChange={pickMonth}
          items={MONTHS.map((name, i) => ({ value: i, label: name }))}
        />
        <Wheel
          label="Day"
          value={day}
          disabled={disabled}
          onChange={setD}
          items={Array.from({ length: dayCount }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
        />
        <Wheel
          label="Year"
          value={y}
          disabled={disabled}
          onChange={pickYear}
          items={YEARS.map((year) => ({ value: year, label: String(year) }))}
        />
      </div>

      {dateError && <p role="alert" className="dd-error">{dateError}</p>}

      <div className="dd-foot">
        <button type="button" className="dd-btn" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="dd-btn dd-btn--primary"
          disabled={!complete || disabled}
          onClick={() => onSave(value)}
        >
          Done
        </button>
      </div>
    </div>
  );
}
