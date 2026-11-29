'use client';

import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/redux/store';
import type { DepartmentTheme } from '@/app/constants/themes';
import { parseNotes } from '@/app/lib/attendanceNotesFormat';
import type { HomeEmployee } from '@/app/types/home';
import { SupervisorMobileCard } from './SupervisorMobileCard';
import { SupervisorSwipeDeck } from './SupervisorSwipeDeck';
import type { ProjectNameOverride } from './ProjectHoursEditor';
import { markAttendanceOnlyPresent, markHoursEmployeePresent } from './supervisorAttendanceActions';

type ListFilter = 'all' | 'unmarked' | 'exceptions';
type PhoneMode = 'list' | 'swipe';

const PHONE_MODE_KEY = 'homeAttendancePhoneMode';

interface SupervisorMobileBoardProps {
  employeeList: HomeEmployee[];
  loading: boolean;
  cardsLocked: boolean;
  showEntryMode: boolean;
  department: string;
  selectedDate: string;
  theme: DepartmentTheme;
  onSubmit: (
    unreviewed: Array<{ employee_id: string; name: string }>,
    reviewMessage?: string
  ) => void;
  projectsOverride?: ProjectNameOverride | null;
}

export function SupervisorMobileBoard({
  employeeList,
  loading,
  cardsLocked,
  showEntryMode,
  department,
  selectedDate,
  theme,
  onSubmit,
  projectsOverride,
}: SupervisorMobileBoardProps) {
  const dispatch = useDispatch<AppDispatch>();
  const employees = useSelector((state: RootState) => state.project.employees);
  const attendanceEntries = useSelector((state: RootState) => state.project.attendanceEntries);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ListFilter>('all');
  const [reviewed, setReviewed] = useState<Set<string>>(() => new Set());
  const [confirmed, setConfirmed] = useState<Set<string>>(() => new Set());
  const [mode, setMode] = useState<PhoneMode>('swipe');
  const isSaqiya = theme.id === 'saqiya';

  useEffect(() => {
    const saved = window.localStorage.getItem(PHONE_MODE_KEY);
    if (saved === 'list' || saved === 'swipe') {
      setMode(saved);
      return;
    }
    if (window.matchMedia('(min-width: 768px)').matches) setMode('list');
  }, []);

  const chooseMode = (next: PhoneMode) => {
    setMode(next);
    window.localStorage.setItem(PHONE_MODE_KEY, next);
  };

  useEffect(() => {
    setQuery('');
    setFilter('all');
    setReviewed(new Set());
    setConfirmed(new Set());
  }, [department, selectedDate]);

  useEffect(() => {
    if (!cardsLocked) return;
    const everyone = new Set(employeeList.map((emp) => emp.employee_id));
    setReviewed(everyone);
    setConfirmed(everyone);
  }, [cardsLocked, employeeList, department, selectedDate]);

  const isException = (emp: HomeEmployee) => {
    const reduxEmp = employees.find((row) => row.employee_id === emp.employee_id);
    const entry = attendanceEntries[emp.employee_id];
    if (showEntryMode) {
      const status = reduxEmp?.employee_status?.[0]?.status_attendance ?? entry?.status ?? 'present';
      const type = reduxEmp?.employee_status?.[0]?.status_employee ?? '';
      if (status !== 'present') return true;
      return Boolean(type && type !== 'Present');
    }
    const status = entry?.status ?? 'present';
    if (status !== 'present') return true;
    const type = parseNotes(entry?.notes ?? null).attendanceType;
    return Boolean(type && type !== 'Present');
  };

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employeeList;
    return employeeList.filter((emp) => {
      const reduxEmp = employees.find((row) => row.employee_id === emp.employee_id);
      const entry = attendanceEntries[emp.employee_id];
      const projectNames = (reduxEmp?.projects?.projectId ?? [])
        .map((row) => (Array.isArray(row.projectName) ? row.projectName.join(' ') : ''))
        .join(' ');
      const projectsText = parseNotes(entry?.notes ?? null).projectsText;
      const hay = [emp.name, emp.employee_id, emp.department, emp.position, projectNames, projectsText]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [employeeList, query, employees, attendanceEntries]);

  const visible = useMemo(() => {
    return searched.filter((emp) => {
      if (filter === 'unmarked' && reviewed.has(emp.employee_id)) return false;
      if (filter === 'exceptions' && !isException(emp)) return false;
      return true;
    });
    // isException closes over redux snapshots already listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, filter, reviewed, employees, attendanceEntries, showEntryMode]);

  const marked = employeeList.filter((emp) => reviewed.has(emp.employee_id)).length;
  const confirmedCount = employeeList.filter((emp) => confirmed.has(emp.employee_id)).length;
  const total = employeeList.length;
  const progressCount = mode === 'swipe' ? confirmedCount : marked;
  const progressWord = mode === 'swipe' ? 'confirmed' : 'marked';

  const markAllPresent = () => {
    employeeList.forEach((emp) => {
      if (showEntryMode) markHoursEmployeePresent(dispatch, emp.employee_id);
      else markAttendanceOnlyPresent(dispatch, emp.employee_id, attendanceEntries[emp.employee_id]?.notes ?? null);
    });
    setReviewed(new Set(employeeList.map((emp) => emp.employee_id)));
  };

  if (loading) {
    return (
      <div className="mt-8 flex flex-col items-center gap-3">
        <div className="h-10 w-10 animate-spin rounded-full border-4 border-theme-primary border-t-transparent" />
        <p className={isSaqiya ? 'text-theme-accent' : 'text-[#710D15]'}>Loading employees…</p>
      </div>
    );
  }

  if (!department) return null;

  const barClass = isSaqiya ? 'bg-theme-primary text-theme-white' : 'bg-[#710D15] text-white';

  return (
    <div className={`mt-4 w-full ${isSaqiya ? '' : 'supervisor-phone-default'}`}>
      <div className="sticky top-0 z-20 -mx-3 mb-3 border-b border-black/5 bg-theme-subtle/95 px-3 py-3 backdrop-blur sm:-mx-4 sm:px-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, ID, or project"
            className="min-h-12 w-full flex-1 rounded-2xl border border-theme-accent/15 bg-white px-4 text-base text-theme-accent shadow-sm"
          />
          {mode === 'list' && (
          <button
            type="button"
            disabled={cardsLocked || total === 0}
            onClick={markAllPresent}
            className={`min-h-12 shrink-0 rounded-2xl px-4 text-sm font-semibold text-white shadow-sm touch-manipulation disabled:opacity-50 ${
              isSaqiya ? 'bg-theme-accent' : 'bg-green-700'
            }`}
          >
            Mark all present
          </button>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <div className="flex min-h-11 flex-1 overflow-hidden rounded-2xl bg-white p-1 shadow-sm">
            {(
              [
                ['swipe', 'Swipe'],
                ['list', 'List'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                aria-pressed={mode === id}
                onClick={() => chooseMode(id)}
                className={`min-h-10 flex-1 rounded-xl text-sm font-semibold touch-manipulation ${
                  mode === id
                    ? isSaqiya
                      ? 'bg-theme-primary text-theme-white'
                      : 'bg-[#710D15] text-white'
                    : 'text-theme-accent'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {mode === 'list' && (
        <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
          {(
            [
              ['all', 'All'],
              ['unmarked', 'Not marked'],
              ['exceptions', 'Exceptions'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`min-h-10 shrink-0 rounded-full px-3.5 text-sm font-medium touch-manipulation ${
                filter === id
                  ? isSaqiya
                    ? 'bg-theme-primary text-theme-white'
                    : 'bg-[#710D15] text-white'
                  : 'bg-white text-theme-accent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        )}
        {mode === 'list' ? (
          <p className="mt-1 text-xs text-theme-accent/70">
            Present is the starting point. Mark all present, then change anyone who is off, sick, or on a half day. A weekend or holiday is suggested only when that person has no status yet.
          </p>
        ) : (
          <p className="mt-1 text-xs text-theme-accent/70">
            Each person is confirmed on their own card. Mark all present stays on List.
          </p>
        )}
      </div>

      {mode === 'swipe' ? (
        <SupervisorSwipeDeck
          key={`${department}|${selectedDate}|${query}`}
          employees={searched}
          confirmed={confirmed}
          department={department}
          showEntryMode={showEntryMode}
          disabled={cardsLocked}
          theme={theme}
          projectsOverride={projectsOverride}
          onConfirmed={(id) =>
            setConfirmed((prev) => {
              if (prev.has(id)) return prev;
              const next = new Set(prev);
              next.add(id);
              return next;
            })
          }
          onUnconfirm={(id) =>
            setConfirmed((prev) => {
              if (!prev.has(id)) return prev;
              const next = new Set(prev);
              next.delete(id);
              return next;
            })
          }
          onShowList={() => chooseMode('list')}
        />
      ) : visible.length === 0 ? (
        <p className="py-10 text-center text-sm text-theme-accent/70">No employees match this search.</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((emp) => (
            <SupervisorMobileCard
              key={emp.employee_id}
              employee={emp}
              department={department}
              showEntryMode={showEntryMode}
              disabled={cardsLocked}
              reviewed={reviewed.has(emp.employee_id)}
              theme={theme}
              projectsOverride={projectsOverride}
              onReviewed={(id) =>
                setReviewed((prev) => {
                  if (prev.has(id)) return prev;
                  const next = new Set(prev);
                  next.add(id);
                  return next;
                })
              }
            />
          ))}
        </div>
      )}

      <div
        className={`fixed inset-x-0 bottom-0 z-30 border-t border-white/10 px-3 py-3 shadow-[0_-8px_24px_rgba(0,0,0,0.12)] ${barClass}`}
        style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto flex w-full max-w-6xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">
              {progressCount} of {total} {progressWord}
            </p>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/25">
              <div
                className="h-full rounded-full bg-white transition-all"
                style={{ width: total === 0 ? '0%' : `${Math.round((progressCount / total) * 100)}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              onSubmit(
                employeeList
                  .filter((emp) =>
                    mode === 'swipe' ? !confirmed.has(emp.employee_id) : !reviewed.has(emp.employee_id)
                  )
                  .map((emp) => ({ employee_id: emp.employee_id, name: emp.name })),
                mode === 'swipe'
                  ? 'Not confirmed yet. Finish this card — Confirm & Next, or the absence reason and note — before submitting. Submit would keep their current status.'
                  : undefined
              )
            }
            disabled={cardsLocked || total === 0}
            className="min-h-12 shrink-0 rounded-2xl bg-white px-5 text-sm font-semibold text-theme-accent shadow-sm touch-manipulation disabled:opacity-50"
          >
            Submit
          </button>
        </div>
      </div>
    </div>
  );
}
