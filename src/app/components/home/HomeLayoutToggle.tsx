'use client';

import type { DepartmentTheme } from '@/app/constants/themes';

export type HomeAttendanceLayout = 'phone' | 'classic';

interface HomeLayoutToggleProps {
  layout: HomeAttendanceLayout;
  onChange: (layout: HomeAttendanceLayout) => void;
  theme?: DepartmentTheme;
}

/** Switch the supervisor home between the phone cards and the previous layout. */
export function HomeLayoutToggle({ layout, onChange, theme }: HomeLayoutToggleProps) {
  const isSaqiya = theme?.id === 'saqiya';
  const options: { id: HomeAttendanceLayout; label: string }[] = [
    { id: 'phone', label: 'Phone' },
    { id: 'classic', label: 'Classic' },
  ];

  return (
    <div className="mt-4 flex w-full flex-col items-center gap-1.5 sm:items-start">
      <div
        className={`flex w-full max-w-xs overflow-hidden p-1 ${
          isSaqiya
            ? 'rounded-2xl border-2 border-theme-accent bg-theme-white'
            : 'rounded-2xl border border-gray-300 bg-gray-100'
        }`}
      >
        {options.map((opt) => {
          const on = layout === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(opt.id)}
              className={`min-h-11 flex-1 rounded-xl text-sm font-semibold touch-manipulation ${
                on
                  ? isSaqiya
                    ? 'bg-theme-primary text-theme-white'
                    : 'bg-white text-[#710D15] shadow'
                  : isSaqiya
                    ? 'text-theme-accent'
                    : 'text-gray-600'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
      <p className={`text-xs ${isSaqiya ? 'text-theme-accent/70' : 'text-gray-500'}`}>
        {layout === 'phone'
          ? 'Large buttons for a phone. Classic is the previous card layout.'
          : 'Previous layout. Switch back to Phone to compare.'}
      </p>
    </div>
  );
}
