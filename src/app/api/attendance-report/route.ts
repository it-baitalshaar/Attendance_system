/**
 * GET /api/attendance-report?from=YYYY-MM-DD&to=YYYY-MM-DD
 * Read-only: fetches from existing Attendance, Attendance_projects, projects, Employee.
 * No DB changes.
 */

import { NextResponse } from 'next/server';
import { createSupabaseServerComponentClient } from '@/lib/supabaseAppRouterClient';
import { buildAttendanceReport } from '@/app/admin/services/attendanceReportService';
import type { RawAttendanceRow, RawAttendanceProjectRow, RawEmployeeRow } from '@/app/admin/services/attendanceReportService';
import { buildProjectNameLookup } from '@/lib/projectDisplayName';
import { isUndefinedColumnError } from '@/lib/supabasePostgrestErrors';
import { fetchAttendanceRowsForReport } from '@/lib/fetchAttendanceRowsForReport';
import { fetchPriorSickLeaveDays } from '@/lib/fetchPriorSickLeaveDays';
import { fetchPriorWorkProjectsForSickLeave } from '@/lib/fetchPriorWorkProjectsForSickLeave';
import { fetchEmployeeVacationsForReport } from '@/lib/fetchEmployeeVacations';
import { collectSickLeaveEmployeeIds } from '@/app/admin/services/inheritSickLeaveProjects';
import {
  buildEmployeeDepartmentResolver,
  type EmployeeDepartmentHistoryRow,
} from '@/lib/employeeDepartmentAtDate';
import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';

async function fetchAttendanceProjectRows(
  supabase: SupabaseClient,
  tableName: string,
  attendanceIds: string[],
  batchSize: number
): Promise<{ rows: RawAttendanceProjectRow[]; error: PostgrestError | null }> {
  const out: RawAttendanceProjectRow[] = [];
  let useOvertimeType = true;

  const fullCols =
    'attendance_id, project_id, working_hours, overtime_hours, overtime_type';
  const minimalCols = 'attendance_id, project_id, working_hours, overtime_hours';

  for (let i = 0; i < attendanceIds.length; i += batchSize) {
    const batch = attendanceIds.slice(i, i + batchSize);
    let sel = useOvertimeType ? fullCols : minimalCols;
    let { data, error } = await supabase.from(tableName).select(sel).in('attendance_id', batch);

    if (error && useOvertimeType && isUndefinedColumnError(error)) {
      useOvertimeType = false;
      sel = minimalCols;
      ({ data, error } = await supabase.from(tableName).select(sel).in('attendance_id', batch));
    }

    if (error) {
      return { rows: out, error };
    }
    out.push(...((data ?? []) as unknown as RawAttendanceProjectRow[]));
  }

  return { rows: out, error: null };
}

export interface ReportSubmissionOverride {
  date: string;
  department: string | null;
  reason: string | null;
  issues: unknown;
}

/**
 * Stored submit-guard overrides for the range, so the report can label an
 * incomplete day as "explained by supervisor" instead of a silent error.
 * Best-effort: returns [] when the migration has not been applied yet.
 */
async function fetchSubmissionOverrides(
  supabase: SupabaseClient,
  from: string,
  to: string,
  department: string | null
): Promise<ReportSubmissionOverride[]> {
  const buildQuery = (columns: string) => {
    let query = supabase.from('Track_Attendance').select(columns).gte('date', from).lte('date', to);
    if (department) query = query.eq('department', department);
    return query;
  };

  const { data, error } = await buildQuery(
    'date, department, validation_override_reason, validation_issues'
  );

  if (!error) {
    return ((data ?? []) as {
      date?: string | null;
      department?: string | null;
      validation_override_reason?: string | null;
      validation_issues?: unknown;
    }[]).map((r) => ({
      date: String(r.date ?? '').slice(0, 10),
      department: r.department ?? null,
      reason: r.validation_override_reason ?? null,
      issues: r.validation_issues ?? null,
    }));
  }

  if (isUndefinedColumnError(error)) {
    // Migration not applied yet — no override data available.
    return [];
  }

  console.warn('[attendance-report] Could not load submission overrides:', error.message);
  return [];
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const fromDate = searchParams.get('from');
  const toDate = searchParams.get('to');
  if (!fromDate || !toDate) {
    return NextResponse.json(
      { error: 'Query params "from" and "to" (YYYY-MM-DD) are required' },
      { status: 400 }
    );
  }

  const from = fromDate.includes('T') ? fromDate.split('T')[0] : fromDate;
  const to = toDate.includes('T') ? toDate.split('T')[0] : toDate;
  const department = searchParams.get('department')?.trim() || null;
  const employeeIdParam = searchParams.get('employee_id')?.trim() || null;
  const filterEmployeeIds = employeeIdParam
    ? employeeIdParam.split(',').map((id) => id.trim()).filter(Boolean)
    : null;

  try {
    const supabase = createSupabaseServerComponentClient();

    const { rows, error: attError } = await fetchAttendanceRowsForReport(supabase, {
      from,
      to,
      department,
      employeeIds: filterEmployeeIds,
    });

    if (attError) {
      console.error('Attendance fetch error:', attError);
      return NextResponse.json(
        { error: 'Failed to fetch attendance', details: attError },
        { status: 500 }
      );
    }

    if (rows.length === 0) {
      return NextResponse.json({
        report: [],
        submissions: [],
        from: from,
        to: to,
      });
    }

    const attendanceIds = Array.from(
      new Set(
        rows
          .map((r) => (r.id != null && r.id !== '' ? String(r.id) : null))
          .filter((id): id is string => id != null)
      )
    );

    // Fetch attendance projects in batches to avoid "Bad Request" from long .in() lists
    const tableNames = ['Attendance_projects', 'attendance_projects'] as const;
    let attProj: RawAttendanceProjectRow[] = [];
    let projectsError: string | null = null;
    const BATCH_SIZE = 80;

    if (attendanceIds.length > 0) {
      for (const tableName of tableNames) {
        projectsError = null;
        const { rows, error: fetchErr } = await fetchAttendanceProjectRows(
          supabase,
          tableName,
          attendanceIds,
          BATCH_SIZE
        );

        if (!fetchErr) {
          attProj = rows;
          projectsError = null;
          break;
        }

        projectsError = fetchErr.message;
        const msg = String(fetchErr.message || '').toLowerCase();
        const code = String(fetchErr.code || '').toUpperCase();
        const missingTable =
          code === '42P01' ||
          msg.includes('does not exist') ||
          msg.includes('not exist');
        if (!missingTable) {
          attProj = [];
          break;
        }
        attProj = [];
      }

      if (projectsError && attProj.length === 0) {
        console.warn('[attendance-report] Could not load attendance projects:', projectsError);
      }
    }
    const projectIds = Array.from(
      new Set(attProj.map((r) => r.project_id).filter(Boolean))
    );

    let projectNameById = new Map<string, string>();
    if (projectIds.length > 0) {
      const { data: projRows } = await supabase
        .from('projects')
        .select('project_id, project_name')
        .in('project_id', projectIds);
      projectNameById = buildProjectNameLookup(
        (projRows ?? []) as { project_id: string; project_name: string }[]
      );
    }

  const employeeIds = Array.from(new Set(rows.map((r) => r.employee_id)));
  const vacationsByEmployee = await fetchEmployeeVacationsForReport(supabase, {
    from,
    to,
    employeeIds,
  });
  const priorSickLeaveDaysByEmployee = await fetchPriorSickLeaveDays(supabase, {
    from,
    employeeIds,
  });
    const lookbackWorkDaysByEmployee = await fetchPriorWorkProjectsForSickLeave(supabase, {
      from,
      employeeIds: collectSickLeaveEmployeeIds(rows),
    });
    const empSelect = (cols: string) =>
      supabase
        .from('Employee')
        .select(cols)
        .in('employee_id', employeeIds) as unknown as Promise<{
        data: Record<string, unknown>[] | null;
        error: { message: string; code?: string } | null;
      }>;

    let { data: empRows, error: empErr } = await empSelect(
      'employee_id, name, department, salary, overtime_enabled, joining_date, status'
    );
    // Joining-date migration not applied yet — fall back to the columns that always exist.
    if (empErr && isUndefinedColumnError(empErr)) {
      ({ data: empRows, error: empErr } = await empSelect(
        'employee_id, name, department, salary, overtime_enabled, status'
      ));
    }

    if (empErr) {
      console.error('Employee fetch error:', empErr);
      return NextResponse.json(
        { error: 'Failed to fetch employees', details: empErr.message },
        { status: 500 }
      );
    }

    let history: EmployeeDepartmentHistoryRow[] = [];
    const { data: historyData, error: historyErr } = await supabase
      .from('Employee_history')
      .select('employee_id, created_at, details')
      .in('employee_id', employeeIds)
      .order('created_at', { ascending: true });
    if (!historyErr) {
      history = (historyData ?? []) as EmployeeDepartmentHistoryRow[];
    }

    const resolveDept = buildEmployeeDepartmentResolver(
      (empRows ?? []) as { employee_id: string; department?: string | null }[],
      history
    );

    const employees = (empRows ?? []).map((e: Record<string, unknown>) => ({
      employee_id: e.employee_id as string,
      name: (e.name as string) ?? 'Unknown',
      department: resolveDept(e.employee_id as string, from) || ((e.department as string) ?? null),
      salary: e.salary as number | null | undefined,
      overtime_enabled: e.overtime_enabled as boolean | null | undefined,
      joining_date: (e.joining_date as string | null | undefined) ?? null,
      status: (e.status as string | null | undefined) ?? null,
    })) as RawEmployeeRow[];

    const report = buildAttendanceReport({
      attRows: rows,
      attProjRows: attProj,
      projectNameById,
      employees,
      priorSickLeaveDaysByEmployee,
      lookbackWorkDaysByEmployee,
      vacationsByEmployee,
      periodFrom: from,
      periodTo: to,
      departments: await fetchReportDepartments(supabase),
    });

    const submissions = await fetchSubmissionOverrides(supabase, from, to, department);

    return NextResponse.json({
      report,
      submissions,
      from,
      to,
      ...(projectsError && attProj.length === 0 && { projectsUnavailable: true, projectsError }),
    });
  } catch (err) {
    console.error('Attendance report error:', err);
    return NextResponse.json(
      { error: 'Server error generating report', details: String(err) },
      { status: 500 }
    );
  }
}

/**
 * Department weekend config for the report rules. Failing to read it must not
 * break the report — an empty list keeps the legacy (marker always trusted) path.
 */
async function fetchReportDepartments(
  supabase: ReturnType<typeof createSupabaseServerComponentClient>
): Promise<{ name: string; weekend_days?: number[] | null }[]> {
  const { data, error } = await supabase.from('departments').select('name, weekend_days');
  if (error) {
    console.warn('[attendance-report] Could not load department weekends:', error.message);
    return [];
  }
  return (data ?? []) as { name: string; weekend_days?: number[] | null }[];
}
