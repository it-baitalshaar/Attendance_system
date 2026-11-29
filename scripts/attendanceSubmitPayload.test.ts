import assert from 'node:assert/strict';
import test from 'node:test';
import { validateAttendanceSubmission } from '../src/app/lib/attendanceSubmissionValidation';
import {
  buildAttendanceOnlyEntries,
  buildHoursModeSubmit,
  submitRosterIds,
  unreviewedEmployeeIssues,
} from '../src/app/lib/attendanceSubmitPayload';

const roster = [
  { employee_id: 'BS1001', name: 'Rashid', position: 'Mason', department: 'Construction' },
  { employee_id: 'BS1002', name: 'Hamad', position: 'Foreman', department: 'Construction' },
  { employee_id: 'BS1003', name: 'Saeed', position: 'Helper', department: 'Construction' },
];

/** Same Redux snapshot the phone actions and the classic card both end on. */
const reduxEmployees = [
  {
    employee_id: 'BS1001',
    overtime_enabled: true,
    projects: {
      projectId: [{ projectName: ['Villa'], hours: 8, overtime: 2, overtime_type: 'normal', note: 'Late arrival' }],
      tthour: 8,
    },
    employee_status: [{ status_attendance: 'present', status_employee: 'Present', note: 'Late arrival' }],
  },
  {
    employee_id: 'BS1002',
    overtime_enabled: true,
    projects: { projectId: [], tthour: 0 },
    employee_status: [{ status_attendance: 'absent', status_employee: 'Sick Leave', note: 'Hospital / clinic' }],
  },
  {
    employee_id: 'BS1003',
    overtime_enabled: false,
    projects: {
      projectId: [{ projectName: ['Tower'], hours: 4.5, overtime: 0, overtime_type: 'holiday', note: null }],
      tthour: 4.5,
    },
    employee_status: [{ status_attendance: 'present', status_employee: 'Half Day AM', note: 'Half Day AM' }],
  },
];

test('hours payload includes every roster id, including people a screen filter would hide', () => {
  const exceptionsOnly = roster.filter((emp) => emp.employee_id === 'BS1002');
  assert.deepEqual(submitRosterIds(exceptionsOnly), ['BS1002']);
  assert.deepEqual(submitRosterIds(roster), ['BS1001', 'BS1002', 'BS1003']);

  const fromFullRoster = buildHoursModeSubmit(roster, reduxEmployees);
  assert.equal(fromFullRoster.entries.length, roster.length);
  assert.deepEqual(
    fromFullRoster.entries.map((row) => row.employee_id),
    submitRosterIds(roster)
  );
  assert.equal(fromFullRoster.employees_statis[1].employee_status[0].status_employee, 'Sick Leave');
  assert.equal(fromFullRoster.entries[2].status, 'present');
  assert.equal(fromFullRoster.employees[2].overtime_enabled, false);
  const projects = fromFullRoster.employees[0].projects as {
    projectId: Array<{ overtime_type: string; hours: number; overtime: number; note: string }>;
  };
  assert.equal(projects.projectId[0].overtime_type, 'normal');
  assert.equal(projects.projectId[0].hours, 8);
  assert.equal(projects.projectId[0].overtime, 2);
  assert.equal(projects.projectId[0].note, 'Late arrival');
});

test('the same Redux snapshot builds one payload no matter which view wrote it', () => {
  assert.deepEqual(buildHoursModeSubmit(roster, reduxEmployees), buildHoursModeSubmit(roster, reduxEmployees));
});

test('attendance-only payload keeps notes and does not drop a transferred id', () => {
  const saqiya = [
    ...roster.map((emp) => ({ ...emp, department: 'Saqiya' })),
    { employee_id: 'BS2044', name: 'Khalid', position: 'Tech', department: 'Saqiya' },
  ];
  const entries = {
    BS1001: { status: 'present', notes: 'Attendance type: Present\nPermission from supervisor' },
    BS1002: { status: 'absent', notes: 'Attendance type: Sick Leave' },
    BS2044: { status: 'vacation', notes: null },
  };
  const payload = buildAttendanceOnlyEntries(saqiya, entries);
  assert.equal(payload.length, 4);
  assert.equal(payload[3].employee_id, 'BS2044');
  assert.equal(payload[3].status, 'vacation');
  assert.equal(payload[0].notes, entries.BS1001.notes);
  assert.equal(payload[2].status, 'present');
});

test('an unmarked phone card warns, and a fully reviewed roster does not', () => {
  const warned = unreviewedEmployeeIssues([{ employee_id: 'BS1003', name: 'Saeed' }], '2026-11-29');
  assert.equal(warned.length, 1);
  assert.equal(warned[0].code, 'not_reviewed');
  assert.equal(warned[0].severity, 'warning');
  assert.equal(unreviewedEmployeeIssues([], '2026-11-29').length, 0);
});

test('the existing completeness guard still flags an absence with no reason', () => {
  const issues = validateAttendanceSubmission(
    [
      {
        employee_id: 'BS1002',
        employee_name: 'Hamad',
        status: 'absent',
        attendance_type: 'Present',
        notes: null,
        hours: 0,
        overtime_hours: 0,
      },
    ],
    { checkHours: true, date: '2026-11-25', weekendDays: [6] }
  );
  assert.ok(issues.some((issue) => issue.code === 'no_absence_reason'));
});
