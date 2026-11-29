import type { AppDispatch } from '@/redux/store';
import {
  Add_notes_to_cases_without_projects,
  addHours,
  addProjectToEmployee,
  add_notes,
  overtime_hours,
  setAttendanceEntry,
  setAttendanceNotes,
  setAttendanceStatus,
  setEmployeesStatus,
  setLeftHours,
  setRemainingHours,
  sum_hours,
} from '@/redux/slice';
import { formatNotes, parseNotes } from '@/app/lib/attendanceNotesFormat';
import { DEFAULT_OVERTIME_TYPE, type OvertimeType } from '@/app/constants/overtime';

/** Subtypes stored in `employee_status.status_employee` / the notes type line. */
export const ABSENCE_REASONS = [
  'Sick Leave',
  'Absence with excuse',
  'Absence without excuse',
] as const;

export type AbsenceReason = (typeof ABSENCE_REASONS)[number];

export type PresentSubtype = 'Present' | 'Weekend' | 'Holiday-Work' | 'Half Day AM' | 'Half Day PM';

const TYPE_MARKERS = new Set([
  'Present',
  'Weekend',
  'Holiday',
  'Holiday-Work',
  'Half Day AM',
  'Half Day PM',
]);

/** Free-text note, ignoring an attendance-type marker the classic card also writes into notes. */
export function userNoteFromHoursRecord(
  statusNote: string | null | undefined,
  projectNote: string | null | undefined
): string {
  const project = (projectNote ?? '').trim();
  const status = (statusNote ?? '').trim();
  const candidate = project || status;
  if (!candidate || TYPE_MARKERS.has(candidate)) return '';
  if (/^Attendance type:/i.test(candidate) && !candidate.includes('\n')) return '';
  return candidate;
}

/**
 * Same writes as tapping Present on `EmployeeCard` (`setAttendanceStatus` +
 * `setEmployeesStatus('Present')` + `setAttendanceEntry`). Project rows are left
 * in place so hours already entered are not wiped.
 */
export function markHoursEmployeePresent(dispatch: AppDispatch, employeeId: string) {
  dispatch(setAttendanceStatus({ status: 'present', employee_id: employeeId }));
  dispatch(setEmployeesStatus({ status: 'Present', employee_id: employeeId }));
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'present' }));
}

/** Same writes as the Present button on `AttendanceEmployeeCard` (keeps the free-text note). */
export function markAttendanceOnlyPresent(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null
) {
  const { projectsText, userNote } = parseNotes(notes);
  const next = formatNotes('Present', projectsText, userNote);
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'present', notes: next }));
}

/** `EmployeeCard.handleAbsentChange` — does not clear `status_employee` (the reason dropdown does). */
export function markHoursEmployeeAbsent(dispatch: AppDispatch, employeeId: string) {
  dispatch(setAttendanceStatus({ status: 'absent', employee_id: employeeId }));
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'absent' }));
}

/** `AttendanceEmployeeCard.handleStatusChange('absent')` — leaves the current notes lines. */
export function markAttendanceOnlyAbsent(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null
) {
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'absent', notes }));
}

/** `EmployeeCard.handleHoldChange`. */
export function markHoursEmployeeVacation(dispatch: AppDispatch, employeeId: string) {
  dispatch(setAttendanceStatus({ status: 'vacation', employee_id: employeeId }));
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'vacation' }));
}

/** `AttendanceEmployeeCard` vacation button clears the type line back to Present and keeps the note. */
export function markAttendanceOnlyVacation(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null
) {
  const { projectsText, userNote } = parseNotes(notes);
  const next = formatNotes('Present', projectsText, userNote);
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'vacation', notes: next }));
}

/** `EmployeeCard.handleAbsentReason` — stores the reason on `status_employee`. */
export function setHoursAbsenceReason(
  dispatch: AppDispatch,
  employeeId: string,
  reason: AbsenceReason
) {
  dispatch(setEmployeesStatus({ status: reason, employee_id: employeeId }));
}

/** `AttendanceEmployeeCard.handleAbsenceReasonChange`. */
export function setAttendanceOnlyAbsenceReason(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null,
  reason: AbsenceReason
) {
  const { projectsText, userNote } = parseNotes(notes);
  const next = formatNotes(reason, projectsText, userNote);
  dispatch(setAttendanceNotes({ employee_id: employeeId, notes: next }));
}

/**
 * `EmployeeCard.applyAttendanceTypeToRedux` plus keeping `status_attendance` at present.
 * Toggle the same subtype again and the caller passes `Present`.
 */
export function setHoursAttendanceType(
  dispatch: AppDispatch,
  employeeId: string,
  type: PresentSubtype
) {
  const marker = type === 'Present' ? null : type;
  dispatch(setAttendanceNotes({ employee_id: employeeId, notes: marker }));
  if (marker) {
    dispatch(Add_notes_to_cases_without_projects({ employee_id: employeeId, notes: marker }));
  }
  dispatch(setEmployeesStatus({ status: type, employee_id: employeeId }));
  dispatch(setAttendanceStatus({ status: 'present', employee_id: employeeId }));
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'present', notes: marker }));
}

/** `AttendanceEmployeeCard.handleStandardAttendanceType`. */
export function setAttendanceOnlyType(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null,
  type: 'Present' | 'Weekend' | 'Half Day AM' | 'Half Day PM'
) {
  const { projectsText, userNote } = parseNotes(notes);
  const next = formatNotes(type, projectsText, userNote);
  dispatch(setAttendanceEntry({ employee_id: employeeId, status: 'present', notes: next }));
}

export function setAttendanceOnlyProjectsText(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null,
  projectsText: string
) {
  const { attendanceType, userNote } = parseNotes(notes);
  const next = formatNotes(attendanceType, projectsText, userNote);
  dispatch(setAttendanceNotes({ employee_id: employeeId, notes: next }));
}

export function setAttendanceOnlyUserNote(
  dispatch: AppDispatch,
  employeeId: string,
  notes: string | null,
  userNote: string
) {
  const { attendanceType, projectsText } = parseNotes(notes);
  const next = formatNotes(attendanceType, projectsText, userNote);
  dispatch(setAttendanceNotes({ employee_id: employeeId, notes: next }));
}

/**
 * `EmployeeCard.handleNote` (without the 300ms debounce — callers debounce typed text).
 * When the day has no project row yet, the note is stored with
 * `Add_notes_to_cases_without_projects`, which is the action the classic card
 * already uses for notes that are not attached to a project. Submit reads that
 * field when there are no project rows.
 */
export function saveHoursUserNote(
  dispatch: AppDispatch,
  args: {
    employeeId: string;
    text: string;
    isVacation: boolean;
    absenceReason: string;
    hasProjectRow: boolean;
  }
) {
  const { employeeId, text, isVacation, absenceReason, hasProjectRow } = args;
  const noProjectCase =
    isVacation ||
    absenceReason === 'Absence with excuse' ||
    absenceReason === 'Absence without excuse' ||
    !hasProjectRow;
  if (noProjectCase) {
    dispatch(Add_notes_to_cases_without_projects({ employee_id: employeeId, notes: text }));
  } else {
    dispatch(add_notes({ employee_id: employeeId, project_index: 0, notes: text }));
  }
  dispatch(setAttendanceNotes({ employee_id: employeeId, notes: text || null }));
}

/** `CostrDropdown.handleProjectChange` — hours become the day's base hours, OT starts at 0. */
export function selectConstructionProject(
  dispatch: AppDispatch,
  args: {
    employeeId: string;
    projectIndex: number;
    projectName: string;
    baseHours: number;
    overtimeType: OvertimeType;
  }
) {
  dispatch(
    addProjectToEmployee({
      employee_id: args.employeeId,
      selected_project: args.projectName,
      project_index: args.projectIndex,
      overtime_type: args.overtimeType,
    })
  );
  dispatch(
    addHours({
      hours: args.baseHours,
      project_index: args.projectIndex,
      employee_id: args.employeeId,
    })
  );
  dispatch(
    overtime_hours({
      overtime_Hours: 0,
      employee_id: args.employeeId,
      project_index: args.projectIndex,
      overtime_type: args.overtimeType,
    })
  );
}

/**
 * `MaintenanceDropdown.handleProjectChange`.
 * Auto-fills 8h for Construction, sick leave, holiday, and weekend — same condition
 * as the classic dropdown. Other Maintenance days wait for an explicit hours tap.
 */
export function selectMaintenanceProject(
  dispatch: AppDispatch,
  args: {
    employeeId: string;
    projectIndex: number;
    projectName: string;
    department: string;
    statusEmployee: string;
    overtimeType: OvertimeType;
  }
) {
  dispatch(
    addProjectToEmployee({
      employee_id: args.employeeId,
      selected_project: args.projectName,
      project_index: args.projectIndex,
      overtime_type: args.overtimeType,
    })
  );
  const autoEight =
    args.department === 'Construction' ||
    args.statusEmployee === 'Sick Leave' ||
    args.statusEmployee === 'Holiday-Work' ||
    args.statusEmployee === 'Weekend';
  if (autoEight) {
    dispatch(
      addHours({
        hours: 8,
        project_index: args.projectIndex,
        employee_id: args.employeeId,
      })
    );
  }
  dispatch(
    overtime_hours({
      overtime_Hours: 0,
      employee_id: args.employeeId,
      project_index: args.projectIndex,
      overtime_type: args.overtimeType,
    })
  );
}

/** `OthersComponent.handleProjectChange` (hours are applied by the single-project effect). */
export function selectOtherProject(
  dispatch: AppDispatch,
  args: {
    employeeId: string;
    projectIndex: number;
    projectName: string;
    overtimeType: OvertimeType;
  }
) {
  dispatch(
    addProjectToEmployee({
      employee_id: args.employeeId,
      selected_project: args.projectName,
      project_index: args.projectIndex,
      overtime_type: args.overtimeType,
    })
  );
  dispatch(
    overtime_hours({
      overtime_Hours: 0,
      employee_id: args.employeeId,
      project_index: args.projectIndex,
      overtime_type: args.overtimeType,
    })
  );
}

/** `OthersComponent` single-project effect: store the base hours when they differ. */
export function applySingleProjectBaseHours(
  dispatch: AppDispatch,
  args: { employeeId: string; projectIndex: number; hours: number }
) {
  dispatch(
    addHours({
      hours: args.hours,
      project_index: args.projectIndex,
      employee_id: args.employeeId,
    })
  );
}

/**
 * `MaintenanceDropdown.handleHoursChange` / `OthersComponent.handleHoursChange`.
 * The number is already parsed (the classic `<select>` used parseInt / parseFloat).
 */
export function commitRegularHours(
  dispatch: AppDispatch,
  args: { employeeId: string; projectIndex: number; hours: number; leftHours: number }
) {
  dispatch(setRemainingHours(args.hours));
  if (args.leftHours > 8) dispatch(setLeftHours(0));
  else dispatch(setLeftHours(args.leftHours + args.hours));
  dispatch(
    addHours({
      hours: args.hours,
      project_index: args.projectIndex,
      employee_id: args.employeeId,
    })
  );
  dispatch(sum_hours({ employee_id: args.employeeId, project_index: args.projectIndex }));
}

export function defaultOvertimeType(
  resolved: OvertimeType | null | undefined
): OvertimeType {
  return resolved ?? DEFAULT_OVERTIME_TYPE;
}
