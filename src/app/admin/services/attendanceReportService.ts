/**
 * Attendance Report — read-only aggregation from existing tables.
 * No DB schema changes. Uses: Attendance, Attendance_projects, projects, Employee.
 */

import type {
  AttendanceReportEmployeeReport,
  AttendanceReportDay,
} from '../types/attendanceReport';
import { dateOnly, isLeaveStatusCode, statusToCode } from '../types/attendanceReport';
import { resolveProjectDisplayName } from '@/lib/projectDisplayName';
import { bucketOvertimeHours } from './payrollCalculation';
import { maxRegularHoursForStatus } from '@/app/lib/employeeRegularHours';
import { clampVacationRange } from '@/app/lib/attendanceReportVacation';
import { isWeekendForDepartment, resolveWeekendDaysForDepartment } from '@/app/lib/overtimeCalendar';
import { stripWeekendMarker } from '@/app/lib/attendanceSubmissionValidation';
import {
  assignSickLeaveTiers,
  summarizeEmployeeSickLeave,
} from './sickLeaveLaw';
import type { LookbackWorkDay } from './inheritSickLeaveProjects';
import {
  allocateSickLeaveHours,
  formatSickLeaveProjectsText,
  hasLoggedProjects,
  latestLookbackProjects,
  mergeProjectParts,
} from './inheritSickLeaveProjects';

export interface RawAttendanceRow {
  id: string;
  employee_id: string;
  date: string;
  status: string | null;
  status_attendance: string | null;
  notes: string | null;
  /** Department at submission time; used for historical report filtering. */
  department?: string | null;
}

export interface RawAttendanceProjectRow {
  attendance_id: string;
  project_id: string;
  working_hours: number;
  overtime_hours: number;
  /** When set, drives payroll OT columns (normal / holiday / public_holiday). */
  overtime_type?: string | null;
}

/** Approved vacation period (`employee_vacations`), dates inclusive. */
export interface VacationRangeInput {
  from_date: string;
  /** NULL = open-ended (return date unknown) — auto-closed before the next real attendance. */
  to_date: string | null;
  note?: string | null;
}

/** YYYY-MM-DD for every calendar day in [from, to]. Empty when a date is invalid. */
function eachIsoDayInclusive(from: string, to: string): string[] {
  const out: string[] = [];
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return out;

  const cur = new Date(Date.UTC(fy, fm - 1, fd));
  const end = new Date(Date.UTC(ty, tm - 1, td));
  while (cur.getTime() <= end.getTime()) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export interface RawEmployeeRow {
  employee_id: string;
  name: string;
  department?: string | null;
  salary?: number | null;
  /** When false, regular hours capped at 8 (or half-day) and OT excluded from report. */
  overtime_enabled?: boolean | null;
  /** YYYY-MM-DD; days before this date are not expected attendance. */
  joining_date?: string | null;
  /** `active` / `inactive`. Inactive employees are not expected after their last recorded day. */
  status?: string | null;
}

export interface BuildReportInput {
  attRows: RawAttendanceRow[];
  attProjRows: RawAttendanceProjectRow[];
  projectNameById: Map<string, string>;
  employees: RawEmployeeRow[];
  /**
   * Approved vacation periods per employee (`employee_vacations`). Any day inside
   * a period with no Attendance row is added as a V (Vacation) day, so it is
   * counted as vacation instead of being reported as "no attendance record".
   * Requires `periodFrom` / `periodTo` to know the report bounds.
   */
  vacationsByEmployee?: Map<string, VacationRangeInput[]>;
  /** Report period start (YYYY-MM-DD) — bounds vacation day synthesis. */
  periodFrom?: string;
  /** Report period end (YYYY-MM-DD), inclusive. */
  periodTo?: string;
  /**
   * Sick leave dates before the report `from` date (same calendar year),
   * keyed by employee_id. Used so SL law ordinals continue across periods.
   * Optional — defaults to empty (treats period SL days as starting at ordinal 1).
   */
  priorSickLeaveDaysByEmployee?: Map<string, string[]>;
  /**
   * Work days with projects before the report `from` date, keyed by employee_id.
   * Used so an SL day at the start of the period can inherit the previous project's name.
   */
  lookbackWorkDaysByEmployee?: Map<string, LookbackWorkDay[]>;
  /**
   * Department weekend config (`departments.name` + `weekend_days`). Used so a
   * "Weekend" marker is only honored on a day that is actually a weekend for the
   * record's department; on a working day the marker is stripped instead of being
   * printed in NOTES next to a `P` status. Optional — omitting it keeps the legacy
   * behaviour (marker always trusted).
   */
  departments?: { name: string; weekend_days?: number[] | null }[];
}

/**
 * Builds the attendance report per spec:
 * - One row per employee per calendar day
 * - Sum hours and overtime per day
 * - Sick Leave: calendar-year law (1–15 → 8h, 16–45 → 4h, 46+ → 0h); see sickLeaveLaw.ts
 * - Overtime by payroll type from each project row (overtime_type), with legacy fallback from day status when type is missing
 * - Project text: "Name Xhrs + Name Yhrs", NULL → "Unknown"
 * - Sick Leave with no logged projects inherits the previous working day's project
 *   (charged to that project on salary/project reports)
 * - Sort by employee_id, date asc
 */
export function buildAttendanceReport(
  input: BuildReportInput
): AttendanceReportEmployeeReport[] {
  const {
    attRows,
    attProjRows,
    projectNameById,
    employees,
    priorSickLeaveDaysByEmployee = new Map(),
    lookbackWorkDaysByEmployee = new Map(),
    vacationsByEmployee = new Map(),
    departments = [],
    periodFrom,
    periodTo,
  } = input;

  const attendanceById = new Map<string, RawAttendanceRow>();
  attRows.forEach((r) => attendanceById.set(r.id, r));

  const projectsByAttendanceId = new Map<string, RawAttendanceProjectRow[]>();
  attProjRows.forEach((r) => {
    const attId = String(r.attendance_id ?? '');
    const list = projectsByAttendanceId.get(attId) ?? [];
    list.push(r);
    projectsByAttendanceId.set(attId, list);
  });

  const employeeMap = new Map<string, RawEmployeeRow>();
  employees.forEach((e) => employeeMap.set(e.employee_id, e));

  /** Weekend DOWs for a department, falling back to the built-in defaults. */
  const weekendDaysFor = (departmentName: string | null | undefined): number[] => {
    const key = (departmentName ?? '').trim();
    if (!key) return [];
    const row = departments.find((d) => (d.name ?? '').trim().toLowerCase() === key.toLowerCase());
    return resolveWeekendDaysForDepartment(key, row?.weekend_days);
  };
  const weekendCache = new Map<string, number[]>();
  const getWeekendDays = (departmentName: string | null | undefined): number[] => {
    const cacheKey = (departmentName ?? '').trim().toLowerCase();
    const cached = weekendCache.get(cacheKey);
    if (cached) return cached;
    const days = weekendDaysFor(departmentName);
    weekendCache.set(cacheKey, days);
    return days;
  };

  // Group by employee_id + date (one day record per key)
  type Key = string;
  const key = (empId: string, d: string) => `${empId}|${dateOnly(d)}`;
  const dayDataByKey = new Map<
    Key,
    {
      status: string | null;
      status_attendance: string | null;
      notes: string | null;
      working_hours: number;
      overtime_normal: number;
      overtime_holiday: number;
      overtime_public_holiday: number;
      /** Raw OT rows (incl. leave days, where it is not paid). */
      raw_overtime: number;
      projectParts: { name: string; hours: number }[];
    }
  >();

  const addOvertimeToBuckets = (
    projRows: RawAttendanceProjectRow[],
    sa: string
  ) => {
    const b = bucketOvertimeHours(projRows, sa);
    return {
      overtime_normal: b.normal,
      overtime_holiday: b.holiday,
      overtime_public_holiday: b.public_holiday,
    };
  };

  for (const att of attRows) {
    const k = key(att.employee_id, att.date);
    const projRows = projectsByAttendanceId.get(String(att.id ?? '')) ?? [];
    let working_hours = 0;
    let raw_overtime = 0;
    const projectParts: { name: string; hours: number }[] = [];

    for (const p of projRows) {
      const hrs = Number(p.working_hours ?? 0);
      working_hours += hrs;
      raw_overtime += Number(p.overtime_hours ?? 0);
      const name = resolveProjectDisplayName(p.project_id, projectNameById);
      projectParts.push({ name, hours: hrs });
    }

    // Notes "Attendance type: Weekend/Holiday-Work" override status_attendance.
    // Some records have status_attendance='Present' but the real type is in notes.
    // A Weekend marker is only trusted on a day that is a weekend for the record's
    // department; on a working day it is a stale marker and is dropped so it can
    // never print "Weekend" beside a `P`.
    const dayDate = dateOnly(att.date);
    const recordDept =
      (att.department ?? '').trim() || (employeeMap.get(att.employee_id)?.department ?? '').trim();
    const recurringWeekendDays = getWeekendDays(recordDept);
    const isWeekendDay =
      recurringWeekendDays.length > 0 && isWeekendForDepartment(dayDate, recurringWeekendDays);

    const saRaw = att.status_attendance?.trim() ?? '';
    const notesTypeRaw =
      (att.notes ?? '').match(/Attendance\s+type:\s*(.+?)(?:\n|$)/i)?.[1]?.trim() ?? '';
    const notesType =
      notesTypeRaw &&
      !(notesTypeRaw.toLowerCase() === 'weekend' && recurringWeekendDays.length > 0 && !isWeekendDay)
        ? notesTypeRaw
        : '';
    const sa = notesType || saRaw;

    // Stale Weekend marker on a working day: keep the rest of the note, drop the marker.
    const dayNotes =
      recurringWeekendDays.length > 0 && !isWeekendDay
        ? stripWeekendMarker(att.notes)
        : (att.notes ?? null);

    const { overtime_normal, overtime_holiday, overtime_public_holiday } = addOvertimeToBuckets(
      projRows,
      sa
    );

    const existing = dayDataByKey.get(k);
    if (existing) {
      existing.working_hours += working_hours;
      existing.raw_overtime += raw_overtime;
      existing.overtime_normal += overtime_normal;
      existing.overtime_holiday += overtime_holiday;
      existing.overtime_public_holiday += overtime_public_holiday;
      existing.projectParts.push(...projectParts);
      if (!existing.notes && dayNotes) existing.notes = dayNotes;
    } else {
      dayDataByKey.set(k, {
        status: att.status,
        status_attendance: sa || att.status_attendance,
        notes: dayNotes,
        working_hours,
        raw_overtime,
        overtime_normal,
        overtime_holiday,
        overtime_public_holiday,
        projectParts,
      });
    }
  }

  // Apply hour defaults:
  // - Weekend/Holiday-Work: 8hr default only when project rows exist (Construction/Maintenance track per-project).
  // - Sick Leave: temporary 8hr default; overwritten by SL law tiers below.
  // - Half Day AM: 4.5hr for all employees (7:30–12:00), regardless of project rows.
  // - Half Day PM: 3.5hr for all employees (13:00–16:30), regardless of project rows.
  dayDataByKey.forEach((v) => {
    if (v.working_hours === 0) {
      if (
        v.projectParts.length > 0 &&
        (v.status_attendance === 'Weekend' || v.status_attendance === 'Holiday-Work')
      ) {
        v.working_hours = 8;
      } else if (v.status_attendance === 'Sick Leave') {
        v.working_hours = 8;
      } else if (v.status_attendance === 'Half Day AM') {
        v.working_hours = 4.5;
      } else if (v.status_attendance === 'Half Day PM') {
        v.working_hours = 3.5;
      }
    }
  });

  // Calendar-year SL law: force payable hours by ordinal (1–15 → 8h, 16–45 → 4h, 46+ → 0h).
  // Applies even when the SL day has project rows — the law fixes payable hours.
  const periodSickLeaveDays: { employee_id: string; date: string }[] = [];
  dayDataByKey.forEach((v, k) => {
    const code = statusToCode(v.status, v.status_attendance);
    if (code !== 'SL') return;
    const [empId, date] = k.split('|');
    periodSickLeaveDays.push({ employee_id: empId, date });
  });
  const slAssignments = assignSickLeaveTiers({
    periodSickLeaveDays,
    priorSickLeaveDaysByEmployee,
  });
  for (const [key, assignment] of Array.from(slAssignments.entries())) {
    const v = dayDataByKey.get(key);
    if (v) v.working_hours = assignment.paid_hours;
  }

  // Employees with overtime disabled: cap regular hours, exclude OT from payroll report.
  dayDataByKey.forEach((v, k) => {
    const empId = k.split('|')[0];
    const emp = employeeMap.get(empId);
    if (emp?.overtime_enabled === false) {
      const max = maxRegularHoursForStatus(v.status_attendance);
      if (v.working_hours > max) v.working_hours = max;
      v.overtime_normal = 0;
      v.overtime_holiday = 0;
      v.overtime_public_holiday = 0;
    }
  });

  // Build report per employee
  const employeeIds = Array.from(
    new Set(attRows.map((r) => r.employee_id))
  ).sort();
  const result: AttendanceReportEmployeeReport[] = [];

  for (const empId of employeeIds) {
    const emp = employeeMap.get(empId);
    const days: AttendanceReportDay[] = [];
    const dates = Array.from(
      new Set(attRows.filter((r) => r.employee_id === empId).map((r) => dateOnly(r.date)))
    ).sort();
    const periodSlDates: string[] = [];
    let lastWorkProjects = latestLookbackProjects(
      lookbackWorkDaysByEmployee.get(empId),
      dates[0] ?? '9999-99-99'
    );

    for (const date of dates) {
      const k = key(empId, date);
      const d = dayDataByKey.get(k);
      if (!d) continue;

      const statusCode = statusToCode(d.status, d.status_attendance);
      const loggedParts = mergeProjectParts(d.projectParts);
      const hoursByProjectName = new Map<string, number>();
      loggedParts.forEach((p) => {
        hoursByProjectName.set(p.name, p.hours);
      });
      const loggedProjectsText =
        hoursByProjectName.size === 0
          ? ''
          : Array.from(hoursByProjectName.entries())
              .map(([name, hrs]) => `${name} ${hrs}hrs`)
              .join(' + ');

      const slAssignment =
        statusCode === 'SL' ? slAssignments.get(k) ?? null : null;
      if (statusCode === 'SL') periodSlDates.push(date);

      let inheritedParts: { name: string; hours: number }[] | null = null;
      let projectsText = loggedProjectsText;

      if (statusCode === 'SL' && hasLoggedProjects(loggedParts)) {
        projectsText = formatSickLeaveProjectsText(loggedParts);
      } else if (statusCode === 'SL' && lastWorkProjects.length > 0) {
        const paidHours = d.working_hours ?? 0;
        inheritedParts =
          paidHours > 0
            ? allocateSickLeaveHours(paidHours, lastWorkProjects)
            : lastWorkProjects.map((p) => ({ name: p.name, hours: 0 }));
        const displayParts =
          paidHours > 0 ? inheritedParts : lastWorkProjects.map((p) => ({ name: p.name, hours: 0 }));
        projectsText = formatSickLeaveProjectsText(displayParts);
        if (paidHours <= 0) inheritedParts = null;
      }

      if (statusCode !== 'SL' && hasLoggedProjects(loggedParts)) {
        lastWorkProjects = loggedParts;
      }

      days.push({
        date,
        status_code: statusCode,
        working_hours: d.working_hours,
        overtime: {
          normal: d.overtime_normal,
          holiday: d.overtime_holiday,
          public_holiday: d.overtime_public_holiday,
        },
        projects:
          statusCode === 'SL'
            ? projectsText || '—'
            : loggedProjectsText || '—',
        notes: d.notes,
        sick_leave: slAssignment
          ? {
              ordinal: slAssignment.ordinal,
              year: slAssignment.year,
              tier: slAssignment.tier,
              paid_hours: slAssignment.paid_hours,
            }
          : null,
        sick_leave_projects:
          statusCode === 'SL' && inheritedParts && inheritedParts.length > 0
            ? inheritedParts
            : null,
        // OT is not paid on leave days (bucketOvertimeHours zeros it) but the raw
        // value is kept so the report can flag the bad row.
        ignored_overtime:
          isLeaveStatusCode(statusCode) && d.raw_overtime > 0
            ? d.raw_overtime
            : undefined,
      });
    }

    // Approved vacation periods: a day inside a period with no Attendance row is
    // still a vacation day, not a gap. Added as a V day so it counts in VACATION
    // and is never listed as "no attendance record".
    // Open-ended ranges (to_date null) auto-close the day before the next real
    // attendance, so a returned employee is not on vacation forever.
    const vacationRanges = vacationsByEmployee.get(empId) ?? [];
    if (vacationRanges.length > 0 && periodFrom && periodTo) {
      const recordedDates = new Set(days.map((d) => d.date));
      for (const range of vacationRanges) {
        const clamped = clampVacationRange({
          fromDate: range.from_date,
          toDate: range.to_date,
          periodFrom,
          periodTo,
          recordedDays: days,
        });
        if (!clamped) continue;

        for (const date of eachIsoDayInclusive(clamped.start, clamped.end)) {
          if (recordedDates.has(date)) continue;
          recordedDates.add(date);
          const rangeNote = (range.note ?? '').trim();
          days.push({
            date,
            status_code: 'V',
            working_hours: 0,
            overtime: { normal: 0, holiday: 0, public_holiday: 0 },
            projects: '—',
            notes: rangeNote ? `Vacation: ${rangeNote}` : null,
            sick_leave: null,
            sick_leave_projects: null,
          });
        }
      }
      days.sort((a, b) => a.date.localeCompare(b.date));
    }

    const sickLeave = summarizeEmployeeSickLeave({
      employeeId: empId,
      periodSickLeaveDates: periodSlDates,
      priorSickLeaveDates: priorSickLeaveDaysByEmployee.get(empId) ?? [],
      assignments: slAssignments,
    });

    result.push({
      employee: {
        id: empId,
        name: emp?.name ?? 'Unknown',
        department: emp?.department ?? '—',
        salary: emp?.salary ?? null,
        joining_date: emp?.joining_date ?? null,
        status: emp?.status ?? null,
      },
      days,
      sickLeave:
        sickLeave.ytd.length > 0 || sickLeave.periodDays > 0
          ? sickLeave
          : null,
    });
  }

  // Sort by department first, then by employee name, then id — easier to find issues
  result.sort((a, b) => {
    const deptA = (a.employee.department ?? '').toLowerCase();
    const deptB = (b.employee.department ?? '').toLowerCase();
    if (deptA !== deptB) return deptA.localeCompare(deptB);
    const nameA = (a.employee.name ?? '').toLowerCase();
    const nameB = (b.employee.name ?? '').toLowerCase();
    if (nameA !== nameB) return nameA.localeCompare(nameB);
    return (a.employee.id ?? '').localeCompare(b.employee.id ?? '');
  });

  return result;
}
