// // // /app/api/submitAttendance/route.ts

// import { NextResponse } from 'next/server';
// import { createSupabaseServerComponentClient } from '@/lib/supabaseAppRouterClient';
// import { RootState } from '@/redux/store';
// import { useSelector } from 'react-redux';
// import { overtime_hours } from '@/redux/slice';
// import { Cinzel } from 'next/font/google';
// import { deprecate } from 'util';


// async function trackAttendance(attendance_id: string, department: string)
// {
//   const supabase = createSupabaseServerComponentClient();

//   const { data: userData, error: userError } = await supabase.auth.getUser()
//   if (attendance_id)
//   {
//     console.log("this is from the function and the email ", userData.user?.email)
//     let { data: attendance, error: attendanceError } = await supabase
//     .from('Track_Attendance')
//     .insert([
//       {
//         id: attendance_id,
//         email: userData.user?.email,
//         department: department,
//         date: new Date(),
//       },
//     ]) 

//     if (attendanceError)
//       console.log("this is the error ", attendanceError)  
//     // console.log("from the function ", attendance)
//   }
// }

// interface AttendanceProject {
//     attendance_id: string;
//     project_id: string;
//     working_hours: number;
//     overtime_hours: number;
//     overtime_rate: number;
// }
  

// export async function POST(request: Request) {

//   const { employees,  employees_statis, department} = await request.json(); // Get the employees data from the request body
//   // console.log("this is the employee statis FROM SUMBIT ", employees_statis)
//   console.log("thisn is thdepartment ", department)
//   try {
//     const supabase = createSupabaseServerComponentClient();

//     let attendance_id: string | null;

//     let tracker_attend: number | null = null;
    
//     let skippedEmployees: string[] = [];
//     let submittedEmployees: string[] = [];

//     console.log("this is length ", employees.length)
//     console.log("this is the ", employees[1].projects)
//     if (employees)
//     {
//       for (let i = 0; i < employees.length; i++) {
//          console.log("here position", i);
//         console.log("this is the employee ID", employees[i].employee_id);
        
//         // Check if projects exist for this employee
//         console.log("this is the status ", employees_statis[i].employee_status[0].status_attendance, " adnn ", employees[i].projects)
//         if (employees_statis[i].employee_status[0].status_attendance === 'present' || 
//             employees_statis[i].employee_status[0].status_employee === 'Sick Leave'
//         )
//         {
//           // Check if employee already has attendance for today
//           const today = new Date().toISOString().split('T')[0];
//           const { data: existingAttendance, error: checkError } = await supabase
//             .from('Attendance')
//             .select('id')
//             .eq('employee_id', employees[i].employee_id)
//             .eq('date', today)
//             .single();

//           if (existingAttendance) {
//             console.log(`Employee ${employees[i].employee_id} already has attendance for today`);
//             skippedEmployees.push(employees[i].employee_id);
//             continue; // Skip this employee and continue with the next one
//           }

//           submittedEmployees.push(employees[i].employee_id);
//           console.log("this is first print otu ", employees[i].projects.projectId)
//           if (employees[i].projects && employees[i].projects.projectId) {
//             // Loop over each project the employee has
//             console.log("inside the if")
//             let { data: attendance, error: attendanceError } = await supabase
//             .from('Attendance')
//             .insert([
//               {
//                 employee_id: employees[i].employee_id,
//                 date: new Date(),
//                 status: employees_statis[i].employee_status[0].status_attendance,
//                 status_attendance:employees_statis[i].employee_status[0].status_employee,
//                 notes: employees[i].projects.projectId[0].note
//               },
//             ])
//             .select();

//             console.log("this is my employee ", employees[i].projects.projectId[0].note)
//             for (let projectIdx = 0; projectIdx < employees[i].projects.projectId.length; projectIdx++) {
//               console.log("this is project", employees[i].projects.projectId[projectIdx]);
        
//                   console.log("this is the type of the attendance ", typeof attendance)
//                   if (attendance && tracker_attend === null)
//                   {
//                     await trackAttendance(attendance[0].id, department)
//                     tracker_attend = 1
//                     attendance_id = attendance[0].id
//                   }
//                 if (attendance && employees[i].projects.projectId[projectIdx]) {
//                   console.log("Attendance inserted:", attendance[0]);
        
//                   const { data, error } = await supabase
//                     .from('projects')
//                     .select('project_id')
//                     .eq('project_name', employees[i].projects.projectId[projectIdx].projectName[projectIdx]);
                  
//                   console.log("this is the data ", data)
//                   if (data) {
//                     let { data: attendance_projects, error: attendanceError } = await supabase
//                       .from('Attendance_projects')
//                       .insert([
//                         {
//                           attendance_id: attendance[0].id,
//                           project_id: data[0].project_id,
//                           working_hours: employees[i].projects.projectId[projectIdx].hours,
//                           overtime_hours: employees[i].projects.projectId[projectIdx].overtime,
//                         },
//                       ]);
        
//                     if (attendance_projects) {
//                       console.log("Attendance project inserted:", attendance_projects);
//                     }
//                   }
//                 }
        
//                 if (attendanceError) {
//                   console.error("this is the attend error", attendanceError);
//                   throw attendanceError;
//                 }
//               // } else {
//               //   console.log("Error: attendance status is undefined");
//               // }
//             }
//           } else {
//             console.log("No projects found for employee", employees[i].employee_id);
//           }
//         }
//         else {
//           // Check if employee already has attendance for today
//           const today = new Date().toISOString().split('T')[0];
//           const { data: existingAttendance, error: checkError } = await supabase
//             .from('Attendance')
//             .select('id')
//             .eq('employee_id', employees[i].employee_id)
//             .eq('date', today)
//             .single();

//           if (existingAttendance) {
//             console.log(`Employee ${employees[i].employee_id} already has attendance for today`);
//             skippedEmployees.push(employees[i].employee_id);
//             continue; // Skip this employee and continue with the next one
//           }

//           submittedEmployees.push(employees[i].employee_id);
//           // console.log("this is ther noooo0te : ", employees[i])
//           console.log("this is from the second conditions ") 
//           let { data: attendance, error: attendanceError } = await supabase
//           .from('Attendance')
//           .insert([
//             {
//               employee_id: employees[i].employee_id,
//               date: new Date(),
//               status: employees_statis[i].employee_status[0].status_attendance,
//               status_attendance:employees_statis[i].employee_status[0].status_employee,
//               notes:employees_statis[i].employee_status[0].note
//             },
//           ])
//           .select(); 

//           if (attendanceError)
//             console.log("this is from the attwdn vacation ", attendanceError)
//           if (attendance && tracker_attend === null)
//           {
//             await trackAttendance(attendance[0].id, department)
//             tracker_attend = 1
//           }
//         }

//       }
      
//     }
//     else {
//       console.log("error")
//     }

//     return NextResponse.json({ 
//       message: 'Attendance submitted successfully',
//       submitted: submittedEmployees,
//       skipped: skippedEmployees,
//       summary: {
//         total: employees.length,
//         submitted: submittedEmployees.length,
//         skipped: skippedEmployees.length
//       }
//     });
//   } catch (error) {
//     return NextResponse.json({ error: 'Error submitting attendance', details: error }, { status: 500 });
//   }
// }


// /app/api/submitAttendance/route.ts

import { NextResponse } from 'next/server';
import { createSupabaseServerComponentClient } from '@/lib/supabaseAppRouterClient';
import { getOvertimeRate, normalizeOvertimeType, type OvertimeType } from '@/app/constants/overtime';
import {
  resolveDefaultOvertimeType,
  isPublicHolidayDate,
  isWeekendForDepartment,
  resolveWeekendDaysForDepartment,
  type OvertimeCalendarConfig,
} from '@/app/lib/overtimeCalendar';
import {
  capRegularHoursAcrossProjects,
  maxRegularHoursForStatus,
  sumPositiveHours,
} from '@/app/lib/employeeRegularHours';
import {
  isLeaveAttendanceType,
  keepsProjectHours,
  validateAttendanceSubmission,
  type AttendanceSubmissionRow,
  type AttendanceValidationIssue,
} from '@/app/lib/attendanceSubmissionValidation';

type SimpleStatus = 'present' | 'absent' | 'vacation';

interface SimpleEntry {
  employee_id: string;
  status: SimpleStatus;
  notes: string | null;
}

interface AttendancePayload {
  date: string;
  department: string;
  submitted_by: string;
  entries: SimpleEntry[];
}

class FutureAttendanceError extends Error {}

function getTodayIsoDate(): string {
  return new Date().toISOString().split('T')[0];
}

function getDaysFromToday(targetDate: string): number {
  const today = getTodayIsoDate();
  const baseMs = new Date(`${today}T00:00:00Z`).getTime();
  const targetMs = new Date(`${targetDate}T00:00:00Z`).getTime();
  const diffDays = Math.round((targetMs - baseMs) / (1000 * 60 * 60 * 24));
  return diffDays;
}

async function ensureFutureAttendanceAllowed(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  department: string,
  targetDate: string,
  maxFutureDays: number
): Promise<void> {
  const today = getTodayIsoDate();
  if (targetDate <= today) return;

  const diffDays = getDaysFromToday(targetDate);
  if (diffDays > maxFutureDays) {
    throw new FutureAttendanceError(
      `Attendance can only be submitted up to ${maxFutureDays} days in advance.`
    );
  }

  const { data, error } = await supabase
    .from('departments')
    .select('allow_future_attendance')
    .ilike('name', department.trim())
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) {
    const msg = error.message || '';
    if (msg.includes('allow_future_attendance') || (error as any).code === '42703') {
      // Column missing – default to not allowing future attendance
      throw new FutureAttendanceError('Future attendance is not enabled for this department.');
    }
    console.error('Error checking future attendance setting', error);
    throw new FutureAttendanceError('Future attendance is not enabled for this department.');
  }

  const rowArray = (data as { allow_future_attendance?: boolean }[] | null) ?? [];
  const row = rowArray[0] as { allow_future_attendance?: boolean } | undefined;
  const allowed = row?.allow_future_attendance === true;
  if (!allowed) {
    throw new FutureAttendanceError('Future attendance is not enabled for this department.');
  }
}

async function trackAttendance(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  attendance_id: string,
  department: string,
  selectedDate?: string,
  submitted_by?: string,
  isEdit?: boolean,
  last_edited_by?: string
) {
  const { data: userData } = await supabase.auth.getUser();
  const email = userData?.user?.email ?? null;
  const date = selectedDate ? new Date(selectedDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];

  if (isEdit && attendance_id) {
    const { error: updateErr } = await supabase
      .from('Track_Attendance')
      .update({
        last_edited_by: last_edited_by ?? submitted_by,
        last_edited_at: new Date().toISOString(),
      })
      .eq('id', attendance_id);
    if (updateErr) console.error('Track_Attendance update error', updateErr);
    return;
  }

  const { error: insertErr } = await supabase.from('Track_Attendance').insert({
    id: attendance_id,
    email,
    department,
    date,
    submitted_by: submitted_by ?? userData?.user?.id,
  });
  if (insertErr) console.error('Track_Attendance insert error', insertErr);
}

/**
 * Persists the supervisor's override reason for an incomplete submission.
 * Best-effort: the migration may not be applied yet, and a failed update must
 * never fail the attendance save itself.
 */
async function saveValidationOverride(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  department: string,
  targetDate: string,
  reason: string,
  issues: AttendanceValidationIssue[]
): Promise<void> {
  const trimmed = reason.trim();
  if (!trimmed) return;
  try {
    const { error } = await supabase
      .from('Track_Attendance')
      .update({
        validation_override_reason: trimmed,
        validation_issues: issues,
      })
      .eq('date', targetDate)
      .eq('department', department);

    if (!error) return;
    const msg = String(error.message ?? '').toLowerCase();
    const missingColumns =
      error.code === '42703' ||
      msg.includes('validation_override_reason') ||
      msg.includes('validation_issues');
    if (missingColumns) {
      console.warn(
        '[submitAttendance] Override columns missing — run supabase/migrations/add_attendance_validation_override.sql'
      );
    } else {
      console.warn('[submitAttendance] Could not store validation override:', error.message);
    }
  } catch (err) {
    console.warn('[submitAttendance] Validation override update failed:', err);
  }
}

/** Adds employee names to validation issues (payloads only carry IDs). */
async function withEmployeeNames(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  issues: AttendanceValidationIssue[]
): Promise<AttendanceValidationIssue[]> {
  if (issues.length === 0) return issues;
  const ids = Array.from(new Set(issues.map((i) => i.employee_id).filter(Boolean)));
  if (ids.length === 0) return issues;
  const { data, error } = await supabase
    .from('Employee')
    .select('employee_id, name')
    .in('employee_id', ids);
  if (error || !data) return issues;
  const nameById = new Map(
    (data as { employee_id: string; name: string | null }[]).map((r) => [r.employee_id, r.name])
  );
  return issues.map((issue) => ({
    ...issue,
    employee_name: nameById.get(issue.employee_id) ?? issue.employee_name ?? issue.employee_id,
  }));
}

interface AttendanceProject {
    attendance_id: string;
    project_id: string;
    working_hours: number;
    overtime_hours: number;
    overtime_rate: number;
}

const MAX_FUTURE_DAYS = 10;

async function getDepartmentCalendarConfig(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  department: string,
  targetDate: string
): Promise<
  OvertimeCalendarConfig & { allowHoliday: boolean; allowPublicHoliday: boolean }
> {
  const fallbackWeekend = resolveWeekendDaysForDepartment(department, null);
  let weekendDays = fallbackWeekend;
  let allowHoliday = true;
  let allowPublicHoliday = true;
  let deptId: string | undefined;

  const { data: deptData, error: deptError } = await supabase
    .from('departments')
    .select('id, name, allow_holiday_overtime, allow_public_holiday_overtime, weekend_days')
    .ilike('name', department.trim())
    .order('created_at', { ascending: false })
    .limit(1);

  if (!deptError && deptData?.[0]) {
    const row = deptData[0] as {
      id: string;
      name?: string;
      allow_holiday_overtime?: boolean;
      allow_public_holiday_overtime?: boolean;
      weekend_days?: number[] | null;
    };
    deptId = row.id;
    weekendDays = resolveWeekendDaysForDepartment(row.name ?? department, row.weekend_days);
    allowHoliday = row.allow_holiday_overtime !== false;
    allowPublicHoliday = row.allow_public_holiday_overtime !== false;
  }

  const dateKey = targetDate.includes('T') ? targetDate.split('T')[0] : targetDate;
  const holidayDates = new Set<string>();

  const { data: holidayRows, error: holidayError } = await supabase
    .from('department_holidays')
    .select('holiday_date, department_id')
    .eq('is_active', true)
    .eq('holiday_date', dateKey);

  if (!holidayError && holidayRows) {
    for (const row of holidayRows) {
      const r = row as { holiday_date: string; department_id: string | null };
      if (r.department_id === null || (deptId && r.department_id === deptId)) {
        holidayDates.add(String(r.holiday_date).slice(0, 10));
      }
    }
  }

  return {
    weekendDays,
    holidayDates: Array.from(holidayDates),
    allowHolidayOvertime: allowHoliday,
    allowPublicHolidayOvertime: allowPublicHoliday,
    allowHoliday,
    allowPublicHoliday,
  };
}

function finalizeOvertimeType(
  clientType: unknown,
  calendar: OvertimeCalendarConfig & { allowHoliday: boolean; allowPublicHoliday: boolean },
  targetDate: string,
  statusEmployee: string | null | undefined
): OvertimeType {
  let otType = normalizeOvertimeType(clientType);
  const calendarDefault = resolveDefaultOvertimeType({
    dateStr: targetDate,
    config: calendar,
    attendanceStatus: statusEmployee,
  });

  if (calendarDefault !== 'normal') {
    otType = calendarDefault;
  }

  const onAdminHoliday = isPublicHolidayDate(targetDate, calendar.holidayDates);
  const onDeptWeekend = isWeekendForDepartment(targetDate, calendar.weekendDays);

  if (otType === 'public_holiday' && !calendar.allowPublicHoliday && !onAdminHoliday) {
    otType = 'normal';
  }
  if (otType === 'holiday' && !calendar.allowHoliday && !onDeptWeekend) {
    otType = 'normal';
  }
  return otType;
}

async function getDepartmentOvertimeTypeSettings(
  supabase: Awaited<ReturnType<typeof createSupabaseServerComponentClient>>,
  department: string
): Promise<{ allowHoliday: boolean; allowPublicHoliday: boolean }> {
  const fallback = { allowHoliday: true, allowPublicHoliday: true };
  const { data, error } = await supabase
    .from('departments')
    .select('allow_holiday_overtime, allow_public_holiday_overtime')
    .ilike('name', department.trim())
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) {
    const msg = error.message || '';
    if (msg.includes('allow_holiday_overtime') || msg.includes('allow_public_holiday_overtime')) {
      return fallback;
    }
    console.error('Error checking overtime type settings', error);
    return fallback;
  }

  const rowArray =
    (data as { allow_holiday_overtime?: boolean; allow_public_holiday_overtime?: boolean }[] | null) ?? [];
  const row = rowArray[0];
  if (!row) return fallback;
  return {
    allowHoliday: row.allow_holiday_overtime !== false,
    allowPublicHoliday: row.allow_public_holiday_overtime !== false,
  };
}

export async function POST(request: Request) {
  const body = await request.json();

  // ----- Simplified attendance flow (one record per date + department) -----
  const payload = body.attendancePayload as AttendancePayload | undefined;
  if (payload?.date && payload?.department && Array.isArray(payload?.entries) && payload?.submitted_by) {
    try {
      const supabase = createSupabaseServerComponentClient();
      const targetDate = payload.date.includes('T') ? payload.date.split('T')[0] : payload.date;
      const department = payload.department;

      await ensureFutureAttendanceAllowed(supabase, department, targetDate, MAX_FUTURE_DAYS);

      const { data: existingTrack } = await supabase
        .from('Track_Attendance')
        .select('id')
        .eq('date', targetDate)
        .eq('department', department)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      const isEdit = !!existingTrack;
      const trackId = existingTrack?.id ?? crypto.randomUUID();

      // ---- Completeness guard (absence reasons; departments without hours) ----
      const overrideReasonRaw = body?.validation_override_reason;
      const overrideReason =
        typeof overrideReasonRaw === 'string' ? overrideReasonRaw.trim() : '';
      // Weekend markers are only valid on this department's configured weekend days.
      const simplifiedCalendar = await getDepartmentCalendarConfig(
        supabase,
        department,
        targetDate
      );
      const simplifiedRows: AttendanceSubmissionRow[] = payload.entries.map((entry) => ({
        employee_id: entry.employee_id,
        employee_name: entry.employee_id,
        status: entry.status,
        attendance_type: null,
        notes: entry.notes ?? null,
        hours: 0,
        overtime_hours: 0,
      }));
      const simplifiedIssues = await withEmployeeNames(
        supabase,
        validateAttendanceSubmission(simplifiedRows, {
          checkHours: false,
          date: targetDate,
          weekendDays: simplifiedCalendar.weekendDays,
        })
      );
      if (simplifiedIssues.length > 0 && !overrideReason) {
        return NextResponse.json(
          {
            code: 'ATTENDANCE_VALIDATION',
            error: `${simplifiedIssues.length} attendance issue${
              simplifiedIssues.length !== 1 ? 's' : ''
            } must be fixed or given a reason before submitting.`,
            issues: simplifiedIssues,
          },
          { status: 409 }
        );
      }

      if (isEdit) {
        await trackAttendance(
          supabase,
          existingTrack!.id,
          department,
          targetDate,
          payload.submitted_by,
          true,
          payload.submitted_by
        );
      }

      for (const entry of payload.entries) {
        // Parse notes to extract status_attendance (Weekend, Holiday-Work, Sick Leave, etc.)
        let status_attendance: string = entry.status;
        const notes = entry.notes ?? '';

        if (notes.startsWith('Attendance type: ')) {
          const rest = notes.slice('Attendance type: '.length);
          const firstLineEnd = rest.indexOf('\n');
          const attendanceType = firstLineEnd === -1 ? rest.trim() : rest.slice(0, firstLineEnd).trim();
          if (attendanceType) {
            if (attendanceType === 'Weekend' || attendanceType === 'Holiday-Work') {
              status_attendance = attendanceType;
            } else if (attendanceType === 'Half Day AM') {
              status_attendance = 'Half Day AM';
            } else if (attendanceType === 'Half Day PM') {
              status_attendance = 'Half Day PM';
            } else if (attendanceType === 'Half Day') {
              status_attendance = 'half-day';
            } else if (attendanceType === 'Sick Leave' || attendanceType === 'Absence with excuse' || attendanceType === 'Absence without excuse') {
              status_attendance = attendanceType;
            }
          }
        }

        if (notes.includes('Sick Leave') && status_attendance === entry.status) status_attendance = 'Sick Leave';
        else if (notes.includes('Absence with excuse') && status_attendance === entry.status) status_attendance = 'Absence with excuse';
        else if (notes.includes('Absence without excuse') && status_attendance === entry.status) status_attendance = 'Absence without excuse';
        else if (entry.status === 'present' && (status_attendance === 'present' || status_attendance === entry.status)) status_attendance = 'Present';

        // Upsert: inserts on first submission, replaces on re-submission/edit.
        // Requires UNIQUE constraint on (employee_id, date) in the DB.
        await supabase
          .from('Attendance')
          .upsert(
            {
              employee_id: entry.employee_id,
              date: targetDate,
              status: entry.status,
              status_attendance,
              notes: entry.notes,
              department,
            },
            { onConflict: 'employee_id,date' }
          );
      }

      if (!isEdit) {
        await trackAttendance(supabase, trackId, department, targetDate, payload.submitted_by, false);
      }

      if (simplifiedIssues.length > 0 && overrideReason) {
        await saveValidationOverride(supabase, department, targetDate, overrideReason, simplifiedIssues);
      }

      const present = payload.entries.filter((e) => e.status === 'present').length;
      const absent = payload.entries.filter((e) => e.status === 'absent').length;
      const vacation = payload.entries.filter((e) => e.status === 'vacation').length;

      return NextResponse.json({
        message: isEdit ? 'Attendance updated successfully.' : 'Attendance submitted successfully.',
        summary: {
          total: payload.entries.length,
          present,
          absent,
          vacation,
        },
        isEdit,
      });
    } catch (err) {
      if (err instanceof FutureAttendanceError) {
        return NextResponse.json({ error: err.message }, { status: 403 });
      }
      console.error('Simplified attendance submit error', err);
      return NextResponse.json(
        { error: 'Error submitting attendance', details: String(err) },
        { status: 500 }
      );
    }
  }

  // Report expects: P, W, H, AWO, SL, A, V per status + status_attendance combinations
  function normalizeStatusAttendance(
    status_employee: string | null | undefined,
    status_attendance: string | null | undefined,
    isPresent: boolean
  ): string {
    if (status_employee === 'Weekend' || status_employee === 'Holiday-Work') return status_employee;
    if (status_employee === 'Half Day AM' || status_employee === 'Half Day PM') return status_employee;
    if (status_employee === 'Sick Leave' || status_employee === 'Absence with excuse' || status_employee === 'Absence without excuse') return status_employee;
    if (isPresent) return 'Present';
    if (status_attendance === 'vacation') return 'vacation';
    return status_attendance || 'absent';
  }

  // ----- Legacy flow (full project/hours → Attendance + Attendance_projects) -----
  const { employees, employees_statis, department, selectedDate } = body;
  if (!Array.isArray(employees) || !Array.isArray(employees_statis) || employees.length !== employees_statis.length) {
    return NextResponse.json(
      { error: 'Invalid legacy payload: employees and employees_statis arrays required and must match length.' },
      { status: 400 }
    );
  }
  try {
    const supabase = createSupabaseServerComponentClient();

    let attendance_id: string | null = null;
    let tracker_attend: number | null = null;
    const rawDate = selectedDate || new Date().toISOString().split('T')[0];
    const targetDate = rawDate.includes('T') ? rawDate.split('T')[0] : rawDate;

    await ensureFutureAttendanceAllowed(supabase, department, targetDate, MAX_FUTURE_DAYS);

    const submittedEmployees: string[] = [];
    const skippedEmployees: string[] = [];

    const { data: existingTrackRow } = await supabase
      .from('Track_Attendance')
      .select('id')
      .eq('date', targetDate)
      .eq('department', department)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    const isEditTrack = !!existingTrackRow;

    const distinctEmployeeIds = Array.from(
      new Set(
        employees
          .map((e: { employee_id?: string }) => e.employee_id)
          .filter((id): id is string => Boolean(id))
      )
    );
    const { data: overtimeRows } = await supabase
      .from('Employee')
      .select('employee_id, overtime_enabled')
      .in('employee_id', distinctEmployeeIds);
    const overtimeAllowedByEmployeeId = new Map<string, boolean>(
      (overtimeRows ?? []).map(
        (r: { employee_id: string; overtime_enabled: boolean | null | undefined }) => [
          r.employee_id,
          r.overtime_enabled !== false,
        ]
      )
    );
    const calendarConfig = await getDepartmentCalendarConfig(supabase, department, targetDate);
    const overtimeTypeSettings = {
      allowHoliday: calendarConfig.allowHoliday,
      allowPublicHoliday: calendarConfig.allowPublicHoliday,
    };

    console.log("legacy submit: length ", employees.length, " department ", department, " date ", targetDate, " isEditTrack ", isEditTrack)

    // ---- Completeness guard: hours + absence reasons ----
    const overrideReasonRaw = body?.validation_override_reason;
    const overrideReason =
      typeof overrideReasonRaw === 'string' ? overrideReasonRaw.trim() : '';
    const validationRows: AttendanceSubmissionRow[] = employees.map(
      (emp: {
        employee_id: string;
        name?: string;
        projects?: { projectId?: { hours?: number; overtime?: number; note?: string | null }[] };
      }, i: number) => {
        const empStat = employees_statis[i]?.employee_status?.[0] ?? {};
        const projectRows = emp?.projects?.projectId ?? [];
        // Absent / vacation days drop their project rows at save time, so lingering
        // Redux hours must not be validated (only present + Sick Leave keep them).
        const keeps = keepsProjectHours({
          status: empStat.status_attendance,
          attendanceType: empStat.status_employee,
        });
        return {
          employee_id: emp.employee_id,
          employee_name: emp.name ?? emp.employee_id,
          status: empStat.status_attendance ?? 'present',
          attendance_type: empStat.status_employee ?? null,
          notes: empStat.note ?? projectRows[0]?.note ?? null,
          hours: keeps ? sumPositiveHours(projectRows.map((p) => Number(p?.hours) || 0)) : 0,
          overtime_hours: keeps
            ? sumPositiveHours(projectRows.map((p) => Number(p?.overtime) || 0))
            : 0,
        };
      }
    );
    const validationIssues = validateAttendanceSubmission(validationRows, {
      checkHours: true,
      date: targetDate,
      weekendDays: calendarConfig.weekendDays,
    });
    if (validationIssues.length > 0 && !overrideReason) {
      return NextResponse.json(
        {
          code: 'ATTENDANCE_VALIDATION',
          error: `${validationIssues.length} attendance issue${
            validationIssues.length !== 1 ? 's' : ''
          } must be fixed or given a reason before submitting.`,
          issues: validationIssues,
        },
        { status: 409 }
      );
    }

    if (employees.length > 0)
    {
      for (let i = 0; i < employees.length; i++) {
        const empStat = employees_statis[i]?.employee_status?.[0];
        if (!empStat) {
          console.error("Missing employee_status for index", i, "employee_id", employees[i].employee_id);
          continue;
        }
        
        const status_attendance = empStat.status_attendance;
        const status_employee = empStat.status_employee;
        const hasProjects = employees[i].projects && employees[i].projects.projectId && employees[i].projects.projectId.length > 0;
        
        if ((status_attendance === 'present' || status_employee === 'Sick Leave') && hasProjects)
        {
          const final_status_attendance = normalizeStatusAttendance(status_employee, status_attendance, true);
          const notesVal = employees[i].projects.projectId[0]?.note || empStat.note || null;

          const { data: existingAttendanceRows } = await supabase
            .from('Attendance')
            .select('id')
            .eq('employee_id', employees[i].employee_id)
            .eq('date', targetDate)
            .limit(1);
          const existingAttendance = existingAttendanceRows?.[0] ?? null;

          let attendanceId: string;
          let isUpdate = false;

          if (existingAttendance) {
            attendanceId = existingAttendance.id;
            const { error: delErr } = await supabase
              .from('Attendance_projects')
              .delete()
              .eq('attendance_id', attendanceId);
            if (delErr) console.error('Attendance_projects delete error (edit/replace):', delErr);
            await supabase
              .from('Attendance')
              .update({
                status: status_attendance || 'present',
                status_attendance: final_status_attendance,
                notes: notesVal,
                department,
              })
              .eq('id', attendanceId);
          } else {
            const { data: attendance, error: attendanceError } = await supabase
              .from('Attendance')
              .insert([
                {
                  employee_id: employees[i].employee_id,
                  date: targetDate,
                  status: status_attendance || 'present',
                  status_attendance: final_status_attendance,
                  notes: notesVal,
                  department,
                },
              ])
              .select()
              .single();
            if (attendanceError) {
              console.error("Attendance insert error", attendanceError);
              throw attendanceError;
            }
            attendanceId = attendance.id;
            if (tracker_attend === null) {
              await trackAttendance(supabase, isEditTrack ? existingTrackRow!.id : attendanceId, department, targetDate, undefined, isEditTrack);
              tracker_attend = 1;
            }
          }

          for (let projectIdx = 0; projectIdx < employees[i].projects.projectId.length; projectIdx++) {
            const projectNameArray = employees[i].projects.projectId[projectIdx].projectName;
            const projectName = projectNameArray?.[projectIdx] ?? (projectNameArray?.length > 0 ? projectNameArray[0] : null);
            if (!projectName) continue;
            const { data: projData } = await supabase.from('projects').select('project_id').eq('project_name', projectName).maybeSingle();
            if (projData) {
              const id = employees[i].employee_id;
              const fromDb = overtimeAllowedByEmployeeId.get(id);
              const allow =
                fromDb !== false && employees[i].overtime_enabled !== false;
              const statusEmployee = employees[i].employee_status?.[0]?.status_employee;
              const maxRegular = maxRegularHoursForStatus(statusEmployee);
              const allProjectRows = employees[i].projects.projectId;
              const cappedHoursList = allow
                ? allProjectRows.map((p: { hours?: number }) => Number(p.hours) || 0)
                : capRegularHoursAcrossProjects(
                    allProjectRows.map((p: { hours?: number }) => Number(p.hours) || 0),
                    maxRegular
                  );
              const projRow = employees[i].projects.projectId[projectIdx];
              let otType = finalizeOvertimeType(
                projRow.overtime_type,
                calendarConfig,
                targetDate,
                statusEmployee
              );
              // Leave days are full-day absences — never persist overtime on them.
              // (Sick Leave keeps its project rows so the paid SL hours can be charged.)
              const isLeaveReason = isLeaveAttendanceType(statusEmployee);
              const otHours = allow && !isLeaveReason ? projRow.overtime || 0 : 0;
              await supabase.from('Attendance_projects').insert({
                attendance_id: attendanceId,
                project_id: projData.project_id,
                working_hours: cappedHoursList[projectIdx] ?? (projRow.hours || 0),
                overtime_hours: otHours,
                overtime_type: otType,
                overtime_rate: getOvertimeRate(otType),
              });
            }
          }
          submittedEmployees.push(employees[i].employee_id);
        } else if ((status_attendance === 'present' || status_employee === 'Sick Leave') && !hasProjects) {
            // No projects but still Present - save Attendance record without projects
            console.log("No projects found for employee", employees[i].employee_id);
            const { data: existingPresentRows } = await supabase
              .from('Attendance')
              .select('id')
              .eq('employee_id', employees[i].employee_id)
              .eq('date', targetDate)
              .limit(1);
            const existingPresent = existingPresentRows?.[0] ?? null;

            const final_status_attendance = normalizeStatusAttendance(status_employee, status_attendance, true);
            const row = {
              status: status_attendance || 'present',
              status_attendance: final_status_attendance,
              notes: empStat.note || null,
              department,
            };

            if (existingPresent) {
              await supabase.from('Attendance').update(row).eq('id', existingPresent.id);
              if (tracker_attend === null) {
                await trackAttendance(supabase, isEditTrack ? existingTrackRow!.id : existingPresent.id, department, targetDate, undefined, isEditTrack);
                tracker_attend = 1;
              }
            } else {
              const { data: attendance, error: attendanceError } = await supabase
                .from('Attendance')
                .insert([{ employee_id: employees[i].employee_id, date: targetDate, ...row }])
                .select()
                .single();
              if (attendanceError) throw attendanceError;
              if (tracker_attend === null) {
                await trackAttendance(supabase, isEditTrack ? existingTrackRow!.id : attendance.id, department, targetDate, undefined, isEditTrack);
                tracker_attend = 1;
              }
            }
            submittedEmployees.push(employees[i].employee_id);
        } else {
          const final_status_attendance = normalizeStatusAttendance(status_employee, status_attendance, false);
          const row = {
            status: status_attendance || 'absent',
            status_attendance: final_status_attendance,
            notes: empStat.note || null,
            department,
          };

          const { data: existingAbsentRows } = await supabase
            .from('Attendance')
            .select('id')
            .eq('employee_id', employees[i].employee_id)
            .eq('date', targetDate)
            .limit(1);
          const existingAbsent = existingAbsentRows?.[0] ?? null;

          if (existingAbsent) {
            const { error: delErr } = await supabase
              .from('Attendance_projects')
              .delete()
              .eq('attendance_id', existingAbsent.id);
            if (delErr) console.error('Attendance_projects delete (absent/vacation):', delErr);
            await supabase.from('Attendance').update(row).eq('id', existingAbsent.id);
            if (tracker_attend === null) {
              await trackAttendance(supabase, isEditTrack ? existingTrackRow!.id : existingAbsent.id, department, targetDate, undefined, isEditTrack);
              tracker_attend = 1;
            }
          } else {
            const { data: attendance, error: attendanceError } = await supabase
              .from('Attendance')
              .insert([{ employee_id: employees[i].employee_id, date: targetDate, ...row }])
              .select()
              .single();
            if (attendanceError) throw attendanceError;
            if (tracker_attend === null) {
              await trackAttendance(supabase, isEditTrack ? existingTrackRow!.id : attendance.id, department, targetDate, undefined, isEditTrack);
              tracker_attend = 1;
            }
          }
          submittedEmployees.push(employees[i].employee_id);
        }

      }
      
    }
    else {
      console.log("error")
    }

    if (validationIssues.length > 0 && overrideReason) {
      await saveValidationOverride(supabase, department, targetDate, overrideReason, validationIssues);
    }

    const payload = {
      message: submittedEmployees.length === 0
        ? 'Attendance for this date is already submitted.'
        : 'Attendance submitted successfully',
      submitted: submittedEmployees,
      skipped: skippedEmployees,
      summary: {
        total: employees.length,
        submitted: submittedEmployees.length,
        skipped: skippedEmployees.length
      }
    };

    if (submittedEmployees.length === 0) {
      return NextResponse.json(payload, { status: 409 });
    }

    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof FutureAttendanceError) {
      return NextResponse.json({ error: error.message }, { status: 403 });
    }
    return NextResponse.json({ error: 'Error submitting attendance', details: error }, { status: 500 });
  }
}