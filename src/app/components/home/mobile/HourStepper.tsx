'use client';

interface HourStepperProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  quick: number[];
  disabled?: boolean;
  onChange: (hours: number) => void;
}

function sameHour(a: number, b: number) {
  return Math.abs(a - b) < 0.01;
}

function formatHour(n: number) {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** Tap-sized − / + control plus a few quick-pick hour chips. Writes nothing by itself. */
export function HourStepper({
  label,
  value,
  min,
  max,
  step = 1,
  quick,
  disabled,
  onChange,
}: HourStepperProps) {
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * 100) / 100));

  return (
    <div className="w-full">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-theme-accent/70">{label}</p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled || value <= min + 0.001}
          onClick={() => onChange(clamp(value - step))}
          aria-label={`Decrease ${label}`}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-theme-accent/15 bg-white text-2xl leading-none text-theme-accent shadow-sm transition active:scale-95 disabled:opacity-40 touch-manipulation"
        >
          −
        </button>
        <div className="min-w-[4.75rem] flex-1 rounded-2xl bg-theme-subtle py-2 text-center">
          <span className="text-xl font-semibold tabular-nums text-theme-accent">{formatHour(value)}</span>
          <span className="ml-1 text-sm text-theme-accent/70">h</span>
        </div>
        <button
          type="button"
          disabled={disabled || value >= max - 0.001}
          onClick={() => onChange(clamp(value + step))}
          aria-label={`Increase ${label}`}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-theme-accent/15 bg-white text-2xl leading-none text-theme-accent shadow-sm transition active:scale-95 disabled:opacity-40 touch-manipulation"
        >
          +
        </button>
      </div>
      {quick.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {quick.map((q) => {
            const selected = sameHour(value, q);
            return (
              <button
                key={q}
                type="button"
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => onChange(q)}
                className={`min-h-11 rounded-full px-3.5 text-sm font-medium transition touch-manipulation ${
                  selected
                    ? 'bg-theme-primary text-theme-white shadow-sm'
                    : 'border border-theme-accent/15 bg-white text-theme-accent hover:bg-theme-subtle'
                }`}
              >
                {formatHour(q)}h
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
