/**
 * Attendance Report — vacation periods.
 *
 * Open-ended vacation periods (`employee_vacations.to_date IS NULL`) mean "away
 * since `from_date`, return date unknown". The report runs them to the end of
 * the period, then auto-closes them the day before the employee's next real
 * attendance. That keeps a returned employee from being painted as on vacation
 * forever without anyone having to edit the record.
 *
 * A day whose own status is V is ignored when looking for that "next real
 * attendance": an employee who keeps submitting Vacation is still away, so the
 * range must not close on their own vacation rows.
 */

import type { AttendanceReportDay } from '@/app/admin/types/attendanceReport';

/** Day before an ISO date (YYYY-MM-DD). Returns null for invalid input. */
export function dayBeforeIso(iso: string): string | null {
  const text = String(iso ?? '').trim().slice(0, 10);
  const [y, m, d] = text.split('-').map(Number);
  if (!y || !m || !d) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  return dt.toISOString().slice(0, 10);
}

/**
 * Effective last day of a vacation range for one employee.
 *
 * - Closed range (`toDate` set) → `toDate`.
 * - Open range → the day before the first recorded day strictly after
 *   `fromDate` whose status is not V, else `periodTo`.
 *
 * Returns null when the range cannot run at all (missing dates).
 */
export function resolveVacationEnd(params: {
  fromDate: string;
  toDate: string | null | undefined;
  /** The employee's recorded days for the period, any order. */
  recordedDays: Pick<AttendanceReportDay, 'date' | 'status_code'>[];
  /** Report period end (YYYY-MM-DD), inclusive. */
  periodTo: string;
}): string | null {
  const { fromDate, toDate, recordedDays, periodTo } = params;

  const start = String(fromDate ?? '').trim().slice(0, 10);
  if (!start) return null;

  const closed = String(toDate ?? '').trim().slice(0, 10);
  if (closed) return closed;

  const end = String(periodTo ?? '').trim().slice(0, 10);
  if (!end) return null;

  let firstBackToWork: string | null = null;
  for (const day of recordedDays) {
    const date = String(day.date ?? '').trim().slice(0, 10);
    if (!date || date <= start) continue;
    if (day.status_code === 'V') continue;
    if (firstBackToWork === null || date < firstBackToWork) firstBackToWork = date;
  }

  if (firstBackToWork === null) return end;
  return dayBeforeIso(firstBackToWork) ?? end;
}

/**
 * Calendar days a synthesized vacation range covers, clamped to the report
 * window. Empty when the range does not actually cover any day.
 */
export function clampVacationRange(params: {
  fromDate: string;
  toDate: string | null | undefined;
  periodFrom: string;
  periodTo: string;
  recordedDays: Pick<AttendanceReportDay, 'date' | 'status_code'>[];
}): { start: string; end: string } | null {
  const { fromDate, periodFrom, periodTo } = params;
  const resolvedTo = resolveVacationEnd(params);
  if (!resolvedTo) return null;

  const start = fromDate > periodFrom ? fromDate : periodFrom;
  const end = resolvedTo < periodTo ? resolvedTo : periodTo;
  if (!start || !end || start > end) return null;
  return { start, end };
}
