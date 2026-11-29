/**
 * Notes layout written by the supervisor home cards and stored on `Attendance.notes`.
 *
 * Simplified departments (Al Saqiya) keep three optional lines:
 *   Attendance type: <status subtype or absence reason>
 *   Projects: <free text>
 *   <supervisor note>
 *
 * `Present` omits the attendance-type line, matching `AttendanceEmployeeCard`.
 */

const ATTENDANCE_TYPE_PREFIX = 'Attendance type: ';
const PROJECTS_PREFIX = 'Projects: ';

export function parseNotes(notes: string | null): {
  attendanceType: string;
  projectsText: string;
  userNote: string;
} {
  if (!notes || !notes.trim()) {
    return { attendanceType: 'Present', projectsText: '', userNote: '' };
  }
  const lines = notes.split('\n').map((l) => l.trim());
  let attendanceType = 'Present';
  let projectsText = '';
  let userNoteStart = 0;

  if (lines[0]?.startsWith(ATTENDANCE_TYPE_PREFIX)) {
    attendanceType = lines[0].slice(ATTENDANCE_TYPE_PREFIX.length).trim() || 'Present';
    userNoteStart = 1;
  }
  if (lines[userNoteStart]?.startsWith(PROJECTS_PREFIX)) {
    projectsText = lines[userNoteStart].slice(PROJECTS_PREFIX.length).trim();
    userNoteStart += 1;
  }
  const userNote = lines.slice(userNoteStart).join('\n').trim();
  return { attendanceType, projectsText, userNote };
}

export function formatNotes(
  attendanceType: string,
  projectsText: string,
  userNote: string
): string | null {
  const parts: string[] = [];
  if (attendanceType && attendanceType !== 'Present') parts.push(ATTENDANCE_TYPE_PREFIX + attendanceType);
  if (projectsText) parts.push(PROJECTS_PREFIX + projectsText);
  if (userNote) parts.push(userNote);
  return parts.length ? parts.join('\n') : null;
}
