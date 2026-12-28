'use client';

import { useCallback, useMemo, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { useOfficeEmployeesRealtime, type OfficeEmployeeRow } from '../hooks/useOfficeEmployeesRealtime';
import { createSupabbaseFrontendClient } from '@/lib/supabase';
import { formatPeriodLabel } from '@/lib/payrollPeriod';
import {
  buildOfficeOverallSummaryPdf,
  buildOfficeOverallSummaryWhatsAppMessage,
  computeOfficeOverallGrandTotals,
  computeOfficeOverallSummaries,
  type OfficeOverallSummaryRow,
  type OfficeReportDayEntry as DayEntry,
  type OfficeReportResult as ReportResult,
} from '@/lib/officeAttendanceReport';
import { PayrollReportDeliveryPanel } from './reports/PayrollReportDeliveryPanel';

function formatDateTime(value: string | null) {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleString();
  } catch {
    return value;
  }
}

function formatTime(value: string | null) {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return value;
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return value;
  }
}

function toLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function getMonthStart(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}
function getMonthEnd(d: Date): string {
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
  return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
}
function getMonthRange(monthOffset: number): { start: string; end: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0);
  return { start: toLocalIsoDate(first), end: toLocalIsoDate(last) };
}
function getLastNDaysRange(days: number): { start: string; end: string } {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - Math.max(0, days - 1));
  return { start: toLocalIsoDate(start), end: toLocalIsoDate(end) };
}
function formatDayHeader(date: string): { weekday: string; day: string; full: string } {
  try {
    const d = new Date(`${date}T00:00:00`);
    if (Number.isNaN(d.getTime())) return { weekday: '', day: date.slice(8, 10), full: date };
    return {
      weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
      day: date.slice(8, 10),
      full: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
    };
  } catch {
    return { weekday: '', day: date.slice(8, 10), full: date };
  }
}
function getDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function getUaeTodayIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dubai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(new Date())
    .reduce<Record<string, string>>((acc, p) => {
      if (p.type !== 'literal') acc[p.type] = p.value;
      return acc;
    }, {});
  return `${parts.year ?? '1970'}-${parts.month ?? '01'}-${parts.day ?? '01'}`;
}

function getDatesInRange(start: string, end: string): string[] {
  const out: string[] = [];
  if (!start || !end) return out;
  const d = new Date(`${start}T00:00:00.000Z`);
  const e = new Date(`${end}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || Number.isNaN(e.getTime())) return out;
  while (d <= e) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

function formatTimeShort(value: string | null): string {
  if (!value) return '—';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  } catch {
    return '—';
  }
}

function toHHMM(value: string | null): string {
  if (!value) return '';
  try {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}
type PunchRow = {
  employeeId: string;
  employee_code: string;
  name: string;
  department: string;
  datetime: string;
  type: 'checkin' | 'checkout';
};

const OFFICE_EMPLOYEE_DEPARTMENTS = ['Bait Alshaar', 'Al Saqia', 'Office'] as const;

const DAYS_PER_PDF_PAGE = 15;

function downloadReportAsPDF(
  rows: ReportResult[],
  dates: string[],
  start: string,
  end: string,
  grandTotal: number
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const margin = 10;

  const title = `Monthly report ${start} to ${end}`;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(31, 41, 55);
  doc.text(title, margin, 10);
  doc.setFont('helvetica', 'normal');

  const dateChunks: string[][] = [];
  for (let i = 0; i < dates.length; i += DAYS_PER_PDF_PAGE) {
    dateChunks.push(dates.slice(i, i + DAYS_PER_PDF_PAGE));
  }
  if (dateChunks.length === 0) dateChunks.push([]);

  function buildTable(chunk: string[]) {
    const head = [
      'Employee',
      'Code',
      'Dept',
      ...chunk.map((d) => d.slice(8, 10)),
      'Reg (h)',
    ];
    const body = rows.map((r) => [
      r.employee.name,
      r.employee.employee_code || '—',
      r.employee.department || '—',
      ...chunk.map((date) => {
        const day = r.daily[date];
        if (!day) return '—';
        const inStr = formatTimeShort(day.checkIn);
        const outStr = formatTimeShort(day.checkOut);
        return `In:  ${inStr}\nOut: ${outStr}`;
      }),
      String(r.monthlyTotal.toFixed(1)),
    ]);
    return { head, body };
  }

  const dateColWidth = 14;

  for (let p = 0; p < dateChunks.length; p++) {
    if (p > 0) {
      doc.addPage('a4', 'l');
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(31, 41, 55);
      doc.text(title, margin, 10);
      doc.setFont('helvetica', 'normal');
    }

    const chunk = dateChunks[p];
    const { head, body } = buildTable(chunk);
    const dateColumnStyles: Record<number, { cellWidth: number }> = {};
    for (let i = 3; i < head.length - 1; i++) dateColumnStyles[i] = { cellWidth: dateColWidth };

    autoTable(doc, {
      head: [head],
      body,
      startY: 14,
      margin: { left: margin, right: margin },
      styles: { fontSize: 6, textColor: [31, 41, 55], cellPadding: 1 },
      headStyles: {
        fillColor: [55, 65, 81],
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 6,
        cellPadding: 1,
      },
      alternateRowStyles: { fillColor: [249, 250, 251] },
      columnStyles: {
        0: { cellWidth: 24 },
        1: { cellWidth: 14 },
        2: { cellWidth: 16 },
        ...dateColumnStyles,
        [head.length - 1]: { cellWidth: 12 },
      },
    });

    const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable?.finalY ?? 18;
    if (p === dateChunks.length - 1) {
      doc.setFontSize(10);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(31, 41, 55);
      doc.text(`Grand total: ${grandTotal.toFixed(2)} hours`, margin, finalY + 8);
    }
  }

  doc.save(`monthly-report-${start}-${end}.pdf`);
}

function downloadReportAsExcel(
  rows: ReportResult[],
  dates: string[],
  start: string,
  end: string,
  grandTotal: number
) {
  const headerRow = [
    'Employee',
    'Employee ID',
    'Department',
    ...dates.map((d) => d.slice(8, 10)),
    'Regular (h)',
  ];
  const dataRows = rows.map((r) => [
    r.employee.name,
    r.employee.employee_code || '',
    r.employee.department || '—',
    ...dates.map((date) => {
      const day = r.daily[date];
      return day
        ? `${formatTimeShort(day.checkIn)}–${formatTimeShort(day.checkOut)}`
        : '—';
    }),
    r.monthlyTotal.toFixed(1),
  ]);
  const footerRow = [
    '',
    '',
    'Grand total',
    ...dates.map(() => ''),
    grandTotal.toFixed(2),
  ];
  const aoa = [headerRow, ...dataRows, footerRow];

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const colWidths = [
    { wch: 24 },
    { wch: 14 },
    { wch: 18 },
    ...dates.map(() => ({ wch: 12 })),
    { wch: 10 },
  ];
  ws['!cols'] = colWidths;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Monthly report');
  XLSX.writeFile(wb, `monthly-report-${start}-${end}.xlsx`);
}

function downloadOverallSummaryAsPDF(
  summaries: OfficeOverallSummaryRow[],
  start: string,
  end: string,
  departmentLabel: string
) {
  buildOfficeOverallSummaryPdf(summaries, start, end, departmentLabel).save(
    `office-overall-summary-${start}-${end}.pdf`
  );
}

function downloadOverallSummaryAsExcel(
  summaries: OfficeOverallSummaryRow[],
  start: string,
  end: string
) {
  const headerRow = [
    'Employee',
    'Code',
    'Department',
    'Present days',
    'Complete days',
    'Incomplete days',
    'No punch days',
    'Total hours',
    'Avg hours/day',
  ];
  const body = summaries.map((s) => [
    s.employee.name,
    s.employee.employee_code || '',
    s.employee.department || '',
    s.presentDays,
    s.completeDays,
    s.incompleteDays,
    s.noPunchDays,
    s.totalHours,
    s.avgHours,
  ]);
  const totals = summaries.reduce(
    (acc, s) => {
      acc.presentDays += s.presentDays;
      acc.completeDays += s.completeDays;
      acc.incompleteDays += s.incompleteDays;
      acc.noPunchDays += s.noPunchDays;
      acc.totalHours += s.totalHours;
      return acc;
    },
    { presentDays: 0, completeDays: 0, incompleteDays: 0, noPunchDays: 0, totalHours: 0 }
  );
  body.push([
    `TOTAL (${summaries.length})`,
    '',
    '',
    totals.presentDays,
    totals.completeDays,
    totals.incompleteDays,
    totals.noPunchDays,
    Math.round(totals.totalHours * 100) / 100,
    '',
  ]);
  const ws = XLSX.utils.aoa_to_sheet([headerRow, ...body]);
  ws['!cols'] = [
    { wch: 28 },
    { wch: 12 },
    { wch: 16 },
    { wch: 12 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 12 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Overall summary');
  XLSX.writeFile(wb, `office-overall-summary-${start}-${end}.xlsx`);
}

export function OfficeEmployeesTab() {
  const supabase = useMemo(() => createSupabbaseFrontendClient(), []);
  const { employees, attendanceToday, loading, error } = useOfficeEmployeesRealtime();
  const [query, setQuery] = useState('');
  const [editEmployee, setEditEmployee] = useState<OfficeEmployeeRow | null>(null);
  const [editForm, setEditForm] = useState<{
    personal_email: string;
    phone: string;
    department: string;
    salary: string;
    min_working_hours: string;
    max_working_hours: string;
    auto_daily_report_enabled: boolean;
    auto_daily_report_time: string;
    auto_month_end_report_enabled: boolean;
    auto_month_end_report_time: string;
  }>({
    personal_email: '',
    phone: '',
    department: 'Office',
    salary: '',
    min_working_hours: '',
    max_working_hours: '',
    auto_daily_report_enabled: false,
    auto_daily_report_time: '10:00',
    auto_month_end_report_enabled: false,
    auto_month_end_report_time: '18:00',
  });
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [sendingReportId, setSendingReportId] = useState<string | null>(null);
  const [reportSendStatus, setReportSendStatus] = useState<{ id: string; msg: string } | null>(null);
  const [sendingDueNow, setSendingDueNow] = useState(false);
  const [dueNowStatus, setDueNowStatus] = useState('');

  const now = useMemo(() => new Date(), []);
  const uaeTodayIso = useMemo(() => getUaeTodayIso(), []);
  const uaeYesterdayIso = useMemo(() => {
    const d = new Date(uaeTodayIso);
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().slice(0, 10);
  }, [uaeTodayIso]);
  const uaeThisMonthIso = useMemo(() => uaeTodayIso.slice(0, 7), [uaeTodayIso]);
  const [reportStart, setReportStart] = useState(getMonthStart(now));
  const [reportEnd, setReportEnd] = useState(getMonthEnd(now));
  const [reportData, setReportData] = useState<{
    results: ReportResult[];
    grandTotal: number;
    start: string;
    end: string;
  } | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState('');
  type ReportSortKey = 'name' | 'department' | 'monthlyTotal';
  const [reportSortBy, setReportSortBy] = useState<ReportSortKey>('name');
  const [reportSortDir, setReportSortDir] = useState<'asc' | 'desc'>('asc');
  const [reportDepartmentFilter, setReportDepartmentFilter] = useState<string>('');
  const [reportSearch, setReportSearch] = useState('');
  type EmployeeSortKey = 'name' | 'employee_code' | 'department' | 'created_at';
  const [employeeSortBy, setEmployeeSortBy] = useState<EmployeeSortKey>('name');
  const [employeeSortDir, setEmployeeSortDir] = useState<'asc' | 'desc'>('asc');
  const [employeeDepartmentFilter, setEmployeeDepartmentFilter] = useState<string>('');

  const [punchesStart, setPunchesStart] = useState(getDaysAgo(7));
  const [punchesEnd, setPunchesEnd] = useState(new Date().toISOString().slice(0, 10));
  const [punchesData, setPunchesData] = useState<PunchRow[] | null>(null);
  const [punchesLoading, setPunchesLoading] = useState(false);
  const [punchesError, setPunchesError] = useState('');

  // Manual overrides for the "Email report" (daily) and "Month-end" buttons in the employee table.
  const [manualDailyReportDate, setManualDailyReportDate] = useState(uaeYesterdayIso);
  const [manualMonthEndIso, setManualMonthEndIso] = useState(uaeThisMonthIso);

  type PunchSortKey = 'datetime-desc' | 'datetime-asc' | 'department-asc' | 'department-desc';
  const [punchSearch, setPunchSearch] = useState('');
  const [punchSortBy, setPunchSortBy] = useState<PunchSortKey>('datetime-desc');

  const [editAttendance, setEditAttendance] = useState<{
    employeeId: string;
    employeeName: string;
    date: string;
    checkIn: string;
    checkOut: string;
  } | null>(null);
  const [editAttendanceSaving, setEditAttendanceSaving] = useState(false);
  const [editAttendanceError, setEditAttendanceError] = useState('');

  const fetchReport = useCallback(
    async (startArg?: string, endArg?: string) => {
      const start = startArg ?? reportStart;
      const end = endArg ?? reportEnd;
      if (!start || !end) {
        setReportError('Select both start and end dates.');
        return;
      }
      setReportLoading(true);
      setReportError('');
      try {
        const res = await fetch(`/api/office/report?start=${start}&end=${end}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setReportError(data?.error || 'Failed to load report');
          setReportData(null);
          return;
        }
        const loadedStart = typeof data.start === 'string' ? data.start.slice(0, 10) : start;
        const loadedEnd = typeof data.end === 'string' ? data.end.slice(0, 10) : end;
        setReportData({
          results: data.results ?? [],
          grandTotal: data.grandTotal ?? 0,
          start: loadedStart,
          end: loadedEnd,
        });
      } catch (err) {
        setReportError(err instanceof Error ? err.message : 'Failed to load report');
        setReportData(null);
      } finally {
        setReportLoading(false);
      }
    },
    [reportStart, reportEnd]
  );

  const applyReportPreset = (preset: 'thisMonth' | 'lastMonth' | 'last7') => {
    const range =
      preset === 'thisMonth'
        ? getMonthRange(0)
        : preset === 'lastMonth'
          ? getMonthRange(-1)
          : getLastNDaysRange(7);
    setReportStart(range.start);
    setReportEnd(range.end);
    fetchReport(range.start, range.end);
  };

  const fetchPunches = useCallback(async () => {
    setPunchesLoading(true);
    setPunchesError('');
    try {
      const startIso = `${punchesStart}T00:00:00.000Z`;
      const endIso = `${punchesEnd}T23:59:59.999Z`;
      const res = await fetch(`/api/office/punches?start=${encodeURIComponent(startIso)}&end=${encodeURIComponent(endIso)}`);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setPunchesError(data?.error || 'Failed to load punches');
        setPunchesData(null);
        return;
      }
      setPunchesData(data.punches ?? []);
    } finally {
      setPunchesLoading(false);
    }
  }, [punchesStart, punchesEnd]);

  const punchesFilteredSorted = useMemo(() => {
    const listBase = punchesData ?? [];
    const q = punchSearch.trim().toLowerCase();

    let list = listBase;
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      list = list.filter((p) => {
        const hay = [
          p.employee_code,
          p.name,
          p.department,
          p.type,
          p.datetime,
        ]
          .join(' ')
          .toLowerCase();
        return terms.every((term) => hay.includes(term));
      });
    }

    const timeValue = (iso: string) => {
      const t = new Date(iso).getTime();
      return Number.isFinite(t) ? t : 0;
    };

    const dirForDatetime = punchSortBy === 'datetime-asc' ? 1 : -1;

    return [...list].sort((a, b) => {
      if (punchSortBy === 'datetime-asc' || punchSortBy === 'datetime-desc') {
        return dirForDatetime * (timeValue(a.datetime) - timeValue(b.datetime));
      }

      const deptA = a.department || '';
      const deptB = b.department || '';
      const deptCmp = deptA.localeCompare(deptB, undefined, { sensitivity: 'base' });
      if (deptCmp !== 0) return punchSortBy === 'department-desc' ? -deptCmp : deptCmp;

      // Tie-breaker: newest first within each department.
      return timeValue(b.datetime) - timeValue(a.datetime);
    });
  }, [punchesData, punchSearch, punchSortBy]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees;
    const terms = q.split(/\s+/).filter(Boolean);
    return employees.filter((e) => {
      const hay = [
        e.employee_code,
        e.name,
        e.email,
        e.personal_email ?? '',
        e.phone ?? '',
        e.department,
        e.device_id ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [employees, query]);

  const employeeDepartments = useMemo(() => {
    const set = new Set(employees.map((e) => e.department).filter(Boolean));
    return Array.from(set).sort();
  }, [employees]);

  const sortedAndFiltered = useMemo(() => {
    let list = filtered;
    if (employeeDepartmentFilter) {
      list = list.filter((e) => e.department === employeeDepartmentFilter);
    }
    const dir = employeeSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (employeeSortBy === 'name') {
        return dir * (a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      }
      if (employeeSortBy === 'employee_code') {
        return dir * (a.employee_code.localeCompare(b.employee_code, undefined, { sensitivity: 'base' }));
      }
      if (employeeSortBy === 'department') {
        return dir * ((a.department || '').localeCompare(b.department || '', undefined, { sensitivity: 'base' }));
      }
      if (employeeSortBy === 'created_at') {
        return dir * (a.created_at.localeCompare(b.created_at));
      }
      return 0;
    });
  }, [filtered, employeeDepartmentFilter, employeeSortBy, employeeSortDir]);

  const employeeById = useMemo(() => {
    const m = new Map<string, { employee_code: string; name: string; department: string }>();
    employees.forEach((e) => m.set(e.id, { employee_code: e.employee_code, name: e.name, department: e.department }));
    return m;
  }, [employees]);

  const loadedReportStart = reportData?.start ?? reportStart;
  const loadedReportEnd = reportData?.end ?? reportEnd;

  const reportDates = useMemo(
    () => getDatesInRange(loadedReportStart, loadedReportEnd),
    [loadedReportStart, loadedReportEnd]
  );

  const reportDepartments = useMemo(() => {
    if (!reportData?.results.length) return [];
    const set = new Set(reportData.results.map((r) => r.employee.department).filter(Boolean));
    return Array.from(set).sort();
  }, [reportData?.results]);

  const reportRows = useMemo(() => {
    if (!reportData?.results.length) return [];
    let list = reportData.results;
    if (reportDepartmentFilter) {
      list = list.filter((r) => r.employee.department === reportDepartmentFilter);
    }
    const q = reportSearch.trim().toLowerCase();
    if (q) {
      const terms = q.split(/\s+/).filter(Boolean);
      list = list.filter((r) => {
        const hay = [r.employee.name, r.employee.employee_code, r.employee.department]
          .join(' ')
          .toLowerCase();
        return terms.every((term) => hay.includes(term));
      });
    }
    const dir = reportSortDir === 'asc' ? 1 : -1;
    list = [...list].sort((a, b) => {
      if (reportSortBy === 'name') {
        return dir * (a.employee.name.localeCompare(b.employee.name, undefined, { sensitivity: 'base' }));
      }
      if (reportSortBy === 'department') {
        return dir * (a.employee.department.localeCompare(b.employee.department, undefined, { sensitivity: 'base' }));
      }
      return dir * (a.monthlyTotal - b.monthlyTotal);
    });
    return list;
  }, [reportData?.results, reportDepartmentFilter, reportSearch, reportSortBy, reportSortDir]);

  const reportFilteredTotal = useMemo(
    () => reportRows.reduce((sum, r) => sum + r.monthlyTotal, 0),
    [reportRows]
  );

  const officeOverallSummaries = useMemo(
    () => computeOfficeOverallSummaries(reportRows, reportDates),
    [reportRows, reportDates]
  );

  const officeOverallGrand = useMemo(
    () => computeOfficeOverallGrandTotals(officeOverallSummaries),
    [officeOverallSummaries]
  );

  const toggleReportSort = (key: ReportSortKey) => {
    if (reportSortBy === key) setReportSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setReportSortBy(key);
      setReportSortDir('asc');
    }
  };

  const toggleEmployeeSort = (key: EmployeeSortKey) => {
    if (employeeSortBy === key) setEmployeeSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setEmployeeSortBy(key);
      setEmployeeSortDir(key === 'created_at' ? 'desc' : 'asc');
    }
  };

  const clearEmployeeFilters = () => {
    setQuery('');
    setEmployeeDepartmentFilter('');
  };

  const reportScopeLabel = reportDepartmentFilter || 'All departments';

  const sendOverallReportEmail = useCallback(async () => {
    if (!reportData) {
      return { ok: false, error: 'Generate the monthly report first.' };
    }
    try {
      const res = await fetch('/api/office/send-overall-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          start: loadedReportStart,
          end: loadedReportEnd,
          department: reportDepartmentFilter || null,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        sent?: number;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        return { ok: false, error: data.error ?? 'Failed to send email' };
      }
      return { ok: true, sent: data.sent };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Failed to send email' };
    }
  }, [reportData, loadedReportStart, loadedReportEnd, reportDepartmentFilter]);

  const openEdit = useCallback((e: OfficeEmployeeRow) => {
    setEditEmployee(e);
    setEditForm({
      personal_email: e.personal_email ?? '',
      phone: e.phone ?? '',
      department: e.department,
      salary: e.salary != null ? String(e.salary) : '',
      min_working_hours: e.min_working_hours != null ? String(e.min_working_hours) : '',
      max_working_hours: e.max_working_hours != null ? String(e.max_working_hours) : '',
      auto_daily_report_enabled: !!e.auto_daily_report_enabled,
      auto_daily_report_time: (e.auto_daily_report_time || '10:00').slice(0, 5),
      auto_month_end_report_enabled: !!e.auto_month_end_report_enabled,
      auto_month_end_report_time: (e.auto_month_end_report_time || '18:00').slice(0, 5),
    });
    setEditError('');
  }, []);

  const closeEdit = useCallback(() => {
    setEditEmployee(null);
    setEditError('');
  }, []);

  const sendEmployeeReport = useCallback(
    async (employeeId: string) => {
    setSendingReportId(employeeId);
    setReportSendStatus(null);
    try {
      const res = await fetch('/api/office/send-employee-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ employeeId, reportDate: manualDailyReportDate }),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data as { error?: string })?.error ?? 'Failed to send';
        setReportSendStatus({ id: employeeId, msg });
      } else if ((data as { ok?: boolean }).ok) {
          setReportSendStatus({ id: employeeId, msg: `Report sent for ${manualDailyReportDate}.` });
        setTimeout(() => setReportSendStatus(null), 3000);
      } else {
        setReportSendStatus({ id: employeeId, msg: (data as { error?: string })?.error ?? 'Failed to send' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed';
      setReportSendStatus({ id: employeeId, msg });
    } finally {
      setSendingReportId(null);
    }
    },
    [manualDailyReportDate]
  );

  const sendEmployeeMonthEndReport = useCallback(
    async (employeeId: string) => {
    setSendingReportId(employeeId);
    setReportSendStatus(null);
    try {
      const res = await fetch('/api/office/send-employee-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ employeeId, reportType: 'monthEnd', reportMonth: manualMonthEndIso }),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data as { error?: string })?.error ?? 'Failed to send';
        setReportSendStatus({ id: employeeId, msg });
      } else if ((data as { ok?: boolean }).ok) {
          setReportSendStatus({ id: employeeId, msg: `Month-end report sent for ${manualMonthEndIso}.` });
        setTimeout(() => setReportSendStatus(null), 3000);
      } else {
        setReportSendStatus({ id: employeeId, msg: (data as { error?: string })?.error ?? 'Failed to send' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed';
      setReportSendStatus({ id: employeeId, msg });
    } finally {
      setSendingReportId(null);
    }
    },
    [manualMonthEndIso]
  );

  const runDueReportsNow = useCallback(async () => {
    setSendingDueNow(true);
    setDueNowStatus('');
    try {
      const res = await fetch('/api/office/send-employee-reports-due', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = (await res.json().catch(() => ({}))) as {
        sentDaily?: number;
        sentMonthEnd?: number;
        errors?: string[];
        error?: string;
      };
      if (!res.ok) {
        setDueNowStatus((data.error ?? data.errors?.join('; ') ?? 'Failed to run due reports').trim());
        return;
      }
      const sentDaily = data.sentDaily ?? 0;
      const sentMonthEnd = data.sentMonthEnd ?? 0;
      const errs = data.errors?.length ? ` Errors: ${data.errors.length}` : '';
      setDueNowStatus(`Done. Daily: ${sentDaily}, Month-end: ${sentMonthEnd}.${errs}`);
    } catch (err) {
      setDueNowStatus(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSendingDueNow(false);
    }
  }, []);

  const saveEdit = useCallback(async () => {
    if (!editEmployee) return;
    setEditSaving(true);
    setEditError('');
    const salaryNum = editForm.salary.trim() === '' ? null : Number(editForm.salary);
    const minH = editForm.min_working_hours.trim() === '' ? null : Number(editForm.min_working_hours);
    const maxH = editForm.max_working_hours.trim() === '' ? null : Number(editForm.max_working_hours);
    if (salaryNum != null && (Number.isNaN(salaryNum) || salaryNum < 0)) {
      setEditError('Salary must be a non-negative number.');
      setEditSaving(false);
      return;
    }
    if (minH != null && (Number.isNaN(minH) || minH < 0 || minH > 744)) {
      setEditError('Min working hours must be between 0 and 744 (hours per month).');
      setEditSaving(false);
      return;
    }
    if (maxH != null && (Number.isNaN(maxH) || maxH < 0 || maxH > 744)) {
      setEditError('Max working hours must be between 0 and 744 (hours per month).');
      setEditSaving(false);
      return;
    }
    if (minH != null && maxH != null && minH > maxH) {
      setEditError('Min working hours cannot exceed max working hours.');
      setEditSaving(false);
      return;
    }
    const { error: updateError } = await supabase
      .from('office_employees')
      .update({
        personal_email: editForm.personal_email.trim() || null,
        phone: editForm.phone.trim() || null,
        salary: salaryNum,
        min_working_hours: minH,
        max_working_hours: maxH,
        auto_daily_report_enabled: editForm.auto_daily_report_enabled,
        auto_daily_report_time: editForm.auto_daily_report_time,
        auto_month_end_report_enabled: editForm.auto_month_end_report_enabled,
        auto_month_end_report_time: editForm.auto_month_end_report_time,
      })
      .eq('id', editEmployee.id);
    setEditSaving(false);
    if (updateError) {
      setEditError(updateError.message ?? 'Failed to update employee');
      return;
    }
    closeEdit();
  }, [editEmployee, editForm, supabase, closeEdit]);

  const openAttendanceEdit = useCallback(
    (employeeId: string, employeeName: string, date: string, day: DayEntry | undefined) => {
      setEditAttendance({
        employeeId,
        employeeName,
        date,
        checkIn: day ? toHHMM(day.checkIn) : '',
        checkOut: day ? toHHMM(day.checkOut) : '',
      });
      setEditAttendanceError('');
    },
    []
  );

  const saveAttendanceEdit = useCallback(async () => {
    if (!editAttendance) return;
    setEditAttendanceSaving(true);
    setEditAttendanceError('');

    const checkInISO = editAttendance.checkIn
      ? `${editAttendance.date}T${editAttendance.checkIn}:00+04:00`
      : null;
    const checkOutISO = editAttendance.checkOut
      ? `${editAttendance.date}T${editAttendance.checkOut}:00+04:00`
      : null;

    const res = await fetch('/api/office/attendance-edit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        employee_id: editAttendance.employeeId,
        date: editAttendance.date,
        check_in: checkInISO,
        check_out: checkOutISO,
      }),
    });

    setEditAttendanceSaving(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setEditAttendanceError((data as { error?: string }).error ?? 'Failed to save');
      return;
    }
    setEditAttendance(null);
    fetchReport();
  }, [editAttendance, fetchReport]);

  return (
    <div className="space-y-6">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 8mm; }
          body.print-office-overall * { visibility: hidden; }
          body.print-office-overall #office-overall-print-area,
          body.print-office-overall #office-overall-print-area * { visibility: visible; }
          body.print-office-overall #office-overall-print-area {
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            border: none !important;
            box-shadow: none !important;
            border-radius: 0 !important;
          }
          body.print-office-overall .no-print { display: none !important; }
          body.print-office-overall #office-overall-print-area .office-overall-hdr,
          body.print-office-overall #office-overall-print-area .office-overall-stats {
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          body.print-office-overall #office-overall-print-area table th,
          body.print-office-overall #office-overall-print-area table td {
            padding: 2px 4px !important;
            font-size: 7.5pt !important;
            line-height: 1.2 !important;
          }
          body.print-office-overall #office-overall-print-area table thead {
            display: table-header-group;
          }
        }
      `}</style>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Office Employees</h2>
          <p className="text-sm text-gray-600">
            Realtime view from <code>office_employees</code> and today&apos;s check-in/check-out.
          </p>
          <p className="text-xs text-gray-500 mt-1">
            Auto schedule is manual-trigger only: click <strong>Run due reports now</strong> to send all currently due
            employee reports.
          </p>
        </div>
        <div className="w-full sm:w-72 flex flex-col items-stretch gap-2">
          <button
            type="button"
            onClick={runDueReportsNow}
            disabled={sendingDueNow}
            className="w-full text-sm px-3 py-2 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 font-medium"
          >
            {sendingDueNow ? 'Running due reports…' : 'Run due reports now'}
          </button>
          {dueNowStatus && <p className="text-xs text-gray-600">{dueNowStatus}</p>}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded border border-red-200 bg-red-50 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* Today's check-in / check-out */}
      <section>
        <h3 className="text-lg font-medium mb-2">Today&apos;s check-in & check-out</h3>
        <p className="text-sm text-gray-600 mb-3">
          Updates in realtime when attendance is recorded (biometric or QR).
        </p>
        {loading ? (
          <p className="p-4 text-center text-gray-600">Loading…</p>
        ) : attendanceToday.length === 0 ? (
          <p className="p-4 rounded border bg-gray-50 text-gray-600 text-sm">No attendance records for today yet.</p>
        ) : (
          <div className="overflow-x-auto bg-white rounded-lg shadow">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Employee</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Code</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Department</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Check-in (time)</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Check-out (time)</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Hours</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Method</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {attendanceToday.map((a) => {
                  const emp = a.office_employees ?? employeeById.get(a.employee_id);
                  return (
                    <tr key={a.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 whitespace-nowrap font-medium">{emp?.name ?? a.employee_id}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{emp?.employee_code ?? '—'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{emp?.department ?? '—'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatTime(a.check_in)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{formatTime(a.check_out)}</td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {a.worked_hours != null ? `${Number(a.worked_hours).toFixed(2)}h` : '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded text-xs bg-gray-100">{a.method}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Monthly report (selected date range) */}
      <section className="rounded-lg border bg-white p-4">
        <h3 className="text-lg font-medium mb-2">Monthly report</h3>
        <p className="text-sm text-gray-600 mb-3">
          Hours per employee for the selected date range, plus an Overall Summary (present / complete / hours — no salary).
          Data from <code>office_attendance</code> (synced from BioTime).
        </p>
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Start date</label>
            <input
              type="date"
              value={reportStart}
              onChange={(e) => setReportStart(e.target.value.slice(0, 10))}
              className="border rounded px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">End date</label>
            <input
              type="date"
              value={reportEnd}
              onChange={(e) => setReportEnd(e.target.value.slice(0, 10))}
              className="border rounded px-3 py-2"
            />
          </div>
          <button
            type="button"
            onClick={() => fetchReport()}
            disabled={reportLoading || !reportStart || !reportEnd}
            className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 font-medium"
          >
            {reportLoading ? 'Loading…' : 'Load report'}
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-4 -mt-1">
          <span className="text-xs text-gray-500">Quick range:</span>
          <button
            type="button"
            onClick={() => applyReportPreset('thisMonth')}
            disabled={reportLoading}
            className="px-2.5 py-1 rounded border border-gray-200 bg-gray-50 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            This month
          </button>
          <button
            type="button"
            onClick={() => applyReportPreset('lastMonth')}
            disabled={reportLoading}
            className="px-2.5 py-1 rounded border border-gray-200 bg-gray-50 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            Last month
          </button>
          <button
            type="button"
            onClick={() => applyReportPreset('last7')}
            disabled={reportLoading}
            className="px-2.5 py-1 rounded border border-gray-200 bg-gray-50 text-xs text-gray-700 hover:bg-gray-100 disabled:opacity-50"
          >
            Last 7 days
          </button>
        </div>
        {reportError && <p className="text-sm text-red-600 mb-2">{reportError}</p>}
        {reportData && (
          <>
            <div className="mb-2 text-sm text-gray-600">
              Report period:{' '}
              <span className="font-semibold text-gray-800">
                {loadedReportStart} → {loadedReportEnd}
              </span>{' '}
              · {reportDates.length} day{reportDates.length !== 1 ? 's' : ''}
            </div>
            <div className="flex flex-wrap items-center gap-3 mb-3">
              <div>
                <label className="sr-only" htmlFor="office-report-search">Search report</label>
                <input
                  id="office-report-search"
                  type="text"
                  value={reportSearch}
                  onChange={(e) => setReportSearch(e.target.value)}
                  placeholder="Search employee, code, department..."
                  className="border rounded px-3 py-1.5 text-sm bg-white min-w-[240px]"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-sm text-gray-600">Department:</label>
                <select
                  value={reportDepartmentFilter}
                  onChange={(e) => setReportDepartmentFilter(e.target.value)}
                  className="border rounded px-2 py-1.5 text-sm bg-white min-w-[140px]"
                >
                  <option value="">All departments</option>
                  {reportDepartments.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              {(reportSearch.trim() || reportDepartmentFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setReportSearch('');
                    setReportDepartmentFilter('');
                  }}
                  className="text-xs underline text-blue-700"
                >
                  Clear filters
                </button>
              )}
              <p className="text-sm text-gray-600">
                Showing <strong>{reportRows.length}</strong> of {reportData.results.length} employees
                {reportDepartmentFilter && ` in ${reportDepartmentFilter}`}
              </p>
              <div className="ml-auto flex items-center gap-2">
                <span className="text-sm text-gray-500">Download:</span>
                <button
                  type="button"
                  disabled={reportRows.length === 0}
                  onClick={() =>
                    downloadReportAsPDF(
                      reportRows,
                      reportDates,
                      loadedReportStart,
                      loadedReportEnd,
                      reportFilteredTotal
                    )
                  }
                  className="px-3 py-1.5 rounded border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  PDF
                </button>
                <button
                  type="button"
                  disabled={reportRows.length === 0}
                  onClick={() =>
                    downloadReportAsExcel(
                      reportRows,
                      reportDates,
                      loadedReportStart,
                      loadedReportEnd,
                      reportFilteredTotal
                    )
                  }
                  className="px-3 py-1.5 rounded border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  Excel
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-gray-200 max-h-[70vh]">
              <table className="min-w-full divide-y divide-gray-200 text-sm">
                <thead className="bg-gray-50 sticky top-0 z-20">
                  <tr>
                    <th
                      aria-sort={reportSortBy === 'name' ? (reportSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="sticky left-0 z-30 bg-gray-50 w-[160px] max-w-[160px] px-3 py-2.5 text-left font-medium text-gray-600 whitespace-nowrap border-r border-gray-200"
                    >
                      <button type="button" onClick={() => toggleReportSort('name')} className="flex items-center gap-1 hover:text-gray-900">
                        Employee
                        {reportSortBy === 'name' && (reportSortDir === 'asc' ? ' ↑' : ' ↓')}
                      </button>
                    </th>
                    <th
                      aria-sort={reportSortBy === 'department' ? (reportSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="sticky left-[160px] z-30 bg-gray-50 w-[120px] max-w-[120px] px-3 py-2.5 text-left font-medium text-gray-600 whitespace-nowrap border-r border-gray-200"
                    >
                      <button type="button" onClick={() => toggleReportSort('department')} className="flex items-center gap-1 hover:text-gray-900">
                        Department
                        {reportSortBy === 'department' && (reportSortDir === 'asc' ? ' ↑' : ' ↓')}
                      </button>
                    </th>
                    {reportDates.map((date) => {
                      const { weekday, day, full } = formatDayHeader(date);
                      return (
                        <th
                          key={date}
                          title={full}
                          className="px-2 py-1.5 text-center font-medium text-gray-500 whitespace-nowrap min-w-[84px] align-bottom"
                        >
                          <div className="text-[10px] text-gray-400 uppercase tracking-wide">{weekday}</div>
                          <div className="text-sm text-gray-700">{day}</div>
                        </th>
                      );
                    })}
                    <th
                      aria-sort={reportSortBy === 'monthlyTotal' ? (reportSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className="sticky right-0 z-30 bg-gray-50 w-[84px] max-w-[84px] px-2 py-2.5 text-right font-medium text-gray-600 whitespace-nowrap border-l border-gray-200"
                    >
                      <button type="button" onClick={() => toggleReportSort('monthlyTotal')} className="flex items-center justify-end gap-1 w-full hover:text-gray-900">
                        Regular (h)
                        {reportSortBy === 'monthlyTotal' && (reportSortDir === 'asc' ? ' ↑' : ' ↓')}
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {reportRows.length === 0 && (
                    <tr>
                      <td colSpan={reportDates.length + 3} className="px-4 py-6 text-center text-gray-500">
                        {reportData.results.length === 0
                          ? 'No office attendance records found for this period.'
                          : 'No employees match your search or department filter in this report.'}
                      </td>
                    </tr>
                  )}
                  {reportRows.map((r) => (
                    <tr key={r.employee.id} className="group hover:bg-gray-50/80">
                      <td className="sticky left-0 z-[1] bg-white group-hover:bg-gray-50/80 w-[160px] max-w-[160px] px-3 py-2 border-r border-gray-100 whitespace-nowrap">
                        <div className="font-medium text-gray-900 truncate" title={r.employee.name}>{r.employee.name}</div>
                        {r.employee.employee_code && (
                          <div className="text-xs text-gray-500">{r.employee.employee_code}</div>
                        )}
                      </td>
                      <td className="sticky left-[160px] z-[1] bg-white group-hover:bg-gray-50/80 w-[120px] max-w-[120px] px-3 py-2 border-r border-gray-100 whitespace-nowrap text-gray-700">
                        {r.employee.department || '—'}
                      </td>
                      {reportDates.map((date) => {
                        const day = r.daily[date];
                        const text = day
                          ? `${formatTimeShort(day.checkIn)}–${formatTimeShort(day.checkOut)}`
                          : '—';
                        return (
                          <td key={date} className="px-2 py-1.5 text-center text-gray-700 whitespace-nowrap group/cell">
                            <span>{text}</span>
                            <button
                              type="button"
                              onClick={() => openAttendanceEdit(r.employee.id, r.employee.name, date, day)}
                              className="ml-1 opacity-0 group-hover/cell:opacity-100 text-blue-400 hover:text-blue-600 transition-opacity"
                              title="Edit check-in / check-out"
                            >
                              ✏
                            </button>
                          </td>
                        );
                      })}
                      <td className="sticky right-0 z-[1] bg-white group-hover:bg-gray-50/80 w-[84px] max-w-[84px] px-2 py-2 border-l border-gray-100 text-right font-medium tabular-nums">
                        {r.monthlyTotal.toFixed(1)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-sm font-medium text-gray-700">
              Grand total{reportSearch.trim() || reportDepartmentFilter ? ' (filtered)' : ''}:{' '}
              <span className="font-semibold">{reportFilteredTotal.toFixed(2)}</span> hours
              {reportRows.length !== reportData.results.length && (
                <span className="ml-2 text-xs font-normal text-gray-500">
                  of {reportData.grandTotal.toFixed(2)} hours for all {reportData.results.length} loaded employees
                </span>
              )}
            </p>

            {/* Overall Summary — attendance counts & hours only (no salary) */}
            <div
              id="office-overall-print-area"
              className="mt-8 rounded-lg shadow overflow-hidden border border-indigo-100"
            >
              <div
                className="office-overall-hdr bg-gradient-to-r from-indigo-900 to-indigo-800 text-white px-6 py-4"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="text-xl font-bold tracking-wide leading-tight">Overall Summary</h3>
                    <div className="text-indigo-200 text-sm mt-1">
                      {reportDepartmentFilter || 'All departments'} · {officeOverallSummaries.length} employee
                      {officeOverallSummaries.length !== 1 ? 's' : ''}
                    </div>
                  </div>
                  <div className="text-right text-indigo-200 text-sm">
                    <div className="text-white font-semibold text-base">
                      {loadedReportStart} → {loadedReportEnd}
                    </div>
                    <div>{reportDates.length} calendar days</div>
                  </div>
                </div>
              </div>

              <div
                className="office-overall-stats grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-gray-100 border-b bg-white"
                style={{ WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' } as React.CSSProperties}
              >
                {[
                  { label: 'Calendar Days', value: reportDates.length, color: 'text-slate-700' },
                  { label: 'Employees', value: officeOverallSummaries.length, color: 'text-indigo-600' },
                  { label: 'Present Days', value: officeOverallGrand.presentDays, color: 'text-emerald-600' },
                  {
                    label: 'Total Hours',
                    value: Math.round(officeOverallGrand.totalHours * 100) / 100,
                    color: 'text-slate-700',
                  },
                ].map(({ label, value, color }) => (
                  <div key={label} className="p-3 text-center">
                    <div className={`text-2xl font-bold ${color}`}>{value}</div>
                    <div className="text-xs text-gray-400 mt-0.5 font-medium uppercase tracking-wide">{label}</div>
                  </div>
                ))}
              </div>

              <div className="px-5 py-2 bg-gray-50 border-b flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-gray-500">
                {[
                  ['Present', 'Days with check-in or hours'],
                  ['Complete', 'Check-in and check-out both recorded'],
                  ['Incomplete', 'Check-in only (no check-out)'],
                  ['No punch', 'Calendar days with no attendance row'],
                ].map(([code, desc]) => (
                  <span key={code}>
                    <span className="font-semibold text-gray-700">{code}</span>
                    <span className="text-gray-400 ml-1">= {desc}</span>
                  </span>
                ))}
              </div>

              <div className="no-print flex flex-wrap items-center gap-2 px-4 py-2 bg-white border-b">
                <span className="text-sm text-gray-500">Download overall:</span>
                <button
                  type="button"
                  disabled={officeOverallSummaries.length === 0}
                  onClick={() =>
                    downloadOverallSummaryAsPDF(
                      officeOverallSummaries,
                      loadedReportStart,
                      loadedReportEnd,
                      reportScopeLabel
                    )
                  }
                  className="px-3 py-1.5 rounded border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  PDF
                </button>
                <button
                  type="button"
                  disabled={officeOverallSummaries.length === 0}
                  onClick={() =>
                    downloadOverallSummaryAsExcel(
                      officeOverallSummaries,
                      loadedReportStart,
                      loadedReportEnd
                    )
                  }
                  className="px-3 py-1.5 rounded border border-gray-300 bg-white text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
                >
                  Excel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    document.body.classList.add('print-office-overall');
                    window.print();
                    document.body.classList.remove('print-office-overall');
                  }}
                  className="px-3 py-1.5 rounded border border-indigo-300 bg-indigo-50 text-sm font-medium text-indigo-800 hover:bg-indigo-100"
                >
                  Print / Save as PDF
                </button>
              </div>

              <div className="overflow-x-auto bg-white">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-gray-50 border-b text-xs text-gray-500 uppercase tracking-wide">
                      <th className="px-4 py-2.5 text-left font-semibold">Employee</th>
                      <th className="px-3 py-2.5 text-center font-semibold text-emerald-700">Present</th>
                      <th className="px-3 py-2.5 text-center font-semibold text-emerald-600">Complete</th>
                      <th className="px-3 py-2.5 text-center font-semibold text-amber-600">Incomplete</th>
                      <th className="px-3 py-2.5 text-center font-semibold text-slate-500">No punch</th>
                      <th className="px-3 py-2.5 text-right font-semibold">Total Hrs</th>
                      <th className="px-3 py-2.5 text-right font-semibold text-indigo-700">Avg Hrs/Day</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {officeOverallSummaries.map((s) => (
                      <tr key={s.employee.id} className="hover:bg-gray-50">
                        <td className="px-4 py-2">
                          <div className="font-medium text-gray-800">{s.employee.name}</div>
                          <div className="text-xs text-gray-400 font-mono">
                            {s.employee.employee_code || '—'} · {s.employee.department || '—'}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-center font-bold text-emerald-700">{s.presentDays}</td>
                        <td className="px-3 py-2 text-center tabular-nums text-emerald-600">
                          {s.completeDays || <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums text-amber-600">
                          {s.incompleteDays || <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-center tabular-nums text-slate-500">
                          {s.noPunchDays || <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-gray-700">
                          {s.totalHours > 0 ? `${s.totalHours.toFixed(1)}h` : <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums font-semibold text-indigo-700">
                          {s.avgHours > 0 ? s.avgHours.toFixed(2) : <span className="text-gray-300">—</span>}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50 border-t-2 border-slate-200 font-semibold text-slate-700 text-sm">
                      <td className="px-4 py-2.5">
                        TOTAL — {officeOverallSummaries.length} employee
                        {officeOverallSummaries.length !== 1 ? 's' : ''}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-emerald-700">
                        {officeOverallGrand.presentDays}
                      </td>
                      <td className="px-3 py-2.5 text-center text-emerald-600">
                        {officeOverallGrand.completeDays || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center text-amber-600">
                        {officeOverallGrand.incompleteDays || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center text-slate-500">
                        {officeOverallGrand.noPunchDays || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {officeOverallGrand.totalHours > 0
                          ? `${(Math.round(officeOverallGrand.totalHours * 100) / 100).toFixed(1)}h`
                          : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-indigo-700">—</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Send Overall Summary — same saved recipients + WhatsApp as payroll reports */}
            {officeOverallSummaries.length > 0 && (
              <div className="no-print">
                <PayrollReportDeliveryPanel
                  reportKind="office-overall"
                  title="Send Overall Summary (Email & WhatsApp)"
                  description="Send email emails this Overall Summary (PDF attached) to the saved recipient emails via Gmail. Open email opens your mail app with the summary, and Open WhatsApp opens a pre-filled chat. Recipient emails and the WhatsApp number are shared with the payroll reports."
                  hasReport={officeOverallSummaries.length > 0}
                  disabled={reportLoading}
                  from={loadedReportStart}
                  to={loadedReportEnd}
                  filterLabel={reportScopeLabel}
                  customSubject={`Office Attendance — Overall Summary — ${formatPeriodLabel(
                    loadedReportStart,
                    loadedReportEnd
                  )}`}
                  onBuildCustomWhatsAppMessage={() =>
                    buildOfficeOverallSummaryWhatsAppMessage({
                      start: loadedReportStart,
                      end: loadedReportEnd,
                      departmentLabel: reportScopeLabel,
                      calendarDays: reportDates.length,
                      summaries: officeOverallSummaries,
                    })
                  }
                  onSendEmailServer={sendOverallReportEmail}
                />
              </div>
            )}
          </>
        )}
      </section>

      {/* Recent check-in / punches (selected date range) */}
      <section className="rounded-lg border bg-white p-4">
        <h3 className="text-lg font-medium mb-2">Recent check-in & check-out (selected dates)</h3>
        <p className="text-sm text-gray-600 mb-3">
          Punch log from <code>office_attendance_logs</code> for the selected range. Use Search and Sort to organize results.
          Log type can stay as check-in on some devices; final check-out status comes from the daily summary in <code>office_attendance</code>.
        </p>
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Start date</label>
            <input
              type="date"
              value={punchesStart}
              onChange={(e) => setPunchesStart(e.target.value.slice(0, 10))}
              className="border rounded px-3 py-2"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">End date</label>
            <input
              type="date"
              value={punchesEnd}
              onChange={(e) => setPunchesEnd(e.target.value.slice(0, 10))}
              className="border rounded px-3 py-2"
            />
          </div>
          <button
            type="button"
            onClick={fetchPunches}
            disabled={punchesLoading}
            className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {punchesLoading ? 'Loading…' : 'Load punches'}
          </button>
        </div>
        {punchesError && <p className="text-sm text-red-600 mb-2">{punchesError}</p>}
        {punchesData && (
          <div className="flex flex-wrap items-end gap-3 mb-4">
            <div>
              <label className="block text-xs text-gray-500 mb-1">Search</label>
              <input
                type="text"
                value={punchSearch}
                onChange={(e) => setPunchSearch(e.target.value)}
                placeholder="Code / name / department"
                className="border rounded px-3 py-2 text-sm min-w-[260px]"
              />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Sort by</label>
              <select
                value={punchSortBy}
                onChange={(e) => setPunchSortBy(e.target.value as PunchSortKey)}
                className="border rounded px-3 py-2 text-sm bg-white"
              >
                <option value="datetime-desc">Newest first</option>
                <option value="datetime-asc">Oldest first</option>
                <option value="department-asc">Department (A-Z)</option>
                <option value="department-desc">Department (Z-A)</option>
              </select>
            </div>
          </div>
        )}
        {punchesData && (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">Date & time</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">Code</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">Employee</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">Department</th>
                  <th className="px-4 py-2 text-left font-medium text-gray-500">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {punchesFilteredSorted.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-3 text-gray-500">
                      No punches match your search / filters in this range.
                    </td>
                  </tr>
                ) : (
                  punchesFilteredSorted.map((p, i) => (
                    <tr key={`${p.employeeId}-${p.datetime}-${i}`} className="hover:bg-gray-50">
                      <td className="px-4 py-2 whitespace-nowrap">{formatDateTime(p.datetime)}</td>
                      <td className="px-4 py-2 font-medium">{p.employee_code}</td>
                      <td className="px-4 py-2">{p.name}</td>
                      <td className="px-4 py-2">{p.department}</td>
                      <td className="px-4 py-2">
                        <span className={`px-2 py-0.5 rounded text-xs ${p.type === 'checkin' ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800'}`}>
                          {p.type === 'checkin' ? 'Check-in' : 'Check-out'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* All office employees */}
      <section>
        <h3 className="text-lg font-medium mb-2">All office employees</h3>
        <div className="p-3 rounded border bg-white flex flex-wrap gap-4 text-sm mb-3">
          <div>
            <span className="text-gray-500">Total:</span>{' '}
            <span className="font-semibold">{employees.length}</span>
          </div>
          <div>
            <span className="text-gray-500">Showing:</span>{' '}
            <span className="font-semibold">{sortedAndFiltered.length}</span>
          </div>
          <div className="text-gray-500">
            Updates automatically on insert/update/delete (enable Realtime publication for <code>office_employees</code>).
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-4 mb-4 text-sm">
          <div>
            <label className="block text-xs text-gray-500 mb-1">Date (daily email)</label>
            <input
              type="date"
              value={manualDailyReportDate}
              onChange={(e) => setManualDailyReportDate(e.target.value.slice(0, 10))}
              className="border rounded px-3 py-2 bg-white"
            />
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">Month (month-end email)</label>
            <input
              type="month"
              value={manualMonthEndIso}
              onChange={(e) => setManualMonthEndIso(e.target.value.slice(0, 7))}
              className="border rounded px-3 py-2 bg-white"
            />
          </div>
          <div className="text-xs text-gray-500 mb-0.5">
            Used when you click <code>Email report</code> / <code>Month-end</code> for any employee.
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 mb-3">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1" htmlFor="office-employee-search">
              Search employees
            </label>
            <input
              id="office-employee-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Code, name, email, phone, department..."
              className="border rounded px-3 py-2 text-sm bg-white min-w-[260px]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Department</label>
            <select
              value={employeeDepartmentFilter}
              onChange={(e) => setEmployeeDepartmentFilter(e.target.value)}
              className="border rounded px-3 py-2 text-sm bg-white min-w-[160px]"
            >
              <option value="">All departments</option>
              {employeeDepartments.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Sort by</label>
            <select
              value={`${employeeSortBy}-${employeeSortDir}`}
              onChange={(e) => {
                const v = e.target.value;
                const [by, dir] = v.split('-') as [EmployeeSortKey, 'asc' | 'desc'];
                setEmployeeSortBy(by);
                setEmployeeSortDir(dir);
              }}
              className="border rounded px-3 py-2 text-sm bg-white min-w-[180px]"
            >
              <option value="name-asc">Name (A–Z)</option>
              <option value="name-desc">Name (Z–A)</option>
              <option value="employee_code-asc">Code (A–Z)</option>
              <option value="employee_code-desc">Code (Z–A)</option>
              <option value="department-asc">Department (A–Z)</option>
              <option value="department-desc">Department (Z–A)</option>
              <option value="created_at-desc">Newest first</option>
              <option value="created_at-asc">Oldest first</option>
            </select>
          </div>
          {(query.trim() || employeeDepartmentFilter) && (
            <button
              type="button"
              onClick={clearEmployeeFilters}
              className="px-3 py-2 text-xs rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
            >
              Clear search / filters
            </button>
          )}
          <p className="text-sm text-gray-600 mb-2 ml-auto">
            Showing <strong>{sortedAndFiltered.length}</strong> of {employees.length} employees
          </p>
        </div>

        {loading ? (
          <p className="p-4 text-center">Loading office employees…</p>
        ) : sortedAndFiltered.length === 0 ? (
          <div className="p-6 text-center text-gray-600 bg-white rounded-lg border">
            <p>No office employees match your search or filter.</p>
            <button
              type="button"
              onClick={clearEmployeeFilters}
              className="mt-2 text-sm underline text-blue-700"
            >
              Clear search / filters
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto bg-white rounded-lg shadow">
            <table className="min-w-full divide-y divide-gray-200 text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Actions</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Daily email</th>
                  <th
                    aria-sort={employeeSortBy === 'employee_code' ? (employeeSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider"
                  >
                    <button
                      type="button"
                      onClick={() => toggleEmployeeSort('employee_code')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Code
                      {employeeSortBy === 'employee_code' && (employeeSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  </th>
                  <th
                    aria-sort={employeeSortBy === 'name' ? (employeeSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider"
                  >
                    <button
                      type="button"
                      onClick={() => toggleEmployeeSort('name')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Name
                      {employeeSortBy === 'name' && (employeeSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Email (BioTime)</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Personal email</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Phone</th>
                  <th
                    aria-sort={employeeSortBy === 'department' ? (employeeSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider"
                  >
                    <button
                      type="button"
                      onClick={() => toggleEmployeeSort('department')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Department
                      {employeeSortBy === 'department' && (employeeSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Salary</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Min / Max (h/mo)</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Device ID</th>
                  <th className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider">Token</th>
                  <th
                    aria-sort={employeeSortBy === 'created_at' ? (employeeSortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-4 py-3 text-left font-medium text-gray-500 uppercase tracking-wider"
                  >
                    <button
                      type="button"
                      onClick={() => toggleEmployeeSort('created_at')}
                      className="inline-flex items-center gap-1 hover:text-gray-900"
                    >
                      Created
                      {employeeSortBy === 'created_at' && (employeeSortDir === 'asc' ? ' ↑' : ' ↓')}
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {sortedAndFiltered.map((e) => (
                  <tr key={e.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 whitespace-nowrap">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => openEdit(e)}
                          className="text-blue-600 hover:text-blue-800 font-medium text-sm"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => sendEmployeeReport(e.id)}
                          disabled={sendingReportId === e.id || (!e.personal_email && !e.email)}
                          title={
                            e.personal_email || e.email
                              ? `Email this employee their work hours for ${manualDailyReportDate}`
                              : 'Add personal email to send report'
                          }
                          className="text-sm px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {sendingReportId === e.id ? 'Sending…' : 'Email report'}
                        </button>
                        <button
                          type="button"
                          onClick={() => sendEmployeeMonthEndReport(e.id)}
                          disabled={sendingReportId === e.id || (!e.personal_email && !e.email)}
                          title={
                            e.personal_email || e.email
                              ? `Email this employee month-end work hours for ${manualMonthEndIso}`
                              : 'Add personal email to send report'
                          }
                          className="text-sm px-2 py-1 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {sendingReportId === e.id ? 'Sending…' : 'Month-end'}
                        </button>
                        {reportSendStatus?.id === e.id && (
                          <span className="text-xs text-gray-600">{reportSendStatus.msg}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {!e.auto_daily_report_enabled ? (
                        <span className="text-xs text-gray-400">Disabled</span>
                      ) : e.last_daily_report_sent_on === uaeTodayIso ? (
                        <span className="inline-flex items-center gap-1 rounded bg-green-50 px-2 py-0.5 text-xs text-green-700 border border-green-200">
                          ✓ Sent today
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-xs text-amber-700 border border-amber-200">
                          ○ Pending
                        </span>
                      )}
                      {e.last_daily_report_sent_on && (
                        <div className="text-[11px] text-gray-500 mt-1">Last: {e.last_daily_report_sent_on}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap font-medium">{e.employee_code}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{e.name}</td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">{e.email}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{e.personal_email ?? '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{e.phone ?? '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{e.department}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{e.salary != null ? Number(e.salary).toLocaleString() : '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {e.min_working_hours != null || e.max_working_hours != null
                        ? `${e.min_working_hours ?? '—'} / ${e.max_working_hours ?? '—'}`
                        : '—'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{e.device_id ?? '-'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <code className="text-xs">{e.dynamic_link_token}</code>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">
                      {formatDateTime(e.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Edit attendance modal */}
      {editAttendance && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" role="dialog" aria-modal="true">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-sm">
            <div className="p-4 border-b">
              <h3 className="text-lg font-semibold">Edit attendance</h3>
              <p className="text-sm text-gray-500 mt-0.5">
                {editAttendance.employeeName} — {editAttendance.date}
              </p>
            </div>
            <form
              className="p-4 space-y-4"
              onSubmit={(ev) => { ev.preventDefault(); saveAttendanceEdit(); }}
            >
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Check-in (Dubai time)</label>
                <input
                  type="time"
                  value={editAttendance.checkIn}
                  onChange={(e) => setEditAttendance((a) => a ? { ...a, checkIn: e.target.value } : a)}
                  className="w-full border rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Check-out (Dubai time)</label>
                <input
                  type="time"
                  value={editAttendance.checkOut}
                  onChange={(e) => setEditAttendance((a) => a ? { ...a, checkOut: e.target.value } : a)}
                  className="w-full border rounded px-3 py-2"
                />
              </div>
              <p className="text-xs text-gray-500">
                Saved as manual — the biometric sync will not overwrite this entry.
              </p>
              {editAttendanceError && (
                <p className="text-sm text-red-600">{editAttendanceError}</p>
              )}
              <div className="flex gap-2 justify-end pt-1">
                <button
                  type="button"
                  onClick={() => setEditAttendance(null)}
                  className="px-4 py-2 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editAttendanceSaving}
                  className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {editAttendanceSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit employee modal */}
      {editEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" role="dialog" aria-modal="true" aria-labelledby="edit-employee-title">
          <div className="bg-white rounded-lg shadow-xl max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="p-4 border-b">
              <h3 id="edit-employee-title" className="text-lg font-semibold">Edit employee</h3>
              <p className="text-sm text-gray-500 mt-1">
                {editEmployee.name} ({editEmployee.employee_code})
              </p>
            </div>
            <form
              className="p-4 space-y-4"
              onSubmit={(ev) => {
                ev.preventDefault();
                saveEdit();
              }}
            >
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Department (from BioTime)</label>
                <input
                  type="text"
                  value={editEmployee.department ?? ''}
                  readOnly
                  className="w-full border rounded px-3 py-2 bg-gray-100 text-gray-600"
                  title="Synced from BioTime; not editable here"
                />
                <p className="text-xs text-gray-500 mt-0.5">From BioTime sync. Not editable here.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Email (from BioTime)</label>
                <input
                  type="text"
                  value={editEmployee.email ?? ''}
                  readOnly
                  className="w-full border rounded px-3 py-2 bg-gray-100 text-gray-600"
                  title="Synced from BioTime; not editable here"
                />
                <p className="text-xs text-gray-500 mt-0.5">Synced from BioTime. Use Personal email for reports.</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Personal email</label>
                <input
                  type="email"
                  value={editForm.personal_email}
                  onChange={(e) => setEditForm((f) => ({ ...f, personal_email: e.target.value }))}
                  className="w-full border rounded px-3 py-2"
                  placeholder="For work hours report"
                />
                <p className="text-xs text-gray-500 mt-0.5">Work hours report is sent to this email (or BioTime email if empty).</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Phone</label>
                <input
                  type="tel"
                  value={editForm.phone}
                  onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                  className="w-full border rounded px-3 py-2"
                  placeholder="Optional"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Salary</label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={editForm.salary}
                  onChange={(e) => setEditForm((f) => ({ ...f, salary: e.target.value }))}
                  className="w-full border rounded px-3 py-2"
                  placeholder="Optional"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Min working hours/month</label>
                  <input
                    type="number"
                    min={0}
                    max={744}
                    step="1"
                    value={editForm.min_working_hours}
                    onChange={(e) => setEditForm((f) => ({ ...f, min_working_hours: e.target.value }))}
                    className="w-full border rounded px-3 py-2"
                    placeholder="e.g. 160"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Max working hours/month</label>
                  <input
                    type="number"
                    min={0}
                    max={744}
                    step="1"
                    value={editForm.max_working_hours}
                    onChange={(e) => setEditForm((f) => ({ ...f, max_working_hours: e.target.value }))}
                    className="w-full border rounded px-3 py-2"
                    placeholder="e.g. 200"
                  />
                </div>
              </div>
              <div className="rounded border border-gray-200 p-3 space-y-3 bg-gray-50">
                <h4 className="text-sm font-semibold text-gray-800">Auto report schedule (UAE time)</h4>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={editForm.auto_daily_report_enabled}
                    onChange={(e) => setEditForm((f) => ({ ...f, auto_daily_report_enabled: e.target.checked }))}
                  />
                  Enable daily automatic report for this employee
                </label>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Daily report time (UAE)</label>
                  <input
                    type="time"
                    value={editForm.auto_daily_report_time}
                    onChange={(e) => setEditForm((f) => ({ ...f, auto_daily_report_time: e.target.value }))}
                    className="w-full border rounded px-3 py-2"
                  />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={editForm.auto_month_end_report_enabled}
                    onChange={(e) =>
                      setEditForm((f) => ({ ...f, auto_month_end_report_enabled: e.target.checked }))
                    }
                  />
                  Enable month-end automatic report
                </label>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Month-end report time (UAE)</label>
                  <input
                    type="time"
                    value={editForm.auto_month_end_report_time}
                    onChange={(e) => setEditForm((f) => ({ ...f, auto_month_end_report_time: e.target.value }))}
                    className="w-full border rounded px-3 py-2"
                  />
                </div>
                <p className="text-xs text-gray-500">
                  Manual trigger endpoint: <code>/api/office/send-employee-reports-due</code>. Use the{' '}
                  <strong>Run due reports now</strong> button on this page to send all due employee reports.
                </p>
              </div>
              {editError && (
                <p className="text-sm text-red-600">{editError}</p>
              )}
              <div className="flex gap-2 justify-end pt-2">
                <button
                  type="button"
                  onClick={closeEdit}
                  className="px-4 py-2 rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSaving}
                  className="px-4 py-2 rounded bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {editSaving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

