'use client';

import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/redux/store';
import { overtime_hours } from '@/redux/slice';
import { fetchDepartmentsService } from '@/app/admin/services/departmentService';
import { useOptionalOvertimeCalendarContext } from '@/app/context/OvertimeCalendarContext';
import { useProjectOvertimeCalendarSync } from '@/app/hooks/useProjectOvertimeCalendarSync';
import {
  OVERTIME_TYPE_LABELS,
  type OvertimeType,
  DEFAULT_OVERTIME_TYPE,
  normalizeOvertimeType,
} from '@/app/constants/overtime';
import { HourStepper } from '@/app/components/home/mobile/HourStepper';

const OVERTIME_TYPES = Object.keys(OVERTIME_TYPE_LABELS) as OvertimeType[];

export interface OvertimeHoursFieldsProps {
  employee_id: string;
  project_index: number;
  /** When false, nothing is rendered. */
  show: boolean;
  /** Options for the hours `<select>` (e.g. from renderOvertime()). */
  hoursSelectChildren: React.ReactNode;
  hoursPlaceholder: string;
  /**
   * `chips` swaps the two `<select>`s for tap targets. The dispatched
   * `overtime_hours` payload is unchanged.
   */
  variant?: 'select' | 'chips';
  /** Hour values for `variant="chips"` (0–12 construction/maintenance, 0–4 other). */
  hourChoices?: number[];
  /** Swipe deck only. Fired when a chip is tapped, not when the select changes. */
  onChipsChange?: (kind: 'hours' | 'type') => void;
  /** Swipe deck only. Reports whether the type chips are on screen. */
  onChipsControls?: (controls: { showType: boolean }) => void;
}

export function OvertimeHoursFields({
  employee_id,
  project_index,
  show,
  hoursSelectChildren,
  hoursPlaceholder,
  variant = 'select',
  hourChoices,
  onChipsChange,
  onChipsControls,
}: OvertimeHoursFieldsProps) {
  const dispatch = useDispatch<AppDispatch>();
  const calendar = useOptionalOvertimeCalendarContext();
  useProjectOvertimeCalendarSync(employee_id, project_index);
  const department = useSelector((s: RootState) => s.project.department);
  const [allowedTypesByDepartment, setAllowedTypesByDepartment] = React.useState<
    Record<string, { holiday: boolean; publicHoliday: boolean }>
  >({});
  const employee1 = useSelector((s: RootState) =>
    s.project.employees.find((e) => e.employee_id === employee_id)
  );
  const proj = employee1?.projects?.projectId?.[project_index];
  const statusEmployee = employee1?.employee_status?.[0]?.status_employee ?? null;
  const deptKey = (department ?? '').trim().toLowerCase();
  const deptOptions = allowedTypesByDepartment[deptKey];
  const allowHoliday = deptOptions ? deptOptions.holiday : true;
  const allowPublicHoliday = deptOptions ? deptOptions.publicHoliday : true;

  const resolvedDefault = React.useMemo(() => {
    if (calendar && !calendar.loading) {
      return calendar.resolveDefault(statusEmployee);
    }
    return DEFAULT_OVERTIME_TYPE;
  }, [calendar, calendar?.loading, statusEmployee]);

  const allowedTypes = OVERTIME_TYPES.filter((type) => {
    if (type === resolvedDefault) return true;
    if (type === 'holiday') return allowHoliday;
    if (type === 'public_holiday') return allowPublicHoliday;
    return true;
  });
  const showTypeSelector =
    allowedTypes.length > 1 || !allowedTypes.includes(DEFAULT_OVERTIME_TYPE);

  React.useEffect(() => {
    if (variant !== 'chips' || !onChipsControls) return;
    onChipsControls({ showType: Boolean(show) && showTypeSelector });
  }, [variant, show, showTypeSelector, onChipsControls]);

  const persistedType = normalizeOvertimeType(proj?.overtime_type);
  const typeVal = allowedTypes.includes(persistedType)
    ? persistedType
    : allowedTypes.includes(resolvedDefault)
      ? resolvedDefault
      : DEFAULT_OVERTIME_TYPE;
  const hoursNum = proj?.overtime;
  const hoursSelectValue =
    hoursNum === undefined || hoursNum === null ? '' : String(hoursNum);

  React.useEffect(() => {
    let cancelled = false;
    fetchDepartmentsService()
      .then((rows) => {
        if (cancelled) return;
        const next: Record<string, { holiday: boolean; publicHoliday: boolean }> = {};
        rows.forEach((d) => {
          if (!d.name) return;
          next[d.name.trim().toLowerCase()] = {
            holiday: d.allow_holiday_overtime !== false,
            publicHoliday: d.allow_public_holiday_overtime !== false,
          };
        });
        setAllowedTypesByDepartment(next);
      })
      .catch(() => {
        if (!cancelled) setAllowedTypesByDepartment({});
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /** Apply calendar default (weekend / public holiday OT) when date or status requires it. */
  React.useEffect(() => {
    if (!proj || !show || !calendar || calendar.loading) return;
    const target = resolvedDefault;
    if (target === 'normal') return;
    if (!allowedTypes.includes(target)) return;
    if (persistedType === target) return;

    const h = typeof proj.overtime === 'number' ? proj.overtime : 0;
    dispatch(
      overtime_hours({
        overtime_Hours: h,
        employee_id,
        project_index,
        overtime_type: target,
      })
    );
  }, [
    proj,
    show,
    calendar,
    calendar?.loading,
    resolvedDefault,
    allowedTypes,
    persistedType,
    dispatch,
    employee_id,
    project_index,
  ]);

  const commitType = (t: OvertimeType) => {
    const h = typeof proj?.overtime === 'number' ? proj.overtime : 0;
    dispatch(
      overtime_hours({
        overtime_Hours: h,
        employee_id,
        project_index,
        overtime_type: t,
      })
    );
  };

  const commitHours = (hours: number) => {
    dispatch(
      overtime_hours({
        overtime_Hours: hours,
        employee_id,
        project_index,
        overtime_type: typeVal,
      })
    );
  };

  const handleTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    commitType(normalizeOvertimeType(e.target.value));
  };

  const handleHoursChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    commitHours(parseInt(e.target.value, 10));
  };

  if (!show) return null;

  const calendarHint =
    calendar && !calendar.loading && resolvedDefault !== 'normal' && typeVal === resolvedDefault
      ? resolvedDefault === 'public_holiday'
        ? 'Default: public holiday overtime for this date'
        : 'Default: weekend overtime for this date'
      : null;

  const choices = hourChoices && hourChoices.length > 0 ? hourChoices : [0];
  const overtimeQuick = choices.filter((n) => [0, 1, 2, 4, 8].includes(n));
  const overtimeValue = typeof hoursNum === 'number' && Number.isFinite(hoursNum) ? hoursNum : 0;

  return (
    <div className="w-full mt-5 space-y-2">
      {showTypeSelector && (
        <>
          <label className="block text-sm font-medium text-gray-800 w-full text-left">
            Overtime type
          </label>
          {variant === 'chips' ? (
            <div className="flex flex-wrap gap-2">
              {allowedTypes.map((k) => {
                const selected = typeVal === k;
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      commitType(k);
                      onChipsChange?.('type');
                    }}
                    className={`min-h-11 rounded-full px-3.5 text-left text-sm font-medium touch-manipulation ${
                      selected
                        ? 'bg-theme-primary text-white shadow-sm'
                        : 'border border-gray-300 bg-white text-gray-800'
                    }`}
                  >
                    {OVERTIME_TYPE_LABELS[k]}
                  </button>
                );
              })}
            </div>
          ) : (
            <select
              value={typeVal}
              onChange={handleTypeChange}
              className="text-black p-2 border rounded-lg focus:ring focus:ring-blue-200 w-full"
            >
              {allowedTypes.map((k) => (
                <option key={k} value={k}>
                  {OVERTIME_TYPE_LABELS[k]}
                </option>
              ))}
            </select>
          )}
          {calendarHint && (
            <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
              {calendarHint}
            </p>
          )}
        </>
      )}
      {variant === 'chips' ? (
        <HourStepper
          label={hoursPlaceholder}
          value={overtimeValue}
          min={0}
          max={Math.max(...choices)}
          quick={overtimeQuick}
          onChange={(hours) => {
            commitHours(hours);
            onChipsChange?.('hours');
          }}
        />
      ) : (
        <select
          value={hoursSelectValue}
          onChange={handleHoursChange}
          className="text-black p-2 border rounded-lg focus:ring focus:ring-blue-200 w-full"
        >
          <option value="" disabled>
            {hoursPlaceholder}
          </option>
          {hoursSelectChildren}
        </select>
      )}
    </div>
  );
}
