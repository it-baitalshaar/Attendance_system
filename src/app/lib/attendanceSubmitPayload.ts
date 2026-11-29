import type { AttendanceStatus } from '@/redux/slice';
import type { AttendanceValidationIssue } from '@/app/lib/attendanceSubmissionValidation';

/** Fields both the classic grid and the phone cards submit for one person. */
export interface SubmitRosterEmployee {
  employee_id: string;
  name: string;
  position?: string;
  department?: string;
}

export interface HoursModeSubmitBody {
  employees: Array<{
    employee_id: string;
    name: string;
    position?: string;
    department?: string;
    overtime_enabled: boolean;
    projects: { projectId: unknown[]; tthour: number } | { projectId?: unknown[]; tthour?: number };
  }>;
  employees_statis: Array<{
    employee_id: string;
    employee_status: Array<{
      status_attendance?: string | null;
      status_employee?: string | null;
      note?: string | null;
    }>;
  }>;
  entries: Array<{ employee_id: string; status: AttendanceStatus; notes: string | null }>;
}

/**
 * Construction / Maintenance body. Same mapping `useHomeSubmit` posts to
 * `/api/submitAttendance`. One row per roster id — a screen filter must not
 * be passed in here.
 */
export function buildHoursModeSubmit(
  employeeList: SubmitRosterEmployee[],
  reduxEmployees: Array<{
    employee_id?: string | null;
    overtime_enabled?: boolean | null;
    projects?: { projectId?: unknown[]; tthour?: number };
    employee_status?: Array<{
      status_attendance?: string | null;
      status_employee?: string | null;
      note?: string | null;
    }>;
  }>
): HoursModeSubmitBody {
  const employees = employeeList.map((e) => {
    const reduxEmp = reduxEmployees.find((r) => r.employee_id === e.employee_id);
    return {
      employee_id: e.employee_id,
      name: e.name,
      position: e.position,
      department: e.department,
      overtime_enabled: reduxEmp?.overtime_enabled !== false,
      projects: reduxEmp?.projects ?? { projectId: [], tthour: 0 },
    };
  });
  const employees_statis = employeeList.map((e) => {
    const reduxEmp = reduxEmployees.find((r) => r.employee_id === e.employee_id);
    return {
      employee_id: e.employee_id,
      employee_status: reduxEmp?.employee_status ?? [
        { status_attendance: null, status_employee: null, note: null },
      ],
    };
  });
  const entries = employeeList.map((e) => {
    const reduxEmp = reduxEmployees.find((r) => r.employee_id === e.employee_id);
    const status = (reduxEmp?.employee_status?.[0]?.status_attendance ?? 'present') as AttendanceStatus;
    const notes = reduxEmp?.employee_status?.[0]?.note ?? null;
    return { employee_id: e.employee_id, status, notes };
  });
  return { employees, employees_statis, entries };
}

/** Al Saqiya (and any non-hours department). Notes stay on the attendance entry. */
export function buildAttendanceOnlyEntries(
  employeeList: SubmitRosterEmployee[],
  attendanceEntries: Record<string, { status?: string; notes?: string | null }>
): Array<{ employee_id: string; status: AttendanceStatus; notes: string | null }> {
  return employeeList.map((e) => ({
    employee_id: e.employee_id,
    status: (attendanceEntries[e.employee_id]?.status ?? 'present') as AttendanceStatus,
    notes: attendanceEntries[e.employee_id]?.notes ?? null,
  }));
}

/** Ids that will be submitted. Search, swipe position, and "exceptions only" do not change this. */
export function submitRosterIds(employeeList: Array<{ employee_id: string }>): string[] {
  return employeeList.map((e) => e.employee_id);
}

/**
 * Phone layouts track who the supervisor actually tapped. Anyone left out is
 * warned with the same issues dialog as the hours guard. Classic has no
 * review set, so pass an empty list and this returns nothing.
 * Not a payroll rule — the API does not re-check it.
 */
export function unreviewedEmployeeIssues(
  unreviewed: Array<{ employee_id: string; name: string }>,
  date: string,
  message = 'Not marked yet. Submit would keep their current status (Present, if you have not changed them).'
): AttendanceValidationIssue[] {
  return unreviewed.map((emp) => ({
    employee_id: emp.employee_id,
    employee_name: emp.name,
    code: 'not_reviewed',
    severity: 'warning' as const,
    message,
    date,
    hours: 0,
    overtime_hours: 0,
  }));
}
