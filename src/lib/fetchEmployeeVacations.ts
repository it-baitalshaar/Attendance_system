/**
 * Vacation periods for the Attendance / Salary report period.
 *
 * Returns Map<employee_id, { from_date, to_date, note }[]> for ranges that
 * overlap [from, to]. `buildAttendanceReport` then adds any day inside a period
 * that has no Attendance row as a V (Vacation) day, so it is counted as vacation
 * and never reported as "no attendance record".
 *
 * `to_date` may be NULL: an open-ended period (no known return date). The report
 * runs it to the end of the period and auto-closes it before the next real
 * attendance — see `src/app/lib/attendanceReportVacation.ts`.
 *
 * Errors are non-fatal (empty map) — the report still renders when the
 * `employee_vacations` migration has not been applied yet.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

const EMPLOYEE_BATCH = 100;

export interface VacationRange {
  from_date: string;
  /** NULL = open-ended (return date unknown). */
  to_date: string | null;
  note?: string | null;
}

function toDateOnly(value: unknown): string | null {
  const text = String(value ?? '').trim().slice(0, 10);
  return text === '' ? null : text;
}

export async function fetchEmployeeVacationsForReport(
  supabase: SupabaseClient,
  params: { from: string; to: string; employeeIds: string[] }
): Promise<Map<string, VacationRange[]>> {
  const out = new Map<string, VacationRange[]>();
  const { from, to, employeeIds } = params;

  if (!from || !to || employeeIds.length === 0) return out;

  try {
    for (let i = 0; i < employeeIds.length; i += EMPLOYEE_BATCH) {
      const batch = employeeIds.slice(i, i + EMPLOYEE_BATCH);

      // Overlap test: the range starts on/before `to` AND (ends on/after `from`
      // OR is open-ended). `to_date.is.null` must be explicit — a plain
      // `.gte('to_date', from)` would silently drop every open-ended row.
      const { data, error } = await supabase
        .from('employee_vacations')
        .select('employee_id, from_date, to_date, note')
        .in('employee_id', batch)
        .lte('from_date', to)
        .or(`to_date.gte.${from},to_date.is.null`);

      if (error) {
        console.warn('[fetchEmployeeVacationsForReport] query failed (non-fatal):', error.message);
        return out;
      }

      for (const row of (data ?? []) as {
        employee_id?: string | null;
        from_date?: string | null;
        to_date?: string | null;
        note?: string | null;
      }[]) {
        const employeeId = String(row.employee_id ?? '');
        const rangeFrom = toDateOnly(row.from_date);
        if (!employeeId || !rangeFrom) continue;

        const list = out.get(employeeId) ?? [];
        list.push({
          from_date: rangeFrom,
          to_date: toDateOnly(row.to_date),
          note: row.note ?? null,
        });
        out.set(employeeId, list);
      }
    }

    // Stable order so synthesized rows are deterministic.
    for (const [employeeId, ranges] of Array.from(out.entries())) {
      out.set(
        employeeId,
        ranges.sort((a, b) => a.from_date.localeCompare(b.from_date))
      );
    }
  } catch (err) {
    console.warn('[fetchEmployeeVacationsForReport] unexpected error (non-fatal):', err);
  }

  return out;
}
