'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { useAttendanceReport } from '../../hooks/useAttendanceReport';
import { fetchDepartmentsService } from '../../services/departmentService';
import { fetchEmployeesService } from '../../services/employeeService';
import type { AttendanceReportEmployeeReport, AttendanceReportDay } from '../../types/attendanceReport';
import { isLeaveStatusCode } from '../../types/attendanceReport';
import {
  collectsAttendanceHours,
  countIssues,
  findEmployeeReportIssues,
  type AttendanceValidationIssue,
} from '@/app/lib/attendanceSubmissionValidation';
import {
  ATTENDANCE_REPORT_TEMPLATE_OPTIONS,
  defaultAttendanceReportTemplate,
  forgetRememberedTemplate,
  rememberTemplate,
  resolveTemplateForDepartment,
  type AttendanceReportTemplate,
} from '@/app/lib/attendanceReportTemplate';
import {
  INACTIVE_SUPERVISOR_NOTE,
  missingDatesInWindow,
  readRememberedHideInactiveTail,
  readRememberedHidePreJoin,
  rememberHideInactiveTail,
  rememberHidePreJoin,
  resolveExpectedWindow,
  resolveInactiveEmployeeNotice,
} from '@/app/lib/attendanceReportPreJoin';
import { computePayrollFromDays } from '../../services/payrollCalculation';
import { buildAttendanceReportWhatsAppMessage } from '@/lib/attendanceReportEmailHtml';
import {
  getCurrentPayrollYearMonth,
  getPayrollPeriodBounds,
  payrollMonthLabel,
} from '@/lib/payrollPeriod';
import { buildBaitalshaarReportBasename } from '@/lib/reportPdf/baitalshaarReportFilename';
import { setPrintPageOrientation } from '@/lib/printPageOrientation';
import { PayrollReportDeliveryPanel } from './PayrollReportDeliveryPanel';
import {
  countWeekendDaysInRange,
  formatWeekendDaysSummary,
  resolveSummaryWeekendDays,
} from '@/app/lib/overtimeCalendar';

function getDeptTheme(dept: string) {
  const d = (dept ?? '').toLowerCase();
  if (d.includes('maintenance'))
    return { gradient: 'from-red-900 to-red-800',       border: 'border-red-800',   accentText: 'text-red-800',   company: 'Bait Alshaar Contracting and General Maintenance', weekendIsWorked: true };
  if (d.includes('construction'))
    return { gradient: 'from-orange-900 to-orange-800', border: 'border-red-800',   accentText: 'text-red-800',   company: 'Bait Alshaar Contracting and General Maintenance', weekendIsWorked: true };
  if (d.includes('saqi'))
    return { gradient: 'from-blue-900 to-blue-800',     border: 'border-blue-700',  accentText: 'text-blue-700',  company: 'Al Saqiya Trading',                                 weekendIsWorked: false };
  return   { gradient: 'from-slate-800 to-slate-700',   border: 'border-slate-400', accentText: 'text-amber-600', company: 'Bait Alshaar Contracting and General Maintenance',  weekendIsWorked: false };
}

function formatDateShort(dateStr: string) {
  try {
    return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return dateStr;
  }
}

function formatWeekdayShort(dateStr: string) {
  try {
    return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' });
  } catch {
    return '';
  }
}

function csvEscape(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const s = String(val);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

const STATUS_META: Record<string, { label: string; color: string; bg: string; dot: string }> = {
  P:    { label: 'Present',              color: 'text-emerald-700', bg: 'bg-emerald-50',  dot: 'bg-emerald-500' },
  W:    { label: 'Weekend',              color: 'text-slate-500',   bg: 'bg-slate-50',    dot: 'bg-slate-400' },
  H:    { label: 'Holiday-Work',         color: 'text-amber-700',   bg: 'bg-amber-50',    dot: 'bg-amber-500' },
  HDAM: { label: 'Half Day AM',          color: 'text-teal-700',    bg: 'bg-teal-50',     dot: 'bg-teal-500' },
  HDPM: { label: 'Half Day PM',          color: 'text-teal-600',    bg: 'bg-teal-50',     dot: 'bg-teal-400' },
  AWO:  { label: 'Absent (no excuse)',   color: 'text-red-700',     bg: 'bg-red-50',      dot: 'bg-red-500' },
  SL:   { label: 'Sick Leave',           color: 'text-orange-700',  bg: 'bg-orange-50',   dot: 'bg-orange-500' },
  A:    { label: 'Absent (excused)',     color: 'text-purple-700',  bg: 'bg-purple-50',   dot: 'bg-purple-500' },
  V:    { label: 'Vacation',             color: 'text-blue-700',    bg: 'bg-blue-50',     dot: 'bg-blue-500' },
};

const ABSENT_CODES = new Set(['AWO', 'SL', 'A']);

function getMeta(code: string) {
  return STATUS_META[code] ?? { label: code, color: 'text-gray-600', bg: 'bg-gray-50', dot: 'bg-gray-400' };
}

/** Latest recorded day (YYYY-MM-DD) for an employee, or null when there are no rows. */
function lastRecordedDay(days: AttendanceReportDay[]): string | null {
  let max: string | null = null;
  for (const d of days) {
    const date = String(d.date ?? '').slice(0, 10);
    if (!date) continue;
    if (max === null || date > max) max = date;
  }
  return max;
}

function computeSummary(days: AttendanceReportDay[]) {
  let present = 0, absent = 0, vacation = 0, weekend = 0, holidayWork = 0;
  let halfDayAm = 0, halfDayPm = 0;
  let totalHours = 0, totalOT = 0;
  let otNormal = 0, otHoliday = 0, otPublicHoliday = 0;
  const absentDays: AttendanceReportDay[] = [];

  for (const d of days) {
    const c = d.status_code;
    if (c === 'P') present++;
    else if (c === 'H') holidayWork++;
    else if (c === 'HDAM') halfDayAm++;
    else if (c === 'HDPM') halfDayPm++;
    else if (ABSENT_CODES.has(c)) { absent++; absentDays.push(d); }
    else if (c === 'V') vacation++;
    else if (c === 'W') weekend++;

    totalHours += d.working_hours ?? 0;
    otNormal        += d.overtime.normal         ?? 0;
    otHoliday       += d.overtime.holiday        ?? 0;
    otPublicHoliday += d.overtime.public_holiday ?? 0;
    totalOT += (d.overtime.normal ?? 0) + (d.overtime.holiday ?? 0) + (d.overtime.public_holiday ?? 0);
  }
  const workedDays = present + holidayWork;
  /** Attendance-only template: every day the employee actually showed up, half days included. */
  const attendedDays = present + holidayWork + halfDayAm + halfDayPm;
  return { present, absent, vacation, weekend, holidayWork, halfDayAm, halfDayPm, workedDays, attendedDays, totalHours, totalOT, otNormal, otHoliday, otPublicHoliday, absentDays };
}

const ALL = '';

type PrintOrientation = 'portrait' | 'landscape';

/** Short ranges print better landscape; full months (~28–31 days) fit portrait on one page. */
function suggestPrintOrientation(dayCount: number): PrintOrientation {
  if (dayCount > 0 && dayCount < 28) return 'landscape';
  return 'portrait';
}

function countInclusiveDays(from: string, to: string): number {
  if (!from || !to) return 0;
  return (
    Math.round(
      (new Date(to + 'T00:00:00').getTime() - new Date(from + 'T00:00:00').getTime()) / 86400000
    ) + 1
  );
}

function getDefaultPayrollDates(): { from: string; to: string } {
  return getPayrollPeriodBounds(getCurrentPayrollYearMonth());
}

export function AttendanceReportSection() {
  const { report, submissions, from: reportFrom, to: reportTo, loading, error, projectsWarning, fetchReport } = useAttendanceReport();
  const [payrollYearMonth, setPayrollYearMonth] = useState(() => getCurrentPayrollYearMonth());
  const [customRange, setCustomRange] = useState(false);
  const [fromDate, setFromDate] = useState(() => getDefaultPayrollDates().from);
  const [toDate, setToDate] = useState(() => getDefaultPayrollDates().to);
  const [department, setDepartment] = useState(ALL);
  /**
   * Report template. `standard` = hours + salary (original); `attendance-only` = status counts.
   * Remembered per department in localStorage, defaulting from the selected department
   * (Al Saqiya → attendance-only, everything else → standard).
   */
  const [template, setTemplate] = useState<AttendanceReportTemplate>(() => defaultAttendanceReportTemplate(ALL));
  const attendanceOnly = template === 'attendance-only';
  /**
   * Hide days before an employee's joining date. Remembered per department,
   * default ON — a pre-joining day is never a payroll absence.
   */
  const [hidePreJoin, setHidePreJoin] = useState<boolean>(() => readRememberedHidePreJoin(ALL));
  /**
   * Hide days after an inactive employee's last recorded day. Remembered per
   * department, default ON — an inactive employee can no longer be submitted.
   */
  const [hideInactiveTail, setHideInactiveTail] = useState<boolean>(() =>
    readRememberedHideInactiveTail(ALL)
  );
  /** Empty = all employees; otherwise only the checked IDs. */
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([]);
  const [employeePickerOpen, setEmployeePickerOpen] = useState(false);
  const employeePickerRef = useRef<HTMLDivElement>(null);
  const [departments, setDepartments] = useState<
    { id: string; name: string; weekend_days?: number[] | null }[]
  >([]);
  const [employees, setEmployees] = useState<{ employee_id: string; name: string; department: string }[]>([]);
  const [filtersLoading, setFiltersLoading] = useState(true);
  const [editMode, setEditMode] = useState(false);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [localReport, setLocalReport] = useState<AttendanceReportEmployeeReport[]>([]);
  const [originalReport, setOriginalReport] = useState<AttendanceReportEmployeeReport[]>([]);
  const [saveStatus, setSaveStatus] = useState<Record<string, 'saving' | 'saved' | 'error'>>({});
  const [printOrientation, setPrintOrientation] = useState<PrintOrientation>(() =>
    suggestPrintOrientation(countInclusiveDays(getDefaultPayrollDates().from, getDefaultPayrollDates().to))
  );

  useEffect(() => {
    setPrintOrientation(suggestPrintOrientation(countInclusiveDays(fromDate, toDate)));
  }, [fromDate, toDate]);

  const handlePayrollMonthChange = (value: string) => {
    setPayrollYearMonth(value);
    if (!customRange && value) {
      const { from, to } = getPayrollPeriodBounds(value);
      setFromDate(from);
      setToDate(to);
    }
  };

  const handleCustomRangeToggle = (checked: boolean) => {
    setCustomRange(checked);
    if (!checked && payrollYearMonth) {
      const { from, to } = getPayrollPeriodBounds(payrollYearMonth);
      setFromDate(from);
      setToDate(to);
    }
  };

  /** Switch template to the remembered / default layout for the selected department. */
  useEffect(() => {
    setTemplate(resolveTemplateForDepartment(department === ALL ? null : department));
    setHidePreJoin(readRememberedHidePreJoin(department === ALL ? null : department));
    setHideInactiveTail(readRememberedHideInactiveTail(department === ALL ? null : department));
  }, [department]);

  const handleHidePreJoinChange = (value: boolean) => {
    setHidePreJoin(value);
    rememberHidePreJoin(department === ALL ? null : department, value);
  };

  const handleHideInactiveTailChange = (value: boolean) => {
    setHideInactiveTail(value);
    rememberHideInactiveTail(department === ALL ? null : department, value);
  };

  const handleTemplateChange = (value: AttendanceReportTemplate) => {
    setTemplate(value);
    rememberTemplate(department === ALL ? null : department, value);
  };

  const handleTemplateReset = () => {
    const scope = department === ALL ? null : department;
    forgetRememberedTemplate(scope);
    setTemplate(defaultAttendanceReportTemplate(scope));
  };

  const templateIsDefault =
    template === defaultAttendanceReportTemplate(department === ALL ? null : department);

  useEffect(() => {
    if (!employeePickerOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (employeePickerRef.current && !employeePickerRef.current.contains(e.target as Node)) {
        setEmployeePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [employeePickerOpen]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setFiltersLoading(true);
      try {
        const [deptRes, empRes] = await Promise.all([
          fetchDepartmentsService(),
          fetchEmployeesService(),
        ]);
        if (!cancelled) {
          setDepartments(
            deptRes.map((d) => ({
              id: d.id,
              name: d.name,
              weekend_days: d.weekend_days,
            }))
          );
          setEmployees(
            empRes.employees.map((e) => ({
              employee_id: e.employee_id,
              name: e.name,
              department: e.department ?? '',
            }))
          );
        }
      } catch {
        if (!cancelled) setDepartments([]);
      } finally {
        if (!cancelled) setFiltersLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setLocalReport(report);
    setOriginalReport(report);
    setEditMode(false);
  }, [report]);

  const updateDay = (empId: string, date: string, patch: (day: AttendanceReportDay) => AttendanceReportDay) => {
    setLocalReport(prev =>
      prev.map(emp =>
        emp.employee.id !== empId ? emp : {
          ...emp,
          days: emp.days.map(day => day.date !== date ? day : patch(day)),
        }
      )
    );
  };

  const resetEdits = () => {
    setLocalReport(originalReport);
    setSaveStatus({});
  };

  const saveDay = async (empId: string, date: string, day: AttendanceReportDay) => {
    const key = `${empId}__${date}`;
    setSaveStatus(prev => ({ ...prev, [key]: 'saving' }));
    try {
      const res = await fetch('/api/attendance-report-edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: empId,
          date,
          status_code: day.status_code,
          working_hours: day.working_hours,
          overtime_normal: day.overtime.normal,
          overtime_holiday: day.overtime.holiday,
          overtime_public_holiday: day.overtime.public_holiday,
          notes: day.notes,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((json as { error?: string }).error || `HTTP ${res.status}`);
      setSaveStatus(prev => ({ ...prev, [key]: 'saved' }));
      setTimeout(() => setSaveStatus(prev => {
        const next = { ...prev };
        if (next[key] === 'saved') delete next[key];
        return next;
      }), 2500);
    } catch {
      setSaveStatus(prev => ({ ...prev, [key]: 'error' }));
    }
  };

  const employeesInDepartment =
    department === ALL
      ? employees
      : employees.filter((e) => e.department.toLowerCase() === department.toLowerCase());

  const selectedEmployees = employees.filter((e) => selectedEmployeeIds.includes(e.employee_id));
  const employeeFilterLabel =
    selectedEmployeeIds.length === 0
      ? 'All employees'
      : selectedEmployeeIds.length === 1
        ? selectedEmployees[0]
          ? `${selectedEmployees[0].name} (${selectedEmployees[0].employee_id})`
          : selectedEmployeeIds[0]
        : `${selectedEmployeeIds.length} employees selected`;

  const reportScopeLabel =
    department !== ALL
      ? selectedEmployeeIds.length > 0
        ? `${department} · ${employeeFilterLabel}`
        : department
      : selectedEmployeeIds.length > 0
        ? employeeFilterLabel
        : 'All Departments';

  const toggleEmployeeId = (id: string) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleGenerate = () => {
    fetchReport(
      fromDate, toDate,
      department === ALL ? null : department,
      selectedEmployeeIds.length > 0 ? selectedEmployeeIds : null
    );
  };

  const runAttendancePrint = (
    mode: 'employees' | 'overall',
    orientation: PrintOrientation
  ) => {
    const prevTitle = document.title;
    const basename = buildBaitalshaarReportBasename({
      department: department === ALL ? null : department,
      from: reportFrom || fromDate,
      to: reportTo || toDate,
    });
    document.title =
      mode === 'overall' ? `${basename}_Overall_Summary` : basename;
    const clearPageSize = setPrintPageOrientation(orientation);
    const bodyClass =
      mode === 'overall' ? 'print-attendance-overall' : 'print-attendance';
    document.body.classList.add(bodyClass);
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      document.body.classList.remove(bodyClass);
      clearPageSize();
      document.title = prevTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    window.print();
    window.setTimeout(restore, 60_000);
  };

  const hasReport = localReport.length > 0;

  // ── Summary page computations ──
  const calFrom = reportFrom || fromDate;
  const calTo = reportTo || toDate;
  const summaryCalendarDays = calFrom && calTo
    ? Math.round((new Date(calTo + 'T00:00:00').getTime() - new Date(calFrom + 'T00:00:00').getTime()) / 86400000) + 1
    : 0;
  const summaryWeekendDays = resolveSummaryWeekendDays({
    departmentFilter: department === ALL ? null : department,
    departments,
    reportDepartmentNames: localReport.map((r) => r.employee.department),
  });
  const summaryPeriodWeekends = countWeekendDaysInRange(calFrom, calTo, summaryWeekendDays);
  const summaryWeekendLabel =
    summaryWeekendDays.length > 0 ? formatWeekendDaysSummary(summaryWeekendDays) : null;
  const summaryPeriodLabel = calFrom && calTo
    ? `${formatDateShort(calFrom)} – ${formatDateShort(calTo)}`
    : '';
  const summaryCalFrom = calFrom;
  const summaryCalTo = calTo;
  const employeeSummaries = localReport.map((emp) => {
    const s = computeSummary(emp.days);
    // Attendance-only template never computes pay (Al Saqiya has no hours and no salary).
    const payroll =
      !attendanceOnly && emp.employee.salary != null && emp.employee.salary > 0 && summaryCalFrom
        ? computePayrollFromDays(emp.days, emp.employee.salary, summaryCalFrom)
        : null;
    const sl = emp.sickLeave;
    const expectedWindow = resolveExpectedWindow({
      calFrom: summaryCalFrom,
      calTo: summaryCalTo,
      joiningDate: emp.employee.joining_date,
      hidePreJoin,
      status: emp.employee.status,
      lastRecordedDate: lastRecordedDay(emp.days),
      hideInactiveTail,
    });
    const missingDays = missingDatesInWindow(emp.days, expectedWindow).length;
    const inactiveNotice = resolveInactiveEmployeeNotice({
      status: emp.employee.status,
      days: emp.days,
      calFrom: summaryCalFrom,
      calTo: summaryCalTo,
    });
    return {
      employee: emp.employee,
      ...s,
      recordedDays: emp.days.length,
      missingDays,
      inactiveNotice: inactiveNotice.show,
      inactiveLastDate: inactiveNotice.lastRecordedDate,
      inactiveActiveDays: inactiveNotice.activeDays,
      preJoinDays: expectedWindow.preJoinDates.length,
      expectedDays: expectedWindow.days,
      awo: s.absentDays.filter((d) => d.status_code === 'AWO').length,
      sl: s.absentDays.filter((d) => d.status_code === 'SL').length,
      a: s.absentDays.filter((d) => d.status_code === 'A').length,
      slYtd: sl?.ytd ?? [],
      slYtdTotal: (sl?.ytd ?? []).reduce((n, y) => n + y.daysUsed, 0),
      slFull: sl?.periodFullDays ?? 0,
      slHalf: sl?.periodHalfDays ?? 0,
      slUnpaid: sl?.periodUnpaidDays ?? 0,
      totalSalary: payroll ? payroll.totalSalary : null,
      otNormalAmt: payroll?.otNormalAmount ?? 0,
      otHolidayAmt: payroll?.otHolidayAmount ?? 0,
      otPublicHolidayAmt: payroll?.otPublicHolidayAmount ?? 0,
      awoDeductionAmt: payroll?.awoDeductionAmount ?? 0,
    };
  });
  const grandTotals = employeeSummaries.reduce(
    (acc, s) => ({
      workedDays: acc.workedDays + s.workedDays,
      attendedDays: acc.attendedDays + s.attendedDays,
      present: acc.present + s.present,
      holidayWork: acc.holidayWork + s.holidayWork,
      halfDayAm: acc.halfDayAm + s.halfDayAm,
      halfDayPm: acc.halfDayPm + s.halfDayPm,
      missingDays: acc.missingDays + s.missingDays,
      weekend: acc.weekend + s.weekend,
      vacation: acc.vacation + s.vacation,
      absent: acc.absent + s.absent,
      awo: acc.awo + s.awo,
      sl: acc.sl + s.sl,
      a: acc.a + s.a,
      slYtdTotal: acc.slYtdTotal + s.slYtdTotal,
      slFull: acc.slFull + s.slFull,
      slHalf: acc.slHalf + s.slHalf,
      slUnpaid: acc.slUnpaid + s.slUnpaid,
      totalHours: acc.totalHours + s.totalHours,
      otNormal: acc.otNormal + s.otNormal,
      otHoliday: acc.otHoliday + s.otHoliday,
      otPublicHoliday: acc.otPublicHoliday + s.otPublicHoliday,
      totalOT: acc.totalOT + s.totalOT,
      otNormalAmt: acc.otNormalAmt + s.otNormalAmt,
      otHolidayAmt: acc.otHolidayAmt + s.otHolidayAmt,
      otPublicHolidayAmt: acc.otPublicHolidayAmt + s.otPublicHolidayAmt,
      awoDeductionAmt: acc.awoDeductionAmt + s.awoDeductionAmt,
      totalSalary: acc.totalSalary + (s.totalSalary ?? 0),
    }),
    {
      workedDays: 0, attendedDays: 0, present: 0, holidayWork: 0, halfDayAm: 0, halfDayPm: 0,
      missingDays: 0, weekend: 0, vacation: 0, absent: 0,
      awo: 0, sl: 0, a: 0, slYtdTotal: 0, slFull: 0, slHalf: 0, slUnpaid: 0,
      totalHours: 0, otNormal: 0, otHoliday: 0, otPublicHoliday: 0, totalOT: 0,
      otNormalAmt: 0, otHolidayAmt: 0, otPublicHolidayAmt: 0, awoDeductionAmt: 0, totalSalary: 0,
    }
  );

  // ── Data-quality warnings (shared rules with the submit guard) ──
  /** Override reasons saved at submit time, keyed by date + department (lowercased). */
  const overrideLookup = useMemo(() => {
    const byDateDept = new Map<string, string>();
    const byDate = new Map<string, string>();
    for (const s of submissions) {
      const reason = (s.reason ?? '').trim();
      if (!reason) continue;
      byDateDept.set(`${s.date}|${(s.department ?? '').trim().toLowerCase()}`, reason);
      byDate.set(s.date, reason);
    }
    return { byDateDept, byDate };
  }, [submissions]);

  const getOverrideReason = (date: string, employeeDepartment: string | null | undefined): string => {
    const dept = (employeeDepartment ?? '').trim().toLowerCase();
    return (
      overrideLookup.byDateDept.get(`${date}|${dept}`) ??
      (department !== ALL ? overrideLookup.byDate.get(date) ?? '' : '')
    );
  };

  const issuesByEmployee = useMemo(() => {
    const map = new Map<string, AttendanceValidationIssue[]>();
    for (const emp of localReport) {
      // Al Saqiya cards do not collect hours — absence reasons only.
      // The attendance-only template hides hours entirely, so hour rules would be noise.
      // If project rows failed to load, every day would look like 0h — skip instead.
      const checkHours =
        !attendanceOnly && !projectsWarning && collectsAttendanceHours(emp.employee.department);
      map.set(
        emp.employee.id,
        findEmployeeReportIssues(emp.days, { checkHours })
      );
    }
    return map;
  }, [localReport, projectsWarning, attendanceOnly]);

  const employeesWithIssues = localReport.filter(
    (emp) => (issuesByEmployee.get(emp.employee.id)?.length ?? 0) > 0
  );
  const totalIssueDays = employeesWithIssues.reduce(
    (sum, emp) => sum + countIssues(issuesByEmployee.get(emp.employee.id) ?? []).total,
    0
  );
  /** The pre-join toggle only makes sense when at least one loaded employee has a joining date. */
  const hasJoiningDates = localReport.some((emp) => !!emp.employee.joining_date);
  /** The inactive-tail toggle only makes sense when an inactive employee is loaded. */
  const hasInactiveEmployees = localReport.some(
    (emp) => String(emp.employee.status ?? '').trim().toLowerCase() === 'inactive'
  );
  // Never filter while editing — a card would vanish as soon as its last issue is fixed.
  const renderedReport = onlyIssues && !editMode
    ? localReport.filter((emp) => (issuesByEmployee.get(emp.employee.id)?.length ?? 0) > 0)
    : localReport;

  const handleDownloadCsv = () => {
    if (!hasReport) return;
    // Attendance-only template exports status columns (no hours / OT / salary).
    const header = attendanceOnly
      ? ['Employee ID', 'Employee Name', 'Department', 'Date', 'Status', 'SL Tier', 'Notes']
      : [
          'Employee ID', 'Employee Name', 'Department', 'Salary',
          'Date', 'Status', 'SL Tier',
          'Work Hrs', 'OT (×1.25)',
          'W.OT (×1.5)', 'H.OT (×2.5)',
          'Project', 'Notes',
        ];
    const rows: string[] = [header.join(',')];
    localReport.forEach((emp) => {
      emp.days.forEach((day) => {
        rows.push(
          attendanceOnly
            ? [
                csvEscape(emp.employee.id), csvEscape(emp.employee.name),
                csvEscape(emp.employee.department),
                csvEscape(day.date), csvEscape(day.status_code),
                csvEscape(day.sick_leave?.tier ?? ''),
                csvEscape(day.notes ?? ''),
              ].join(',')
            : [
                csvEscape(emp.employee.id), csvEscape(emp.employee.name),
                csvEscape(emp.employee.department), csvEscape(emp.employee.salary ?? ''),
                csvEscape(day.date), csvEscape(day.status_code),
                csvEscape(day.sick_leave?.tier ?? ''),
                csvEscape(day.working_hours), csvEscape(day.overtime.normal),
                csvEscape(day.overtime.holiday), csvEscape(day.overtime.public_holiday),
                csvEscape(day.projects), csvEscape(day.notes ?? ''),
              ].join(',')
        );
      });
    });
    const csv = '﻿' + rows.join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const suffix = attendanceOnly ? 'attendance' : 'hours-salary';
    link.download = `attendance-report_${suffix}_${fromDate || 'from'}_${toDate || 'to'}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <style>{`
        @media print {
          /* @page size is injected at print time via setPrintPageOrientation. */
          /*
            Hide everything that is not the active print root (and its ancestors).
            visibility:hidden still occupies layout → blank pages from Leave/Salary/Overall.
            :has() keeps ancestors of the print root so nested content can show.
          */
          body.print-attendance *:not(:has(#attendance-print-area)):not(#attendance-print-area):not(#attendance-print-area *) {
            display: none !important;
          }
          body.print-attendance *:has(#attendance-print-area) {
            display: block !important;
            padding: 0 !important;
            margin: 0 !important;
            max-width: none !important;
            width: 100% !important;
            box-shadow: none !important;
            background: transparent !important;
            border: none !important;
            overflow: visible !important;
          }
          body.print-attendance #attendance-print-area {
            display: block !important;
            position: static !important;
            width: 100% !important;
          }
          body.print-attendance #attendance-print-area * {
            visibility: visible !important;
          }

          body.print-attendance-overall *:not(:has(#attendance-overall-print-area)):not(#attendance-overall-print-area):not(#attendance-overall-print-area *) {
            display: none !important;
          }
          body.print-attendance-overall *:has(#attendance-overall-print-area) {
            display: block !important;
            padding: 0 !important;
            margin: 0 !important;
            max-width: none !important;
            width: 100% !important;
            box-shadow: none !important;
            background: transparent !important;
            border: none !important;
            overflow: visible !important;
          }
          body.print-attendance-overall #attendance-overall-print-area {
            display: block !important;
            position: static !important;
            width: 100% !important;
          }
          body.print-attendance-overall #attendance-overall-print-area * {
            visibility: visible !important;
          }

          .print-page-break { page-break-after: always; break-after: page; margin: 0 !important; }
          /* one employee per page — break before each card except the first */
          body.print-attendance .emp-card + .emp-card { page-break-before: always; break-before: page; }
          .emp-card { page-break-after: auto !important; break-after: auto !important; margin-top: 0 !important; }
          .overall-summary-print .summary-print-header {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .overall-summary-print .overall-summary-table-wrap {
            break-inside: auto;
            page-break-inside: auto;
          }
          .overall-summary-print .att-table thead {
            display: table-header-group;
          }
          .overall-summary-print .att-table tbody tr {
            break-inside: avoid;
            page-break-inside: avoid;
          }
          .overall-summary-print .att-table tr.summary-total-row {
            break-inside: avoid;
            page-break-inside: avoid;
            break-before: avoid;
            page-break-before: avoid;
          }
          .overall-summary-print .att-table th,
          .overall-summary-print .att-table td {
            padding: 2px 2px !important;
            font-size: 6pt !important;
            line-height: 1.15 !important;
            white-space: nowrap;
          }
          .overall-summary-print .att-table th { font-size: 5.5pt !important; padding: 1.5px 2px !important; }
          .overall-summary-print .att-table th.sl-law-col,
          .overall-summary-print .att-table td.sl-law-col {
            padding: 1px 1.5px !important;
            font-size: 5.5pt !important;
            max-width: 28px;
          }
          .overall-summary-print .emp-hdr { padding: 3px 10px !important; }
          .overall-summary-print .emp-hdr h2 { font-size: 10pt !important; }
          .overall-summary-print .summary-legend { padding: 1px 8px !important; font-size: 5.5pt !important; line-height: 1.2 !important; }
          .no-print { display: none !important; }
          /* preserve background colours */
          .emp-hdr, .emp-summary { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; color-adjust: exact !important; }
          /* employee card — natural height (do NOT use break-inside:avoid; it creates blank pages when tall) */
          .emp-card:not(.overall-summary-print) {
            display: flex !important;
            flex-direction: column !important;
            height: auto !important;
            min-height: 0 !important;
            max-height: none !important;
            box-shadow: none !important;
            border: 1px solid #d1d5db;
            margin-top: 0 !important;
            border-radius: 0 !important;
            overflow: visible !important;
          }
          .emp-card:not(.overall-summary-print) > .flex {
            overflow: visible !important;
            display: flex !important;
          }
          .emp-hdr { padding: 4px 10px !important; }
          .emp-hdr .company-name { font-size: 5.5pt !important; letter-spacing: 0.03em !important; margin-bottom: 0 !important; }
          .emp-hdr h2 { font-size: 11pt !important; line-height: 1.15 !important; }
          .emp-hdr .text-sm, .emp-hdr .text-base { font-size: 7pt !important; }
          .sum-card { padding: 3px 5px !important; }
          .sum-val { font-size: 10pt !important; line-height: 1.05 !important; }
          .sum-lbl { font-size: 5.5pt !important; letter-spacing: 0 !important; }
          /*
            Daily rows sized for ~31 days/page in portrait (~218mm) or short ranges in landscape (~150mm).
            Cap so short ranges stay compact instead of stretching/overflowing.
          */
          .emp-card:not(.overall-summary-print) .att-table-wrap {
            flex: 0 0 auto !important;
            display: block !important;
            min-height: 0 !important;
            height: auto !important;
            max-height: none !important;
            overflow: visible !important;
          }
          .emp-card:not(.overall-summary-print) .att-table {
            flex: none !important;
            height: auto !important;
            font-size: 7pt !important;
            table-layout: fixed !important;
            width: 100% !important;
            display: table !important;
          }
          .emp-card:not(.overall-summary-print) .att-table thead {
            display: table-header-group !important;
          }
          .emp-card:not(.overall-summary-print) .att-table tbody {
            display: table-row-group !important;
          }
          .emp-card:not(.overall-summary-print) .att-table tr {
            display: table-row !important;
          }
          .emp-card:not(.overall-summary-print) .att-table tbody tr {
            /* Portrait: pack ~31 days into ~230mm. Landscape: shorter page (~150mm). */
            height: min(
              ${printOrientation === 'landscape' ? '7mm' : '6.8mm'},
              calc(${printOrientation === 'landscape' ? '150mm' : '230mm'} / var(--day-rows, 31))
            ) !important;
            max-height: ${printOrientation === 'landscape' ? '7mm' : '6.8mm'} !important;
          }
          .emp-card:not(.overall-summary-print) .att-table th,
          .emp-card:not(.overall-summary-print) .att-table td {
            display: table-cell !important;
            padding: 2px 4px !important;
            line-height: 1.2 !important;
            vertical-align: middle !important;
          }
          .emp-card:not(.overall-summary-print) .att-table th {
            font-size: 6.5pt !important;
            padding: 2px 4px !important;
            height: 6mm !important;
          }
          .emp-card:not(.overall-summary-print) .att-table .status-badge {
            padding: 1px 3px !important;
            font-size: 6.5pt !important;
            border-radius: 2px !important;
            gap: 0 !important;
          }
          .emp-card:not(.overall-summary-print) .missing-banner {
            padding: 2px 8px !important;
            font-size: 6pt !important;
            line-height: 1.15 !important;
          }
          .inactive-notice {
            padding: 2px 8px !important;
            font-size: 6pt !important;
            line-height: 1.15 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .inactive-summary-note {
            padding: 2px 8px !important;
            font-size: 6pt !important;
            line-height: 1.15 !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .overall-summary-table-wrap {
            overflow: visible !important;
          }
          .att-table .badge-dot { display: none !important; }
          .att-table .ot-rate { display: none !important; }
          /* date + weekday on one line */
          .att-table .date-cell-inline { display: block !important; white-space: nowrap !important; line-height: 1.2 !important; }
          .att-table .date-day,
          .att-table .date-wd { display: inline !important; font-size: 7pt !important; line-height: 1.2 !important; }
          .att-table .date-wd { margin-left: 2px !important; }
          /* project / notes: 1 line in print to guarantee row height */
          .att-table .cell-project { overflow: hidden !important; display: -webkit-box !important; -webkit-line-clamp: 1 !important; -webkit-box-orient: vertical !important; }
          .att-table .cell-notes  { overflow: hidden !important; display: -webkit-box !important; -webkit-line-clamp: 1 !important; -webkit-box-orient: vertical !important; }
          /* absent highlight must still print */
          .att-table tr.row-absent { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          /* section banners */
          .missing-banner { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          /* make edit inputs invisible in print */
          .att-table input, .att-table select { -webkit-appearance: none; appearance: none; border: none !important; background: transparent !important; padding: 0 !important; font-size: inherit !important; color: inherit !important; outline: none !important; box-shadow: none !important; width: auto !important; }
          /* header signature column */
          .emp-hdr-sig { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; min-height: 12mm !important; width: 36mm !important; border: 1pt solid #94a3b8 !important; }
          .emp-hdr-sig span { color: #e2e8f0 !important; font-size: 8pt !important; }
        }
      `}</style>

      {/* Controls — hidden on print */}
      <div className="bg-white rounded-lg shadow mt-6 no-print">
        <div className="p-5 border-b">
          <h2 className="text-xl font-semibold mb-1">Attendance Report</h2>
          <p className="text-xs text-gray-400 mb-4">
            P = Present · W = Weekend · H = Holiday-Work · AWO = Absent (no excuse) · SL = Sick Leave · A = Absent (excused) · V = Vacation
          </p>

          {/* Template — the original hours+salary report, or status-only counts */}
          <div className="mb-4 p-3 rounded border border-gray-200 bg-gray-50">
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[260px] flex-1">
                <label className="block text-sm font-medium mb-1">Template</label>
                <select
                  value={template}
                  onChange={(e) => handleTemplateChange(e.target.value as AttendanceReportTemplate)}
                  className="w-full p-2 border rounded bg-white"
                >
                  {ATTENDANCE_REPORT_TEMPLATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2 pb-2">
                <span className="text-xs text-gray-500">
                  {ATTENDANCE_REPORT_TEMPLATE_OPTIONS.find((o) => o.value === template)?.hint}
                </span>
                {!templateIsDefault && (
                  <button
                    type="button"
                    onClick={handleTemplateReset}
                    className="text-xs underline text-blue-700 whitespace-nowrap"
                    title="Forget my choice for this department and use its default template"
                  >
                    Reset to default
                  </button>
                )}
              </div>
            </div>
            <p className="mt-1 text-xs text-gray-400">
              The template is remembered per department. Al Saqiya defaults to Attendance only.
            </p>
            {hasJoiningDates && (
              <div className="mt-2 pt-2 border-t border-gray-200">
                <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hidePreJoin}
                    onChange={(e) => handleHidePreJoinChange(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span>
                    Hide days before the joining date
                    <span className="text-xs text-gray-400">
                      {' '}— days before an employee joined are not counted as missing
                    </span>
                  </span>
                </label>
                <span className="ml-2 text-xs text-gray-400">
                  Remembered per department. {hidePreJoin ? 'On' : 'Off'}.
                </span>
              </div>
            )}
            {hasInactiveEmployees && (
              <div className="mt-2 pt-2 border-t border-gray-200">
                <label className="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideInactiveTail}
                    onChange={(e) => handleHideInactiveTailChange(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <span>
                    Hide days after an inactive employee&apos;s last recorded day
                    <span className="text-xs text-gray-400">
                      {' '}— an inactive employee is no longer submitted
                    </span>
                  </span>
                </label>
                <span className="ml-2 text-xs text-gray-400">
                  Remembered per department. {hideInactiveTail ? 'On' : 'Off'}.
                </span>
              </div>
            )}
          </div>

          {!filtersLoading && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">Department</label>
                <select
                  value={department}
                  onChange={(e) => { setDepartment(e.target.value); setSelectedEmployeeIds([]); }}
                  className="w-full p-2 border rounded"
                >
                  <option value={ALL}>All departments</option>
                  {departments.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
                </select>
              </div>
              <div ref={employeePickerRef} className="relative">
                <label className="block text-sm font-medium mb-1">Employee</label>
                <button
                  type="button"
                  onClick={() => setEmployeePickerOpen((o) => !o)}
                  className="w-full p-2 border rounded bg-white text-left flex items-center justify-between gap-2"
                  aria-expanded={employeePickerOpen}
                  aria-haspopup="listbox"
                >
                  <span className={selectedEmployeeIds.length === 0 ? 'text-gray-700' : 'text-gray-900'}>
                    {employeeFilterLabel}
                  </span>
                  <span className="text-gray-400 text-xs shrink-0">{employeePickerOpen ? '▲' : '▼'}</span>
                </button>
                {employeePickerOpen && (
                  <div
                    className="absolute z-20 mt-1 w-full max-h-64 overflow-y-auto rounded border border-gray-200 bg-white shadow-lg"
                    role="listbox"
                    aria-multiselectable="true"
                  >
                    <label className="flex items-center gap-2 px-3 py-2 border-b bg-gray-50 cursor-pointer hover:bg-gray-100 sticky top-0">
                      <input
                        type="checkbox"
                        checked={selectedEmployeeIds.length === 0}
                        onChange={() => setSelectedEmployeeIds([])}
                        className="rounded border-gray-300"
                      />
                      <span className="text-sm font-medium">All employees</span>
                    </label>
                    {employeesInDepartment.map((e) => {
                      const checked = selectedEmployeeIds.includes(e.employee_id);
                      return (
                        <label
                          key={e.employee_id}
                          className={`flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-blue-50 ${
                            checked ? 'bg-blue-50' : ''
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleEmployeeId(e.employee_id)}
                            className="rounded border-gray-300"
                          />
                          <span className="text-sm">
                            {e.name} ({e.employee_id}) — {e.department}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium mb-1">Payroll month</label>
              <input
                type="month"
                value={payrollYearMonth}
                onChange={(e) => handlePayrollMonthChange(e.target.value)}
                disabled={customRange}
                className="w-full p-2 border rounded disabled:bg-gray-50 disabled:text-gray-500"
              />
              {!customRange && payrollYearMonth && fromDate && toDate && (
                <p className="text-xs text-gray-400 mt-1">
                  {payrollMonthLabel(payrollYearMonth)}: {fromDate} → {toDate}
                </p>
              )}
            </div>
          </div>

          <div className="mb-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={customRange}
                onChange={(e) => handleCustomRangeToggle(e.target.checked)}
                className="rounded"
              />
              Custom date range
            </label>
          </div>

          {customRange && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-medium mb-1">From date</label>
                <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-full p-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm font-medium mb-1">To date</label>
                <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-full p-2 border rounded" />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button" onClick={handleGenerate} disabled={loading}
              className="bg-blue-600 text-white px-5 py-2 rounded hover:bg-blue-700 disabled:opacity-50 font-medium"
            >
              {loading ? 'Loading…' : 'Generate Report'}
            </button>
            <button
              type="button" onClick={handleDownloadCsv} disabled={!hasReport || loading}
              className="px-4 py-2 text-sm rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-40"
            >
              Download CSV
            </button>
            <div className="flex items-center gap-2 px-2 py-1 rounded border border-gray-200 bg-gray-50 text-sm">
              <span className="text-gray-600 font-medium whitespace-nowrap">Print layout</span>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="att-print-orientation"
                  checked={printOrientation === 'portrait'}
                  onChange={() => setPrintOrientation('portrait')}
                  className="accent-blue-600"
                />
                <span>Portrait</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="att-print-orientation"
                  checked={printOrientation === 'landscape'}
                  onChange={() => setPrintOrientation('landscape')}
                  className="accent-blue-600"
                />
                <span>Landscape</span>
              </label>
              <span className="hidden sm:inline text-xs text-gray-400 border-l border-gray-200 pl-2">
                {printOrientation === 'portrait'
                  ? 'Employees: ~30–31 days'
                  : 'Employees: shorter ranges'}
              </span>
            </div>
            <button
              type="button"
              disabled={!hasReport || loading}
              className="px-4 py-2 text-sm rounded border border-gray-300 bg-white hover:bg-gray-50 disabled:opacity-40"
              onClick={() => runAttendancePrint('employees', printOrientation)}
            >
              Print employees
            </button>
            <button
              type="button"
              disabled={!hasReport || loading}
              className="px-4 py-2 text-sm rounded border border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 disabled:opacity-40"
              onClick={() => runAttendancePrint('overall', 'landscape')}
              title="Print Overall Summary only (always landscape)"
            >
              Print Overall Summary
            </button>
            {hasReport && (
              <button
                type="button"
                onClick={() => setEditMode(m => !m)}
                className={`px-4 py-2 text-sm rounded border font-medium ${editMode ? 'bg-amber-100 border-amber-400 text-amber-800 hover:bg-amber-200' : 'border-gray-300 bg-white hover:bg-gray-50'}`}
              >
                {editMode ? 'Done Editing' : 'Edit Report'}
              </button>
            )}
            {editMode && (
              <button
                type="button"
                onClick={resetEdits}
                className="px-4 py-2 text-sm rounded border border-red-300 bg-white text-red-600 hover:bg-red-50"
              >
                Reset Changes
              </button>
            )}
            {hasReport && employeesWithIssues.length > 0 && (
              <button
                type="button"
                onClick={() => setOnlyIssues((v) => !v)}
                className={`px-4 py-2 text-sm rounded border font-medium ${
                  onlyIssues
                    ? 'bg-red-100 border-red-400 text-red-800 hover:bg-red-200'
                    : 'border-red-300 bg-white text-red-700 hover:bg-red-50'
                }`}
                title="Filter the report to employees with incomplete hours"
              >
                {onlyIssues
                  ? 'Show all employees'
                  : `Show only employees with issues (${employeesWithIssues.length})`}
              </button>
            )}
          </div>

          {editMode && hasReport && (
            <p className="mt-3 p-2 bg-amber-50 border border-amber-200 rounded text-xs text-amber-700">
              Editing mode — changes are local only and not saved to the database. Print or Download CSV to export with your edits.
            </p>
          )}
          {error && <p className="mt-3 text-red-500 text-sm">{error}</p>}
          {projectsWarning && !error && <p className="mt-3 text-amber-600 text-sm">{projectsWarning}</p>}

          {hasReport && employeesWithIssues.length > 0 && (
            <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded text-sm">
              <p className="font-semibold text-red-800">
                {employeesWithIssues.length} of {localReport.length} employee
                {localReport.length !== 1 ? 's' : ''} {employeesWithIssues.length !== 1 ? 'have' : 'has'} incomplete
                attendance ({totalIssueDays} issue{totalIssueDays !== 1 ? 's' : ''}).
              </p>
              <p className="text-xs text-red-700 mt-1">
                Fix these before printing for payroll, or re-submit the day from the attendance page.
                Days a supervisor already explained are shown in grey on the employee card.
              </p>
              <p className="text-xs text-red-700 mt-1">
                {employeesWithIssues.slice(0, 8).map((e) => e.employee.name).join(' · ')}
                {employeesWithIssues.length > 8 ? ` · +${employeesWithIssues.length - 8} more` : ''}
              </p>
            </div>
          )}

          <PayrollReportDeliveryPanel
            reportKind="attendance"
            hasReport={hasReport}
            disabled={loading}
            from={reportFrom || fromDate}
            to={reportTo || toDate}
            department={department === ALL ? null : department}
            employeeId={
              selectedEmployeeIds.length === 1
                ? selectedEmployeeIds[0]
                : selectedEmployeeIds.length > 1
                  ? selectedEmployeeIds.join(',')
                  : null
            }
            filterLabel={reportScopeLabel}
            onBuildAttendanceWhatsAppMessage={() =>
              buildAttendanceReportWhatsAppMessage({
                from: reportFrom || fromDate,
                to: reportTo || toDate,
                filterLabel: reportScopeLabel,
                employeeCount: localReport.length,
                grandTotalSalary: attendanceOnly ? 0 : grandTotals.totalSalary,
                issueCount: totalIssueDays,
                employeesWithIssues: employeesWithIssues.length,
                inactiveEmployeeNames: employeeSummaries
                  .filter((s) => s.inactiveNotice)
                  .map((s) => s.employee.name),
                template,
              })
            }
          />
        </div>
      </div>

      {/* Printable report area */}
      <div id="attendance-print-area">
        {renderedReport.map((empReport: AttendanceReportEmployeeReport) => {
          const deptTheme = getDeptTheme(empReport.employee.department);
          // Per-day data-quality issues (same rules as the submit guard).
          const employeeIssues = issuesByEmployee.get(empReport.employee.id) ?? [];
          const openIssues = employeeIssues.filter(
            (issue) => !getOverrideReason(issue.date ?? '', empReport.employee.department)
          );
          const explainedIssues = employeeIssues.filter((issue) =>
            getOverrideReason(issue.date ?? '', empReport.employee.department)
          );
          const issueCounts = countIssues(employeeIssues);
          const { present, absent, vacation, weekend, holidayWork, halfDayAm, halfDayPm, workedDays, totalHours, otNormal, otHoliday, otPublicHoliday, absentDays } = computeSummary(empReport.days);
          const recordedDays = empReport.days.length;
          const calFrom = reportFrom || fromDate;
          const calTo = reportTo || toDate;
          /** Days before the joining date are not expected attendance (see attendanceReportPreJoin.ts). */
          const expectedWindow = resolveExpectedWindow({
            calFrom,
            calTo,
            joiningDate: empReport.employee.joining_date,
            hidePreJoin,
            status: empReport.employee.status,
            lastRecordedDate: lastRecordedDay(empReport.days),
            hideInactiveTail,
          });
          const calendarDays = expectedWindow.days || recordedDays;
          const missingDates = missingDatesInWindow(empReport.days, expectedWindow);
          const preJoinDates = expectedWindow.preJoinDates;
          const inactiveDates = expectedWindow.inactiveDates;
          const inactiveNotice = resolveInactiveEmployeeNotice({
            status: empReport.employee.status,
            days: empReport.days,
            calFrom,
            calTo,
          });
          const joiningDateLabel = empReport.employee.joining_date
            ? formatDateShort(String(empReport.employee.joining_date).slice(0, 10))
            : '';
          const periodLabel = calFrom && calTo
            ? `${formatDateShort(expectedWindow.from)} – ${formatDateShort(calTo)}`
            : empReport.days.length > 0
              ? `${formatDateShort(empReport.days[0].date)} – ${formatDateShort(empReport.days[empReport.days.length - 1].date)}`
              : '';

          // AWO / SL / A breakdown
          const awoCount = absentDays.filter(d => d.status_code === 'AWO').length;
          const slCount  = absentDays.filter(d => d.status_code === 'SL').length;
          const aCount   = absentDays.filter(d => d.status_code === 'A').length;
          const absentSub = absent > 0
            ? [awoCount > 0 ? `AWO: ${awoCount}` : '', slCount > 0 ? `SL: ${slCount}` : '', aCount > 0 ? `A: ${aCount}` : ''].filter(Boolean).join(' · ')
            : undefined;

          // Salary calculation (only when salary is set). Attendance-only template never shows pay.
          const empSalary = empReport.employee.salary;
          let salarySummary: {
            monthDays: number;
            hourlyRate: number;
            baseSalary: number;
            otNormalAmount: number;
            otHolidayAmount: number;
            otPublicHolidayAmount: number;
            otAmount: number;
            awoDeduction: number;
            totalSalary: number;
          } | null = null;
          if (!attendanceOnly && empSalary != null && empSalary > 0 && calFrom) {
            const payroll = computePayrollFromDays(empReport.days, empSalary, calFrom);
            salarySummary = {
              monthDays: payroll.monthDays,
              hourlyRate: payroll.hourlyRate,
              baseSalary: payroll.baseSalary,
              otNormalAmount: payroll.otNormalAmount,
              otHolidayAmount: payroll.otHolidayAmount,
              otPublicHolidayAmount: payroll.otPublicHolidayAmount,
              otAmount: payroll.overtimeAmount,
              awoDeduction: payroll.awoDeductionAmount,
              totalSalary: payroll.totalSalary,
            };
          }

          // Dynamic column visibility — hide columns that are all empty for this employee (always show all in edit mode)
          const showDailySalary = salarySummary !== null;
          const showWorkHours = !attendanceOnly && (editMode || empReport.days.some(d => d.working_hours > 0));
          const showOtNormal = !attendanceOnly && (editMode || empReport.days.some(d => d.overtime.normal > 0));
          const showOtHoliday = !attendanceOnly && (editMode || empReport.days.some(d => d.overtime.holiday > 0));
          const showOtPublicHoliday = !attendanceOnly && (editMode || empReport.days.some(d => d.overtime.public_holiday > 0));
          const showProjects = editMode || empReport.days.some(d => d.projects && d.projects !== '—');
          const showNotes = editMode || empReport.days.some(d => d.notes && d.notes !== '—');



          return (
            <div
              key={empReport.employee.id}
              className="emp-card bg-white rounded-lg shadow mt-6 overflow-hidden"
            >
              {/* ── Employee Header: dark-left all info + white-right empty signature box ── */}
              <div className="flex items-stretch overflow-hidden">
                {/* Dark left — all text including period & supervisor label */}
                <div
                  className={`emp-hdr flex-1 bg-gradient-to-r ${deptTheme.gradient} text-white px-5 py-3`}
                  style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
                >
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="text-xl font-bold tracking-wide leading-tight">{empReport.employee.name}</h2>
                    <span className="company-name text-xs text-slate-400 uppercase tracking-widest font-medium shrink-0">
                      {deptTheme.company}
                    </span>
                  </div>
                  {/* Row 2: ID · Dept · salary · rate · OT · Total */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0 mt-1 text-sm text-slate-300">
                    <span className="font-mono bg-slate-600 px-2 py-0.5 rounded text-xs">{empReport.employee.id}</span>
                    <span>{empReport.employee.department}</span>
                    {issueCounts.total > 0 && (
                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                          openIssues.length > 0 ? 'bg-red-500 text-white' : 'bg-amber-400 text-slate-900'
                        }`}
                      >
                        {openIssues.length > 0
                          ? `${openIssues.length} issue${openIssues.length !== 1 ? 's' : ''}`
                          : `${explainedIssues.length} explained`}
                      </span>
                    )}
                    {!attendanceOnly && empReport.employee.salary != null && empReport.employee.salary > 0 && (
                      <>
                        <span className="text-slate-500">·</span>
                        <span>
                          <strong className="text-white">{empReport.employee.salary.toLocaleString('en-US')}</strong>/mo
                          {salarySummary && (
                            <>
                              <span className="font-mono text-slate-400 text-xs ml-1">@{salarySummary.hourlyRate.toFixed(2)}/h</span>
                              <span className="text-slate-300 text-xs ml-1">· 8hrs: <strong className="text-white">{Math.round(salarySummary.hourlyRate * 8).toLocaleString('en-US')}</strong></span>
                            </>
                          )}
                        </span>
                        {salarySummary && (
                          <>
                            {salarySummary.otNormalAmount > 0 && (
                              <span className="text-amber-300 text-xs">· OT +{Math.round(salarySummary.otNormalAmount).toLocaleString('en-US')}</span>
                            )}
                            {salarySummary.otHolidayAmount > 0 && (
                              <span className="text-amber-200 text-xs">· W.OT +{Math.round(salarySummary.otHolidayAmount).toLocaleString('en-US')}</span>
                            )}
                            {salarySummary.otPublicHolidayAmount > 0 && (
                              <span className="text-yellow-300 text-xs">· H.OT +{Math.round(salarySummary.otPublicHolidayAmount).toLocaleString('en-US')}</span>
                            )}
                            {salarySummary.awoDeduction > 0 && (
                              <span className="text-red-400 text-xs">· AWO −{Math.round(salarySummary.awoDeduction).toLocaleString('en-US')} <span className="text-red-500 opacity-70">({awoCount}d)</span></span>
                            )}
                            <span className="text-slate-400 text-xs">·</span>
                            <span className="font-bold text-white tabular-nums">
                              Total: {salarySummary.totalSalary.toLocaleString('en-US')}
                            </span>
                          </>
                        )}
                      </>
                    )}
                  </div>
                  {/* Row 3: period+days left, supervisor label flush-right before the white box */}
                  <div className="flex items-center justify-between mt-1.5 text-xs text-slate-400">
                    <span>
                      <span className="font-semibold text-slate-200">{periodLabel}</span>
                      <span className="ml-1.5">· {calendarDays} days</span>
                      {joiningDateLabel && hidePreJoin && preJoinDates.length > 0 && (
                        <span className="ml-1.5">· Joined {joiningDateLabel}</span>
                      )}
                    </span>
                    <span className="font-medium text-slate-300 uppercase tracking-wide whitespace-nowrap">
                      Supervisor / Engineer Signature →
                    </span>
                  </div>
                </div>
                {/* White right — empty signature box with border and watermark */}
                <div
                  className={`emp-hdr-sig w-48 shrink-0 border-2 ${deptTheme.border} bg-white flex items-center justify-center`}
                  style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
                >
                  <span className="text-2xl font-bold text-slate-200 select-none tracking-widest uppercase">
                    Signature
                  </span>
                </div>
              </div>

              {inactiveNotice.show && (
                <div
                  className="inactive-notice px-5 py-2 bg-amber-50 border-b border-amber-200 text-xs text-amber-800"
                  style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
                >
                  <span className="font-semibold">{INACTIVE_SUPERVISOR_NOTE}.</span>{' '}
                  <span>
                    Active {inactiveNotice.activeDays} day{inactiveNotice.activeDays !== 1 ? 's' : ''} this period
                    {inactiveNotice.lastRecordedDate
                      ? ` · last recorded ${formatDateShort(inactiveNotice.lastRecordedDate)}`
                      : ''}
                  </span>
                </div>
              )}

              {/* ── Summary Strip ── */}
              <div
                className="emp-summary border-b"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
              >
                <div className="grid grid-cols-8 divide-x divide-gray-100">
                  {(attendanceOnly
                    ? [
                        {
                          label: 'Attended',
                          value: present + holidayWork + halfDayAm + halfDayPm,
                          color: 'text-emerald-600',
                          sub: holidayWork > 0 ? `${present}P + ${holidayWork}H` : present > 0 ? `${present}P` : undefined,
                        },
                        { label: 'Half Day AM', value: halfDayAm, color: halfDayAm > 0 ? 'text-teal-600' : 'text-gray-300' },
                        { label: 'Half Day PM', value: halfDayPm, color: halfDayPm > 0 ? 'text-teal-600' : 'text-gray-300' },
                        { label: 'Weekend',     value: weekend,   color: weekend > 0   ? 'text-slate-600' : 'text-gray-300' },
                        { label: 'Vacation',    value: vacation,  color: vacation > 0  ? 'text-blue-600'  : 'text-gray-300' },
                        { label: 'Absent',      value: absent,    color: absent > 0    ? 'text-red-600'   : 'text-gray-300', sub: absentSub },
                        {
                          label: 'Not recorded',
                          value: missingDates.length,
                          color: missingDates.length > 0 ? 'text-amber-600' : 'text-gray-300',
                        },
                        { label: 'Days',        value: recordedDays, color: 'text-slate-700' },
                      ]
                    : [
                        {
                          label: 'Worked',
                          value: workedDays,
                          color: 'text-emerald-600',
                          sub: holidayWork > 0 ? `${present}P + ${holidayWork}H` : present > 0 ? `${present}P` : undefined,
                        },
                        { label: 'Weekend',    value: weekend,                  color: weekend > 0          ? 'text-slate-600'     : 'text-gray-300' },
                        { label: 'Vacation',   value: vacation,                 color: vacation > 0         ? 'text-blue-600'      : 'text-gray-300' },
                        { label: 'Absent',     value: absent,                   color: absent > 0           ? 'text-red-600'       : 'text-gray-300', sub: absentSub },
                        { label: 'Work Hrs',   value: `${totalHours}h`,         color: totalHours > 0       ? 'text-slate-700'     : 'text-gray-300' },
                        { label: 'OT ×1.25',  value: `${otNormal}h`,           color: otNormal > 0         ? deptTheme.accentText : 'text-gray-300' },
                        { label: 'W.OT ×1.5', value: `${otHoliday}h`,          color: otHoliday > 0        ? 'text-amber-500'     : 'text-gray-300' },
                        { label: 'P.H OT ×2', value: `${otPublicHoliday}h`,    color: otPublicHoliday > 0  ? 'text-rose-500'      : 'text-gray-300' },
                      ]
                  ).map(({ label, value, color, sub }) => (
                    <div key={label} className="sum-card p-3 text-center">
                      <div className={`sum-val text-2xl font-bold ${color}`}>{value}</div>
                      <div className="sum-lbl text-xs text-gray-400 mt-0.5 font-medium uppercase tracking-wide leading-tight">{label}</div>
                      {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
                    </div>
                  ))}
                </div>
              </div>

              {/* ── Data-quality banner: missing days + incomplete hours (merged) ── */}
              {(missingDates.length > 0 || openIssues.length > 0 || explainedIssues.length > 0 || preJoinDates.length > 0 || inactiveDates.length > 0 || inactiveNotice.show) && (() => {
                const rows = [
                  ...missingDates.map((d) => ({
                    key: `missing-${d}`,
                    cls: 'text-red-700',
                    text: `${formatDateShort(d)} · On ${formatWeekdayShort(d)} — no attendance record`,
                  })),
                  ...openIssues.map((issue, idx) => ({
                    key: `open-${issue.code}-${issue.date}-${idx}`,
                    cls: issue.severity === 'warning' ? 'text-amber-700' : 'text-red-700',
                    text: `${issue.date ? `${formatDateShort(issue.date)} · ` : ''}${issue.message}`,
                  })),
                  ...explainedIssues.map((issue, idx) => ({
                    key: `explained-${issue.code}-${issue.date}-${idx}`,
                    cls: 'text-slate-500',
                    text: `${issue.date ? `${formatDateShort(issue.date)} · ` : ''}${issue.message} — Override: ${getOverrideReason(issue.date ?? '', empReport.employee.department)}`,
                  })),
                ];
                // Keep both the screen card and the printed page bounded.
                const shown = rows.slice(0, 10);
                const hidden = rows.length - shown.length;
                // Pre-joining days are informational only — they never count as issues.
                const openCount = missingDates.length + openIssues.length;
                // One compact line for the whole pre-joining span (not one line per day).
                const preJoinLine =
                  preJoinDates.length > 0
                    ? `Joined ${joiningDateLabel} — ${preJoinDates.length} earlier day${
                        preJoinDates.length !== 1 ? 's' : ''
                      } (${formatDateShort(preJoinDates[0])} – ${formatDateShort(
                        preJoinDates[preJoinDates.length - 1]
                      )}) not counted`
                    : '';
                // Days after an inactive employee's last recorded day are not expected.
                const inactiveTail =
                  inactiveDates.length > 0
                    ? `${inactiveDates.length} later day${
                        inactiveDates.length !== 1 ? 's' : ''
                      } (${formatDateShort(inactiveDates[0])} – ${formatDateShort(
                        inactiveDates[inactiveDates.length - 1]
                      )}) not counted`
                    : '';
                const inactiveLine =
                  inactiveNotice.show
                    ? `${INACTIVE_SUPERVISOR_NOTE}${inactiveTail ? ` — ${inactiveTail}` : ''}`
                    : inactiveTail;

                return (
                  <div
                    className={`missing-banner px-5 py-2 border-b ${
                      openCount > 0 || explainedIssues.length > 0
                        ? 'bg-yellow-50 border-yellow-100'
                        : 'bg-slate-50 border-slate-100'
                    }`}
                  >
                    <div className="flex flex-wrap items-baseline gap-2">
                      {openCount > 0 || explainedIssues.length > 0 ? (
                        <span className="text-xs font-semibold text-yellow-700 uppercase tracking-wide shrink-0">
                          {openCount} issue{openCount !== 1 ? 's' : ''}
                          {explainedIssues.length > 0 ? ` · ${explainedIssues.length} explained` : ''}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-slate-500 uppercase tracking-wide shrink-0">
                          {preJoinDates.length > 0
                            ? 'Before joining date'
                            : inactiveNotice.show
                              ? 'Inactive employee'
                              : 'Not expected'}
                        </span>
                      )}
                      {openCount === 0 && explainedIssues.length > 0 && (
                        <span className="text-xs text-slate-500">
                          All gaps have a supervisor reason. Nothing to fix.
                        </span>
                      )}
                    </div>
                    <ul className="mt-1 space-y-0.5">
                      {shown.map((row) => (
                        <li key={row.key} className={`text-xs ${row.cls}`}>
                          {row.text}
                        </li>
                      ))}
                      {hidden > 0 && (
                        <li className="text-xs text-gray-500 italic">
                          +{hidden} more day{hidden !== 1 ? 's' : ''}
                        </li>
                      )}
                      {preJoinLine && (
                        <li className="text-xs text-slate-500 italic">{preJoinLine}</li>
                      )}
                      {inactiveLine && (
                        <li className="text-xs text-slate-500 italic">{inactiveLine}</li>
                      )}
                    </ul>
                  </div>
                );
              })()}


              {/* ── Daily Attendance Table ── */}
              <div
                className="att-table-wrap overflow-x-auto"
                style={{ '--day-rows': empReport.days.length } as React.CSSProperties}
              >
                <table className="att-table w-full text-sm border-collapse table-fixed">
                  <colgroup>
                    <col style={{ width: '72px' }} />
                    <col style={{ width: '62px' }} />
                    {showWorkHours        && <col style={{ width: '40px' }} />}
                    {showOtNormal         && <col style={{ width: '36px' }} />}
                    {showOtHoliday        && <col style={{ width: '40px' }} />}
                    {showOtPublicHoliday  && <col style={{ width: '40px' }} />}
                    {showDailySalary      && <col style={{ width: '60px' }} />}
                    {showProjects         && <col />}
                    {showNotes            && <col style={{ width: '150px' }} />}
                  </colgroup>
                  <thead>
                    <tr className="bg-gray-50 border-b text-xs text-gray-500 uppercase tracking-wide">
                      <th className="px-4 py-2.5 text-left font-semibold">Date</th>
                      <th className="px-3 py-2.5 text-center font-semibold">Status</th>
                      {showWorkHours && <th className="px-3 py-2.5 text-right font-semibold">Hrs</th>}
                      {showOtNormal && (
                        <th className="px-3 py-2.5 text-right font-semibold">
                          OT<span className="ot-rate block text-gray-400 font-normal normal-case tracking-normal">×1.25</span>
                        </th>
                      )}
                      {showOtHoliday && (
                        <th className="px-3 py-2.5 text-right font-semibold">
                          W.OT<span className="ot-rate block text-gray-400 font-normal normal-case tracking-normal">×1.5</span>
                        </th>
                      )}
                      {showOtPublicHoliday && (
                        <th className="px-3 py-2.5 text-right font-semibold">
                          H.OT<span className="ot-rate block text-gray-400 font-normal normal-case tracking-normal">×2.5</span>
                        </th>
                      )}
                      {showDailySalary && <th className="px-3 py-2.5 text-right font-semibold">Pay</th>}
                      {showProjects && <th className="px-3 py-2.5 text-left font-semibold">Project</th>}
                      {showNotes && <th className="px-3 py-2.5 text-left font-semibold">Notes</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {empReport.days.map((day) => {
                      const meta = getMeta(day.status_code);
                      const isAbsent = ABSENT_CODES.has(day.status_code);
                      const eid = empReport.employee.id;
                      return (
                        <tr key={day.date} className={`row-absent ${isAbsent ? meta.bg : 'hover:bg-gray-50'} transition-colors`}>
                          <td className="px-2 py-1 whitespace-nowrap">
                            <span className="date-cell-inline text-sm leading-tight">
                              <span className="date-day font-medium text-gray-700">
                                {formatDateShort(day.date)}
                              </span>
                              <span className="date-wd text-gray-400">
                                {' '}
                                {formatWeekdayShort(day.date)}
                              </span>
                            </span>
                            {editMode && (() => {
                              const st = saveStatus[`${eid}__${day.date}`];
                              if (st === 'saving') return <div className="text-xs text-amber-500 leading-tight">saving…</div>;
                              if (st === 'saved')  return <div className="text-xs text-emerald-600 leading-tight">saved ✓</div>;
                              if (st === 'error')  return <div className="text-xs text-red-500 leading-tight">save failed!</div>;
                              return null;
                            })()}
                          </td>
                          <td className="px-3 py-2 text-center">
                            {editMode ? (
                              <select
                                value={day.status_code}
                                onChange={e => {
                                  const val = e.target.value;
                                  const statusLabel: Record<string, string> = {
                                    P: 'Present', W: 'Weekend', H: 'Holiday-Work',
                                    HDAM: 'Half Day AM', HDPM: 'Half Day PM',
                                    AWO: 'Absence without excuse', SL: 'Sick Leave',
                                    A: 'Absence with excuse', V: 'vacation',
                                  };
                                  const typeLine = `Attendance type: ${statusLabel[val] ?? val}`;
                                  const prevNotes = day.notes ?? '';
                                  const nextNotes = /Attendance\s+type:\s*.+/i.test(prevNotes)
                                    ? prevNotes.replace(/Attendance\s+type:\s*.+?(?=\n|$)/i, typeLine)
                                    : prevNotes.trim()
                                      ? `${typeLine}\n${prevNotes}`
                                      : typeLine;
                                  const patched = {
                                    ...day,
                                    status_code: val,
                                    notes: nextNotes,
                                    // Leave days never carry overtime (see payrollCalculation.
                                    // bucketOvertimeHours) — zero it when the day becomes leave.
                                    ...(isLeaveStatusCode(val)
                                      ? { overtime: { normal: 0, holiday: 0, public_holiday: 0 } }
                                      : {}),
                                    ...(val === 'SL'
                                      ? { working_hours: day.working_hours > 0 ? day.working_hours : 8, projects: '—' }
                                      : {}),
                                  };
                                  updateDay(eid, day.date, () => patched);
                                  saveDay(eid, day.date, patched);
                                }}
                                className="text-xs border rounded px-1 py-0.5 w-full max-w-[72px]"
                              >
                                {['P','W','H','HDAM','HDPM','AWO','SL','A','V'].map(c => (
                                  <option key={c} value={c}>{c}</option>
                                ))}
                              </select>
                            ) : (
                              <span className="inline-flex flex-col items-center gap-0.5">
                                <span className={`status-badge inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold ${meta.bg} ${meta.color}`}>
                                  <span className={`badge-dot w-1.5 h-1.5 rounded-full ${meta.dot}`} />
                                  {day.status_code}
                                </span>
                                {day.status_code === 'SL' && day.sick_leave && (
                                  <span
                                    className={`text-[9px] font-semibold leading-none ${
                                      day.sick_leave.tier === 'full'
                                        ? 'text-emerald-600'
                                        : day.sick_leave.tier === 'half'
                                          ? 'text-amber-600'
                                          : 'text-red-600'
                                    }`}
                                    title={`SL day ${day.sick_leave.ordinal} of ${day.sick_leave.year} — ${day.sick_leave.tier} pay`}
                                  >
                                    {day.sick_leave.paid_hours}h
                                  </span>
                                )}
                              </span>
                            )}
                            {/* Stored OT on a leave day is not paid — flag it and let admins clear it. */}
                            {day.ignored_overtime ? (
                              editMode ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const patched: AttendanceReportDay = {
                                      ...day,
                                      overtime: { normal: 0, holiday: 0, public_holiday: 0 },
                                      ignored_overtime: null,
                                    };
                                    updateDay(eid, day.date, () => patched);
                                    void saveDay(eid, day.date, patched);
                                  }}
                                  className="block mx-auto text-[9px] font-semibold leading-none text-red-600 underline"
                                  title={`${day.ignored_overtime}h overtime is stored on this leave day but is not paid. Click to remove it.`}
                                >
                                  OT {day.ignored_overtime}h — clear
                                </button>
                              ) : (
                                <span
                                  className="block mx-auto text-[9px] font-semibold leading-none text-red-600"
                                  title={`${day.ignored_overtime}h overtime is stored on this leave day but is not paid.`}
                                >
                                  OT {day.ignored_overtime}h ignored
                                </span>
                              )
                            ) : null}
                          </td>
                          {showWorkHours && (
                            <td className="px-3 py-2 text-right tabular-nums text-gray-600">
                              {editMode && day.status_code !== 'SL' ? (
                                <input
                                  type="number" min="0" step="0.5"
                                  value={day.working_hours}
                                  onChange={e => updateDay(eid, day.date, d => ({ ...d, working_hours: parseFloat(e.target.value) || 0 }))}
                                  onBlur={e => saveDay(eid, day.date, { ...day, working_hours: parseFloat(e.target.value) || 0 })}
                                  className="w-14 text-right border rounded px-1 py-0.5 text-xs"
                                />
                              ) : (
                                day.working_hours > 0
                                  ? day.working_hours
                                  : day.status_code === 'SL'
                                    ? <span className="text-red-500" title="Unpaid sick leave (day 46+)">0</span>
                                    : <span className="text-gray-300">—</span>
                              )}
                            </td>
                          )}
                          {showOtNormal && (
                            <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                              {editMode && !isLeaveStatusCode(day.status_code) ? (
                                <input
                                  type="number" min="0" step="0.5"
                                  value={day.overtime.normal}
                                  onChange={e => updateDay(eid, day.date, d => ({ ...d, overtime: { ...d.overtime, normal: parseFloat(e.target.value) || 0 } }))}
                                  onBlur={e => saveDay(eid, day.date, { ...day, overtime: { ...day.overtime, normal: parseFloat(e.target.value) || 0 } })}
                                  className="w-14 text-right border rounded px-1 py-0.5 text-xs"
                                />
                              ) : (
                                day.overtime.normal > 0 ? day.overtime.normal : <span className="text-gray-300">—</span>
                              )}
                            </td>
                          )}
                          {showOtHoliday && (
                            <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                              {editMode && !isLeaveStatusCode(day.status_code) ? (
                                <input
                                  type="number" min="0" step="0.5"
                                  value={day.overtime.holiday}
                                  onChange={e => updateDay(eid, day.date, d => ({ ...d, overtime: { ...d.overtime, holiday: parseFloat(e.target.value) || 0 } }))}
                                  onBlur={e => saveDay(eid, day.date, { ...day, overtime: { ...day.overtime, holiday: parseFloat(e.target.value) || 0 } })}
                                  className="w-14 text-right border rounded px-1 py-0.5 text-xs"
                                />
                              ) : (
                                day.overtime.holiday > 0 ? day.overtime.holiday : <span className="text-gray-300">—</span>
                              )}
                            </td>
                          )}
                          {showOtPublicHoliday && (
                            <td className="px-3 py-2 text-right tabular-nums text-gray-500">
                              {editMode && !isLeaveStatusCode(day.status_code) ? (
                                <input
                                  type="number" min="0" step="0.5"
                                  value={day.overtime.public_holiday}
                                  onChange={e => updateDay(eid, day.date, d => ({ ...d, overtime: { ...d.overtime, public_holiday: parseFloat(e.target.value) || 0 } }))}
                                  onBlur={e => saveDay(eid, day.date, { ...day, overtime: { ...day.overtime, public_holiday: parseFloat(e.target.value) || 0 } })}
                                  className="w-14 text-right border rounded px-1 py-0.5 text-xs"
                                />
                              ) : (
                                day.overtime.public_holiday > 0 ? day.overtime.public_holiday : <span className="text-gray-300">—</span>
                              )}
                            </td>
                          )}
                          {showDailySalary && (() => {
                            const hr = salarySummary!.hourlyRate;
                            // SL/A count in base pay (hours × rate). AWO is an unpaid day (0h → no
                            // pay for that day); its flat 1-day penalty is deducted in the header
                            // (AWO −…) and Overall Summary Deduction column, not on the day row.
                            const dayPay = Math.round(
                              day.working_hours * hr +
                              day.overtime.normal * 1.25 * hr +
                              day.overtime.holiday * 1.5 * hr +
                              day.overtime.public_holiday * 2.5 * hr
                            );
                            return (
                              <td className="px-3 py-2 text-right tabular-nums text-xs font-medium">
                                {dayPay === 0
                                  ? <span className="text-gray-300">—</span>
                                  : dayPay < 0
                                    ? <span className="text-red-500">−{Math.abs(dayPay).toLocaleString('en-US')}</span>
                                    : <span className="text-slate-600">{dayPay.toLocaleString('en-US')}</span>}
                              </td>
                            );
                          })()}
                          {showProjects && (
                            <td className="px-3 py-2 text-gray-600 text-xs">
                              {editMode ? (
                                <input
                                  type="text"
                                  value={day.projects === '—' ? '' : day.projects}
                                  onChange={e => updateDay(eid, day.date, d => ({ ...d, projects: e.target.value || '—' }))}
                                  className="w-full border rounded px-1 py-0.5 text-xs"
                                  placeholder="Project info"
                                />
                              ) : (
                                day.projects && day.projects !== '—'
                                  ? <span className={`cell-project line-clamp-2${day.status_code === 'SL' ? ' text-orange-800' : ''}`}>{day.projects}</span>
                                  : <span className="text-gray-300">—</span>
                              )}
                            </td>
                          )}
                          {showNotes && (
                            <td className="px-3 py-2 text-gray-500 italic text-xs">
                              {editMode ? (
                                <input
                                  type="text"
                                  value={day.notes ?? ''}
                                  onChange={e => updateDay(eid, day.date, d => ({ ...d, notes: e.target.value || null }))}
                                  onBlur={e => saveDay(eid, day.date, { ...day, notes: e.target.value || null })}
                                  className="w-full border rounded px-1 py-0.5 text-xs not-italic"
                                  placeholder="Notes"
                                />
                              ) : (
                                day.notes && day.notes !== '—'
                                  ? <span className="cell-notes line-clamp-1 not-italic">{day.notes}</span>
                                  : <span className="not-italic text-gray-300">—</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

            </div>
          );
        })}
      </div>

        {/* ── Overall Summary (print separately — landscape) ── */}
        {hasReport && (
          <div
            id="attendance-overall-print-area"
            className="emp-card overall-summary-print bg-white rounded-lg shadow mt-6 overflow-hidden"
          >
            <div className="summary-print-header">
            <div
              className="emp-hdr bg-gradient-to-r from-indigo-900 to-indigo-800 text-white px-6 py-4"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                <div>
                  <h2 className="text-xl font-bold tracking-wide leading-tight">Overall Summary</h2>
                  <div className="text-indigo-200 text-sm mt-1">
                    {department !== ALL ? department : 'All Departments'} · {localReport.length} employee{localReport.length !== 1 ? 's' : ''}
                  </div>
                </div>
                <div className="text-right text-indigo-200 text-sm">
                  <div className="text-white font-semibold text-base">{summaryPeriodLabel}</div>
                  <div>{summaryCalendarDays} calendar days</div>
                </div>
              </div>
            </div>

            {/* Period stats strip */}
            <div
              className="emp-summary border-b"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
            >
              <div className="grid grid-cols-5 divide-x divide-gray-100">
                {[
                  { label: 'Calendar Days',  value: summaryCalendarDays,                         color: 'text-slate-700' },
                  { label: 'Weekend Days',   value: summaryPeriodWeekends,                        color: 'text-slate-500', hint: summaryWeekendLabel },
                  { label: 'Work Days',      value: summaryCalendarDays - summaryPeriodWeekends,  color: 'text-emerald-600' },
                  { label: 'Employees',      value: localReport.length,                                color: 'text-indigo-600' },
                  {
                    label: 'Employees with issues',
                    value: employeesWithIssues.length,
                    color: employeesWithIssues.length > 0 ? 'text-red-600' : 'text-emerald-600',
                    hint: employeesWithIssues.length > 0 ? `${totalIssueDays} day(s)` : 'All complete',
                  },
                ].map(({ label, value, color, hint }) => (
                  <div key={label} className="sum-card p-3 text-center">
                    <div className={`sum-val text-2xl font-bold ${color}`}>{value}</div>
                    <div className="sum-lbl text-xs text-gray-400 mt-0.5 font-medium uppercase tracking-wide leading-tight">{label}</div>
                    {hint ? (
                      <div className="text-[10px] text-gray-400 mt-0.5 normal-case tracking-normal">{hint}</div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            {/* Abbreviation legend */}
            <div
              className="summary-legend px-5 py-2 bg-gray-50 border-b flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-gray-500"
              style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
            >
              {(attendanceOnly
                ? [
                    ['P', 'Present'], ['HD AM', 'Half Day (morning)'], ['HD PM', 'Half Day (afternoon)'],
                    ['H', 'Holiday-Work'], ['W', 'Weekend'], ['V', 'Vacation'],
                    ['AWO', 'Absent – no excuse'], ['SL', 'Sick Leave'], ['A', 'Absent – excused'],
                    ['Attended', 'Days on site (incl. half days)'], ['Not recorded', 'No attendance record'],
                  ]
                : [
                    ['P', 'Present'], ['H', 'Holiday-Work'], ['W', 'Weekend'], ['V', 'Vacation'],
                    ['AWO', 'Absent – no excuse'], ['SL', 'Sick Leave (period)'], ['A', 'Absent – excused'],
                    ['SL YTD', 'Sick days since Jan 1'],
                    ['SL Full', '8h paid (days 1–15)'], ['SL Half', '4h paid (days 16–45)'], ['SL Unpaid', '0h (day 46+)'],
                    ['OT', '×1.25 normal'], ['W.OT', '×1.5 weekend'], ['H.OT', '×2.5 public holiday'],
                  ]
              ).map(([code, desc]) => (
                <span key={code}>
                  <span className="font-semibold text-gray-700">{code}</span>
                  <span className="text-gray-400 ml-1">= {desc}</span>
                </span>
              ))}
            </div>
            </div>

            {/* Per-employee summary table — standard template (hours + salary) */}
            {!attendanceOnly && (
            <div className="overall-summary-table-wrap overflow-x-auto">
              <table className="att-table w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b text-xs text-gray-500 uppercase tracking-wide">
                    <th className="px-4 py-2.5 text-left font-semibold">Employee</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-red-600" title="Days with missing or non-standard hours (submit guard rules)">Issues</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-emerald-700">Worked</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-emerald-600">P</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-amber-600">H</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-slate-500">W</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-blue-600">V</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-red-600">AWO</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-orange-600">SL</th>
                    <th className="sl-law-col px-2 py-2.5 text-center font-semibold text-orange-700" title="Sick leave days used since Jan 1 (calendar year)">SL YTD</th>
                    <th className="sl-law-col px-2 py-2.5 text-center font-semibold text-emerald-700" title="Full pay 8h (days 1–15 this year)">Full</th>
                    <th className="sl-law-col px-2 py-2.5 text-center font-semibold text-amber-700" title="Half pay 4h (days 16–45 this year)">Half</th>
                    <th className="sl-law-col px-2 py-2.5 text-center font-semibold text-red-700" title="Unpaid 0h (day 46+ this year)">Unpaid</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-purple-600">A</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Work Hrs</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-amber-600">OT ×1.25</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-amber-600">W.OT ×1.5</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-amber-600">H.OT ×2.5</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-red-600">Deduction</th>
                    <th className="px-3 py-2.5 text-right font-semibold text-indigo-700">Total Salary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {employeeSummaries.map((s) => (
                    <tr key={s.employee.id} className="hover:bg-gray-50">
                      <td className="px-4 py-2">
                        <div className="font-medium text-gray-800">
                          {s.employee.name}
                          {s.inactiveNotice && (
                            <span className="ml-1.5 inline-block align-middle text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400 font-mono">{s.employee.id} · {s.employee.department}</div>
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {(() => {
                          const n = issuesByEmployee.get(s.employee.id)?.length ?? 0;
                          return n > 0
                            ? <span className="font-bold text-red-600">{n}</span>
                            : <span className="text-gray-300">—</span>;
                        })()}
                      </td>
                      <td className="px-3 py-2 text-center font-bold text-emerald-700">{s.workedDays}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-emerald-600">{s.present      || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-amber-600">{s.holidayWork    || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-slate-500">{s.weekend        || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-blue-600">{s.vacation        || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-red-600">{s.awo              || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-orange-600">{s.sl            || <span className="text-gray-300">—</span>}</td>
                      <td className="sl-law-col px-2 py-2 text-center tabular-nums text-orange-700">
                        {s.slYtdTotal > 0
                          ? (s.slYtd.length > 1
                              ? (
                                <span className="inline-flex flex-col leading-tight">
                                  {s.slYtd.map((y) => (
                                    <span key={y.year}>{y.daysUsed} <span className="text-[9px] text-gray-400">({y.year})</span></span>
                                  ))}
                                </span>
                              )
                              : s.slYtdTotal)
                          : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="sl-law-col px-2 py-2 text-center tabular-nums text-emerald-700">{s.slFull || <span className="text-gray-300">—</span>}</td>
                      <td className="sl-law-col px-2 py-2 text-center tabular-nums text-amber-700">{s.slHalf || <span className="text-gray-300">—</span>}</td>
                      <td className="sl-law-col px-2 py-2 text-center tabular-nums text-red-700">{s.slUnpaid || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-purple-600">{s.a             || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-gray-700">
                        {s.totalHours > 0 ? `${s.totalHours}h` : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-amber-600">
                        {s.otNormal > 0 ? <span className="font-medium">{s.otNormal}h</span> : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-amber-600">
                        {s.otHoliday > 0 ? <span className="font-medium">{s.otHoliday}h</span> : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-amber-600">
                        {s.otPublicHoliday > 0 ? <span className="font-medium">{s.otPublicHoliday}h</span> : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-red-600">
                        {s.awoDeductionAmt > 0
                          ? <>−{Math.round(s.awoDeductionAmt).toLocaleString('en-US')}</>
                          : <span className="text-gray-300">—</span>}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-indigo-700">
                        {s.totalSalary != null
                          ? s.totalSalary.toLocaleString('en-US')
                          : <span className="text-gray-300">—</span>}
                      </td>
                    </tr>
                  ))}
                  <tr className="summary-total-row footer-bar bg-slate-50 border-t-2 border-slate-200 font-semibold text-slate-700 text-sm">
                    <td className="px-4 py-2.5">TOTAL — {localReport.length} employee{localReport.length !== 1 ? 's' : ''}</td>
                    <td className="px-3 py-2.5 text-center text-red-600">
                      {totalIssueDays > 0 ? totalIssueDays : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{grandTotals.workedDays}</td>
                    <td className="px-3 py-2.5 text-center text-emerald-600">{grandTotals.present      || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-amber-600">{grandTotals.holidayWork    || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-slate-500">{grandTotals.weekend        || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-blue-600">{grandTotals.vacation        || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-red-600">{grandTotals.awo              || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-orange-600">{grandTotals.sl            || '—'}</td>
                    <td className="sl-law-col px-2 py-2.5 text-center text-orange-700">{grandTotals.slYtdTotal || '—'}</td>
                    <td className="sl-law-col px-2 py-2.5 text-center text-emerald-700">{grandTotals.slFull || '—'}</td>
                    <td className="sl-law-col px-2 py-2.5 text-center text-amber-700">{grandTotals.slHalf || '—'}</td>
                    <td className="sl-law-col px-2 py-2.5 text-center text-red-700">{grandTotals.slUnpaid || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-purple-600">{grandTotals.a             || '—'}</td>
                    <td className="px-3 py-2.5 text-right">{grandTotals.totalHours > 0 ? `${grandTotals.totalHours}h` : '—'}</td>
                    <td className="px-3 py-2.5 text-right text-amber-600">
                      {grandTotals.otNormal > 0 ? `${grandTotals.otNormal}h` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right text-amber-600">
                      {grandTotals.otHoliday > 0 ? `${grandTotals.otHoliday}h` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right text-amber-600">
                      {grandTotals.otPublicHoliday > 0 ? `${grandTotals.otPublicHoliday}h` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right text-red-600">
                      {grandTotals.awoDeductionAmt > 0 ? <>−{Math.round(grandTotals.awoDeductionAmt).toLocaleString('en-US')}</> : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right text-indigo-700">
                      {grandTotals.totalSalary > 0 ? grandTotals.totalSalary.toLocaleString('en-US') : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            )}

            {/* Per-employee summary table — attendance-only template (no hours / salary) */}
            {attendanceOnly && (
            <div className="overall-summary-table-wrap overflow-x-auto attendance-only-table">
              <table className="att-table w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-b text-xs text-gray-500 uppercase tracking-wide">
                    <th className="px-4 py-2.5 text-left font-semibold">Employee</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-red-600" title="Days missing an absence reason">Issues</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-emerald-700">Attended</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-emerald-600">P</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-teal-600">HD AM</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-teal-600">HD PM</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-amber-600">H</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-slate-500">W</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-blue-600">V</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-red-600">AWO</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-orange-600">SL</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-purple-600">A</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-slate-500">Recorded</th>
                    <th className="px-3 py-2.5 text-center font-semibold text-amber-700">Not&nbsp;recorded</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {employeeSummaries.map((s) => (
                    <tr key={s.employee.id} className="hover:bg-gray-50">
                      <td className="px-4 py-2">
                        <div className="font-medium text-gray-800">
                          {s.employee.name}
                          {s.inactiveNotice && (
                            <span className="ml-1.5 inline-block align-middle text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                              Inactive
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-400 font-mono">{s.employee.id} · {s.employee.department}</div>
                      </td>
                      <td className="px-3 py-2 text-center tabular-nums">
                        {(() => {
                          const n = issuesByEmployee.get(s.employee.id)?.length ?? 0;
                          return n > 0
                            ? <span className="font-bold text-red-600">{n}</span>
                            : <span className="text-gray-300">—</span>;
                        })()}
                      </td>
                      <td className="px-3 py-2 text-center font-bold text-emerald-700">{s.attendedDays}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-emerald-600">{s.present || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-teal-600">{s.halfDayAm || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-teal-600">{s.halfDayPm || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-amber-600">{s.holidayWork || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-slate-500">{s.weekend || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-blue-600">{s.vacation || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-red-600">{s.awo || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-orange-600">{s.sl || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-purple-600">{s.a || <span className="text-gray-300">—</span>}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-gray-600">{s.recordedDays}</td>
                      <td className="px-3 py-2 text-center tabular-nums text-amber-700">
                        {s.missingDays > 0
                          ? <span className="font-semibold">{s.missingDays}</span>
                          : <span className="text-gray-300">—</span>}
                      </td>
                    </tr>
                  ))}
                  <tr className="summary-total-row footer-bar bg-slate-50 border-t-2 border-slate-200 font-semibold text-slate-700 text-sm">
                    <td className="px-4 py-2.5">TOTAL — {localReport.length} employee{localReport.length !== 1 ? 's' : ''}</td>
                    <td className="px-3 py-2.5 text-center text-red-600">
                      {totalIssueDays > 0 ? totalIssueDays : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{grandTotals.attendedDays}</td>
                    <td className="px-3 py-2.5 text-center text-emerald-600">{grandTotals.present || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-teal-600">{grandTotals.halfDayAm || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-teal-600">{grandTotals.halfDayPm || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-amber-600">{grandTotals.holidayWork || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-slate-500">{grandTotals.weekend || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-blue-600">{grandTotals.vacation || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-red-600">{grandTotals.awo || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-orange-600">{grandTotals.sl || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-purple-600">{grandTotals.a || '—'}</td>
                    <td className="px-3 py-2.5 text-center text-gray-600">
                      {employeeSummaries.reduce((n, s) => n + s.recordedDays, 0)}
                    </td>
                    <td className="px-3 py-2.5 text-center text-amber-700">
                      {grandTotals.missingDays > 0 ? grandTotals.missingDays : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            )}

            {/* Inactive employees flagged by the supervisor (vacation / possible resignation) */}
            {(() => {
              const inactiveSummaries = employeeSummaries.filter((s) => s.inactiveNotice);
              if (inactiveSummaries.length === 0) return null;
              return (
                <div
                  className="inactive-summary-note px-5 py-2.5 bg-amber-50 border-t border-amber-200 text-xs text-amber-800"
                  style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
                >
                  <div>
                    <span className="font-semibold">Inactive employees:</span>{' '}
                    {inactiveSummaries.map((s, i) => (
                      <span key={s.employee.id}>
                        {i > 0 ? ' · ' : ''}
                        {s.employee.name} ({s.employee.id}) — active {s.inactiveActiveDays} day
                        {s.inactiveActiveDays !== 1 ? 's' : ''}
                        {s.inactiveLastDate ? `, last ${formatDateShort(s.inactiveLastDate)}` : ''}
                      </span>
                    ))}
                  </div>
                  <div className="mt-0.5 text-amber-700">{INACTIVE_SUPERVISOR_NOTE}.</div>
                </div>
              );
            })()}
          </div>
        )}

      {!loading && localReport.length === 0 && !error && fromDate && toDate && (
        <p className="mt-6 p-4 text-center text-gray-500 no-print">
          No attendance data for the selected date range.
        </p>
      )}
    </>
  );
}
