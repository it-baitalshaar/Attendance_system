'use client';

import { useEffect, useState } from 'react';

interface NoteChipsProps {
  chips: readonly string[];
  value: string;
  disabled?: boolean;
  placeholder: string;
  onChange: (next: string) => void;
  /** Explicit empty note. Used by the swipe deck so a blank note is a choice. */
  noneLabel?: string;
  noneSelected?: boolean;
  onNone?: () => void;
}

/**
 * Tap a chip to store that exact string. "Other" reveals the same free-text
 * field the classic card uses. Tapping the selected chip clears the note.
 */
export function NoteChips({
  chips,
  value,
  disabled,
  placeholder,
  onChange,
  noneLabel,
  noneSelected,
  onNone,
}: NoteChipsProps) {
  const known = chips.some((chip) => chip === value);
  const [otherOpen, setOtherOpen] = useState(Boolean(value) && !known);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
    if (value && !chips.some((chip) => chip === value)) setOtherOpen(true);
  }, [value, chips]);

  const showOther = otherOpen || (Boolean(value) && !known);

  return (
    <div className="w-full">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-theme-accent/70">Notes</p>
      <div className="flex flex-wrap gap-2">
        {chips.map((chip) => {
          const selected = value === chip;
          return (
            <button
              key={chip}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => {
                setOtherOpen(false);
                onChange(selected ? '' : chip);
              }}
              className={`min-h-11 max-w-full rounded-full px-3.5 text-left text-sm font-medium transition touch-manipulation ${
                selected
                  ? 'bg-theme-accent text-theme-white shadow-sm'
                  : 'border border-theme-accent/15 bg-white text-theme-accent hover:bg-theme-subtle'
              }`}
            >
              {chip}
            </button>
          );
        })}
        {noneLabel && (
          <button
            type="button"
            disabled={disabled}
            data-no-note
            aria-pressed={Boolean(noneSelected)}
            onClick={() => {
              setOtherOpen(false);
              onNone?.();
            }}
            className={`min-h-11 rounded-full px-3.5 text-sm font-medium transition touch-manipulation ${
              noneSelected
                ? 'bg-theme-accent text-theme-white shadow-sm'
                : 'border border-theme-accent/15 bg-white text-theme-accent hover:bg-theme-subtle'
            }`}
          >
            {noneLabel}
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          aria-pressed={showOther}
          onClick={() => {
            setOtherOpen((open) => {
              const next = !open;
              if (!next && !known) onChange('');
              return next;
            });
          }}
          className={`min-h-11 rounded-full px-3.5 text-sm font-medium transition touch-manipulation ${
            showOther
              ? 'bg-theme-accent text-theme-white shadow-sm'
              : 'border border-dashed border-theme-accent/30 bg-white text-theme-accent'
          }`}
        >
          Other
        </button>
      </div>
      {showOther && (
        <textarea
          value={known ? draft : value}
          disabled={disabled}
          placeholder={placeholder}
          rows={2}
          onChange={(e) => {
            const next = e.target.value;
            setDraft(next);
            onChange(next);
          }}
          className="mt-2 w-full rounded-2xl border border-theme-accent/15 bg-white p-3 text-base text-theme-accent shadow-sm outline-none focus:border-theme-primary"
        />
      )}
    </div>
  );
}
