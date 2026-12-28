/**
 * Attendance Report — pre-joining window.
 *
 * Single source of truth for "which calendar days is this employee expected to
 * have attendance for?". An employee who joined on 6 Nov is not a gap on 26 Oct
 * – 5 Nov, so those days must not appear as `no attendance record`, and must not
 * inflate the `Not recorded` / `Missing` counters (screen, print/PDF, e-mail).
 *
 * Joining date is stored on `Employee.joining_date` (migration
 * `add_employee_joining_date.sql`). Employees without a joining date keep the
 * original behaviour: the whole report range is expected.
 *
 * The hide toggle is remembered per department in localStorage, mirroring the
 * template pick in `attendanceReportTemplate.ts`. It defaults to ON because a
 * pre-joining day is never a payroll problem.
 */

import type { AttendanceReportDay } from '@/app/admin/types/attendanceReport';

const HIDE_STORAGE_PREFIX = 'attendanceReportHidePreJoin';

function toLocalIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIso(value: string | null | undefined): Date | null {
  const text = String(value ?? '').trim().slice(0, 10);
  if (!text) return null;
  const d = new Date(text + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Inclusive day count between two ISO dates (0 when either is missing/invalid). */
export function inclusiveDayCount(from: string, to: string): number {
  const a = parseIso(from);
  const b = parseIso(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
}

export interface ExpectedWindow {
  /** First expected day — later of the period start and the joining date. */
  from: string;
  /** Last expected day — the period end, unless an inactive employee's tail was hidden. */
  to: string;
  /** Inclusive length of the expected window. */
  days: number;
  /**
   * Period days that fall before the joining date. Empty when the joining date
   * is unknown, earlier than the period, or hiding is off.
   */
  preJoinDates: string[];
  /**
   * Period days after an inactive employee's last recorded day. Empty unless the
   * hidden-tail rule applies (see `hideInactiveTail`).
   */
  inactiveDates: string[];
}

/**
 * Resolves the expected-attendance window for one employee.
 *
 * Two independent trims, applied in order:
 * 1. Pre-joining — days before `joining_date` are not expected (`hidePreJoin`).
 * 2. Inactive tail — when the employee is `inactive` and has a last recorded day,
 *    nothing after that day is expected (`hideInactiveTail`). An inactive employee
 *    can no longer be submitted, so the empty tail is a bookkeeping artefact.
 *
 * `hidePreJoin` false → the whole period is expected (original behaviour).
 * The joining day itself IS expected — only strictly earlier days are skipped.
 */
export function resolveExpectedWindow(params: {
  calFrom: string;
  calTo: string;
  joiningDate?: string | null;
  hidePreJoin: boolean;
  /** `Employee.status` — `inactive` trims the tail after the last recorded day. */
  status?: string | null;
  /** Last day with a recorded attendance row in the period (YYYY-MM-DD). */
  lastRecordedDate?: string | null;
  /** Report toggle: hide days after an inactive employee's last recorded day. */
  hideInactiveTail?: boolean;
}): ExpectedWindow {
  const {
    calFrom,
    calTo,
    joiningDate,
    hidePreJoin,
    status,
    lastRecordedDate,
    hideInactiveTail = true,
  } = params;
  const periodFrom = String(calFrom ?? '').trim().slice(0, 10);
  const periodTo = String(calTo ?? '').trim().slice(0, 10);

  const full: ExpectedWindow = {
    from: periodFrom,
    to: periodTo,
    days: inclusiveDayCount(periodFrom, periodTo),
    preJoinDates: [],
    inactiveDates: [],
  };

  let base: ExpectedWindow = full;

  if (hidePreJoin) {
    const joined = parseIso(joiningDate);
    const start = parseIso(periodFrom);
    const end = parseIso(periodTo);
    if (joined && start && end) {
      if (joined.getTime() > end.getTime()) {
        // Period ends before the joining date: no expected days at all.
        base = {
          from: periodTo,
          to: periodTo,
          days: 0,
          preJoinDates: eachIsoDay(start, end),
          inactiveDates: [],
        };
      } else if (joined.getTime() > start.getTime()) {
        base = {
          from: toLocalIso(joined),
          to: periodTo,
          days: inclusiveDayCount(toLocalIso(joined), periodTo),
          preJoinDates: eachIsoDay(start, new Date(joined.getTime() - 86400000)),
          inactiveDates: [],
        };
      }
    }
  }

  return applyInactiveTail(base, {
    periodFrom,
    periodTo,
    status,
    lastRecordedDate,
    hideInactiveTail,
  });
}

/**
 * Trims an expected window so an inactive employee is not expected after their
 * last recorded day. No-op for active employees, unknown status, or no records.
 */
function applyInactiveTail(
  window: ExpectedWindow,
  params: {
    periodFrom: string;
    periodTo: string;
    status?: string | null;
    lastRecordedDate?: string | null;
    hideInactiveTail: boolean;
  }
): ExpectedWindow {
  const { periodFrom, periodTo, status, lastRecordedDate, hideInactiveTail } = params;

  if (!hideInactiveTail) return window;
  if (String(status ?? '').trim().toLowerCase() !== 'inactive') return window;

  const last = parseIso(lastRecordedDate);
  const start = parseIso(window.from);
  const end = parseIso(window.to);
  if (!last || !start || !end) return window;
  // Already ends at or before the last recorded day — nothing to trim.
  if (last.getTime() >= end.getTime()) return window;
  // Last record predates the expected window: no expected days remain.
  const newTo = toLocalIso(last);
  const inactiveDates =
    last.getTime() < start.getTime()
      ? eachIsoDay(start, end)
      : eachIsoDay(new Date(last.getTime() + 86400000), end);

  return {
    from: window.from,
    to: hiddenEnd(newTo, window.from),
    days: Math.max(0, inclusiveDayCount(window.from, newTo)),
    preJoinDates: window.preJoinDates,
    inactiveDates,
  };
}

/** When the trimmed end falls before the window start, collapse to a 0-day window. */
function hiddenEnd(newTo: string, windowFrom: string): string {
  return newTo < windowFrom ? windowFrom : newTo;
}

function eachIsoDay(from: Date, to: Date): string[] {
  const out: string[] = [];
  const cur = new Date(from.getTime());
  while (cur.getTime() <= to.getTime()) {
    out.push(toLocalIso(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

/** Wording shown on the report for an employee the supervisor marked inactive. */
export const INACTIVE_SUPERVISOR_NOTE =
  'Marked inactive by supervisor — employee is on vacation or may have resigned';

export interface InactiveEmployeeNotice {
  /** True when the report should show the supervisor inactive note. */
  show: boolean;
  /** Last recorded attendance day in the report period (YYYY-MM-DD), null when none. */
  lastRecordedDate: string | null;
  /** Recorded attendance days inside the period (active days). */
  activeDays: number;
}

/**
 * Decides whether an inactive employee needs the supervisor note on the report.
 *
 * Only employees who were active for part of the period and then stopped
 * (last recorded day before the period end) are flagged — e.g. an employee
 * active half the month or a little before the supervisor marked them inactive
 * (vacation or possible resignation). Employees inactive from a previous month
 * (no rows in this period) or who finished the full period are not flagged.
 */
export function resolveInactiveEmployeeNotice(params: {
  status?: string | null;
  days: AttendanceReportDay[];
  calFrom: string;
  calTo: string;
}): InactiveEmployeeNotice {
  const empty: InactiveEmployeeNotice = {
    show: false,
    lastRecordedDate: null,
    activeDays: 0,
  };
  const { status, days, calFrom, calTo } = params;
  if (String(status ?? '').trim().toLowerCase() !== 'inactive') return empty;

  const from = parseIso(calFrom);
  const to = parseIso(calTo);
  if (!from || !to) return empty;
  const start = toLocalIso(from);
  const end = toLocalIso(to);

  const recorded = days
    .map((d) => String(d.date ?? '').trim().slice(0, 10))
    .filter((d) => d >= start && d <= end)
    .sort();

  if (recorded.length === 0) return empty;
  const last = recorded[recorded.length - 1];
  return {
    show: last < end,
    lastRecordedDate: last,
    activeDays: recorded.length,
  };
}

/** Calendar days in the window that have no attendance row. */
export function missingDatesInWindow(
  days: AttendanceReportDay[],
  window: ExpectedWindow
): string[] {
  const from = parseIso(window.from);
  const to = parseIso(window.to);
  if (!from || !to || window.days <= 0) return [];

  const recorded = new Set(days.map((d) => String(d.date ?? '').slice(0, 10)));
  const missing: string[] = [];
  const cur = new Date(from.getTime());
  while (cur.getTime() <= to.getTime()) {
    const iso = toLocalIso(cur);
    if (!recorded.has(iso)) missing.push(iso);
    cur.setDate(cur.getDate() + 1);
  }
  return missing;
}

// ── Remembered toggle (per department, like attendanceReportTemplate) ──

/** `All departments` is its own scope so it remembers a separate choice. */
function scopeKey(department: string | null | undefined): string {
  const name = (department ?? '').trim();
  return name ? name.toLowerCase() : '__all__';
}

export function hidePreJoinStorageKey(department: string | null | undefined): string {
  return `${HIDE_STORAGE_PREFIX}:${scopeKey(department)}`;
}

/**
 * Remembered pick for a scope. Defaults to `true` (hide) — the safe choice,
 * since pre-joining days were never payroll absences.
 */
export function readRememberedHidePreJoin(
  department: string | null | undefined
): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(hidePreJoinStorageKey(department));
    return raw === null ? true : raw !== 'false';
  } catch {
    return true;
  }
}

export function rememberHidePreJoin(
  department: string | null | undefined,
  hide: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(hidePreJoinStorageKey(department), String(hide));
  } catch {
    // Private mode / storage disabled — the in-memory selection still works.
  }
}

// ── Inactive tail toggle (per department, same pattern) ──

const HIDE_INACTIVE_STORAGE_PREFIX = 'attendanceReportHideInactiveTail';

export function hideInactiveTailStorageKey(department: string | null | undefined): string {
  return `${HIDE_INACTIVE_STORAGE_PREFIX}:${scopeKey(department)}`;
}

/**
 * Remembered pick for a scope. Defaults to `true` (hide) — an inactive employee
 * can no longer be submitted, so their empty tail is never a payroll absence.
 */
export function readRememberedHideInactiveTail(
  department: string | null | undefined
): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(hideInactiveTailStorageKey(department));
    return raw === null ? true : raw !== 'false';
  } catch {
    return true;
  }
}

export function rememberHideInactiveTail(
  department: string | null | undefined,
  hide: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(hideInactiveTailStorageKey(department), String(hide));
  } catch {
    // Private mode / storage disabled — the in-memory selection still works.
  }
}
