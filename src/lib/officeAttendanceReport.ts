/**
 * Office (BioTime) monthly report + Overall Summary.
 * Shared by the Office Employees tab and the server-side "send overall report" route
 * so the on-screen summary, PDF download, and emailed report always match.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatPeriodLabel } from '@/lib/payrollPeriod';

const UAE_TIMEZONE = 'Asia/Dubai';
const MIN_CHECKOUT_GAP_MS = 3 * 60 * 1000;

export type OfficeReportDayEntry = {
  checkIn: string | null;
  checkOut: string | null;
  hours: number;
};

export type OfficeReportResult = {
  employee: { id: string; employee_code: string; name: string; department: string };
  daily: Record<string, OfficeReportDayEntry>;
  monthlyTotal: number;
};

export type OfficeOverallSummaryRow = {
  employee: OfficeReportResult['employee'];
  presentDays: number;
  completeDays: number;
  incompleteDays: number;
  noPunchDays: number;
  totalHours: number;
  avgHours: number;
};

export type OfficeOverallGrandTotals = {
  presentDays: number;
  completeDays: number;
  incompleteDays: number;
  noPunchDays: number;
  totalHours: number;
};

function uaeDateKeyFromIso(iso: string): string | null {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: UAE_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);

    const get = (t: string) => parts.find((p) => p.type === t)?.value;
    const y = get('year');
    const m = get('month');
    const day = get('day');
    if (!y || !m || !day) return null;
    return `${y}-${m}-${day}`;
  } catch {
    return null;
  }
}

function inferCheckoutFromLogs(
  checkInIso: string | null,
  existingCheckoutIso: string | null,
  logs: string[]
): string | null {
  // If DB already has a checkout, trust it.
  if (existingCheckoutIso) return existingCheckoutIso;
  if (!checkInIso) return null;

  const checkInMs = new Date(checkInIso).getTime();
  if (!Number.isFinite(checkInMs)) return null;

  // Choose the latest punch that is after the check-in by at least a small gap.
  // This handles devices stuck on "check-in" where the second punch should be treated as checkout.
  let best: string | null = null;
  let bestMs = -1;
  for (const ts of logs) {
    const ms = new Date(ts).getTime();
    if (!Number.isFinite(ms)) continue;
    if (ms >= checkInMs + MIN_CHECKOUT_GAP_MS && ms > bestMs) {
      bestMs = ms;
      best = ts;
    }
  }

  return best;
}

export async function fetchOfficeMonthlyReport(
  supabase: SupabaseClient,
  start: string,
  end: string
): Promise<{ results: OfficeReportResult[]; grandTotal: number }> {
  const { data: rows, error } = await supabase
    .from('office_attendance')
    .select(
      'id, employee_id, date, check_in, check_out, worked_hours, office_employees(id, employee_code, name, department)'
    )
    .gte('date', start)
    .lte('date', end)
    .order('date', { ascending: true });

  if (error) {
    throw new Error(error.message ?? 'Failed to load office attendance');
  }

  type Emp = { id: string; employee_code: string; name: string; department: string };
  type Row = {
    employee_id: string;
    date: string;
    check_in: string | null;
    check_out: string | null;
    worked_hours: number | null;
    office_employees?: Emp | Emp[] | null;
  };

  const byEmployee = new Map<
    string,
    { employee: Emp; daily: Record<string, OfficeReportDayEntry>; total: number }
  >();

  const rawRows = (rows ?? []) as unknown as Row[];

  // Fetch all punches for employees in the selected range so we can infer checkout when devices report
  // only "check-in" action(s) but actually have morning+evening punches.
  const employeeIds = Array.from(new Set(rawRows.map((r) => r.employee_id))).filter(Boolean);
  const startWindow = new Date(`${start}T00:00:00.000Z`);
  const endWindow = new Date(`${end}T23:59:59.999Z`);
  // Pad by 1 day to avoid timezone edge cases when converting punches to UAE calendar dates.
  startWindow.setUTCDate(startWindow.getUTCDate() - 1);
  endWindow.setUTCDate(endWindow.getUTCDate() + 1);

  const logsByEmployeeDate = new Map<string, string[]>();
  if (employeeIds.length > 0) {
    const { data: logRows, error: logsError } = await supabase
      .from('office_attendance_logs')
      .select('employee_id, timestamp')
      .in('employee_id', employeeIds)
      .gte('timestamp', startWindow.toISOString())
      .lte('timestamp', endWindow.toISOString())
      .order('timestamp', { ascending: true });

    if (!logsError) {
      for (const l of (logRows ?? []) as { employee_id: string; timestamp: string }[]) {
        const dk = uaeDateKeyFromIso(l.timestamp);
        if (!dk) continue;
        const k = `${l.employee_id}|${dk}`;
        const arr = logsByEmployeeDate.get(k) ?? [];
        arr.push(l.timestamp);
        logsByEmployeeDate.set(k, arr);
      }
    }
  }

  for (const r of rawRows) {
    const raw = r.office_employees;
    const emp: Emp = Array.isArray(raw)
      ? (raw[0] ?? { id: r.employee_id, employee_code: '', name: 'Unknown', department: '' })
      : (raw ?? { id: r.employee_id, employee_code: '', name: 'Unknown', department: '' });
    const key = r.employee_id;
    if (!byEmployee.has(key)) {
      byEmployee.set(key, { employee: emp, daily: {}, total: 0 });
    }
    const rec = byEmployee.get(key)!;

    const empDateKey = `${r.employee_id}|${r.date}`;
    const inferredCheckout = inferCheckoutFromLogs(
      r.check_in ?? null,
      r.check_out ?? null,
      logsByEmployeeDate.get(empDateKey) ?? []
    );

    let hours = Number(r.worked_hours) || 0;
    if ((!hours || hours <= 0) && r.check_in && inferredCheckout) {
      const ms = new Date(inferredCheckout).getTime() - new Date(r.check_in).getTime();
      if (Number.isFinite(ms) && ms > 0) hours = Math.round((ms / 36e5) * 100) / 100;
    }

    rec.daily[r.date] = {
      checkIn: r.check_in ?? null,
      checkOut: inferredCheckout,
      hours,
    };
    rec.total += hours;
  }

  const results: OfficeReportResult[] = Array.from(byEmployee.values()).map(
    ({ employee, daily, total }) => ({
      employee: {
        id: employee.id,
        employee_code: employee.employee_code ?? '',
        name: employee.name,
        department: employee.department,
      },
      daily,
      monthlyTotal: Math.round(total * 100) / 100,
    })
  );

  const grandTotal = results.reduce((sum, r) => sum + r.monthlyTotal, 0);

  return { results, grandTotal: Math.round(grandTotal * 100) / 100 };
}

export function computeOfficeOverallSummaries(
  rows: OfficeReportResult[],
  dates: string[]
): OfficeOverallSummaryRow[] {
  return rows.map((r) => {
    let presentDays = 0;
    let completeDays = 0;
    let incompleteDays = 0;
    let noPunchDays = 0;
    for (const date of dates) {
      const day = r.daily[date];
      if (!day) {
        noPunchDays++;
        continue;
      }
      const hasIn = !!day.checkIn;
      const hasOut = !!day.checkOut;
      const hasHours = (day.hours ?? 0) > 0;
      if (hasIn || hasHours) {
        presentDays++;
        if (hasIn && hasOut) completeDays++;
        else if (hasIn && !hasOut) incompleteDays++;
      } else {
        noPunchDays++;
      }
    }
    const totalHours = Math.round(r.monthlyTotal * 100) / 100;
    const avgHours = presentDays > 0 ? Math.round((totalHours / presentDays) * 100) / 100 : 0;
    return {
      employee: r.employee,
      presentDays,
      completeDays,
      incompleteDays,
      noPunchDays,
      totalHours,
      avgHours,
    };
  });
}

export function computeOfficeOverallGrandTotals(
  summaries: OfficeOverallSummaryRow[]
): OfficeOverallGrandTotals {
  return summaries.reduce(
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
}

export function officeOverallSummaryPdfFilename(start: string, end: string): string {
  return `office-overall-summary-${start}-${end}.pdf`;
}

/** Builds the Overall Summary PDF document (no salary — attendance counts and hours only). */
export function buildOfficeOverallSummaryPdf(
  summaries: OfficeOverallSummaryRow[],
  start: string,
  end: string,
  departmentLabel: string
): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const margin = 10;
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('Office Attendance — Overall Summary', margin, 12);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Period: ${start} → ${end}  |  ${departmentLabel}  |  ${summaries.length} employee${
      summaries.length !== 1 ? 's' : ''
    }`,
    margin,
    18
  );

  const totals = computeOfficeOverallGrandTotals(summaries);

  autoTable(doc, {
    startY: 24,
    margin: { left: margin, right: margin },
    head: [
      [
        'Employee',
        'Code',
        'Dept',
        'Present',
        'Complete',
        'Incomplete',
        'No punch',
        'Total Hrs',
        'Avg Hrs/Day',
      ],
    ],
    body: summaries.map((s) => [
      s.employee.name,
      s.employee.employee_code || '—',
      s.employee.department || '—',
      String(s.presentDays),
      String(s.completeDays),
      s.incompleteDays > 0 ? String(s.incompleteDays) : '—',
      s.noPunchDays > 0 ? String(s.noPunchDays) : '—',
      s.totalHours > 0 ? `${s.totalHours.toFixed(1)}h` : '—',
      s.avgHours > 0 ? s.avgHours.toFixed(2) : '—',
    ]),
    foot: [
      [
        `TOTAL — ${summaries.length} employee${summaries.length !== 1 ? 's' : ''}`,
        '',
        '',
        String(totals.presentDays),
        String(totals.completeDays),
        totals.incompleteDays > 0 ? String(totals.incompleteDays) : '—',
        totals.noPunchDays > 0 ? String(totals.noPunchDays) : '—',
        totals.totalHours > 0 ? `${Math.round(totals.totalHours * 100) / 100}h` : '—',
        '',
      ],
    ],
    styles: { fontSize: 8, cellPadding: 1.5, textColor: [31, 41, 55] },
    headStyles: { fillColor: [49, 46, 129], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    footStyles: { fillColor: [241, 245, 249], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 42 },
      3: { halign: 'center' },
      4: { halign: 'center' },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'right' },
      8: { halign: 'right' },
    },
  });

  return doc;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildOfficeOverallSummaryEmailHtml(input: {
  start: string;
  end: string;
  departmentLabel: string;
  calendarDays: number;
  summaries: OfficeOverallSummaryRow[];
}): string {
  const { start, end, departmentLabel, calendarDays, summaries } = input;
  const totals = computeOfficeOverallGrandTotals(summaries);
  const periodLabel = formatPeriodLabel(start, end);

  const rows = summaries
    .map(
      (s) => `<tr>
        <td>${esc(s.employee.name)}<br/><span style="color:#6b7280;font-size:11px">${esc(
          s.employee.employee_code || '—'
        )} · ${esc(s.employee.department || '—')}</span></td>
        <td style="text-align:center;font-weight:600">${s.presentDays}</td>
        <td style="text-align:center">${s.completeDays || '—'}</td>
        <td style="text-align:center">${s.incompleteDays || '—'}</td>
        <td style="text-align:center">${s.noPunchDays || '—'}</td>
        <td style="text-align:right">${s.totalHours > 0 ? `${s.totalHours.toFixed(1)}h` : '—'}</td>
        <td style="text-align:right;font-weight:600">${s.avgHours > 0 ? s.avgHours.toFixed(2) : '—'}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Office Attendance — Overall Summary</title></head>
<body style="font-family:Segoe UI,Arial,sans-serif;max-width:900px;margin:0 auto;padding:16px;color:#111">
  <h2 style="color:#312e81;margin:0 0 8px">Office Attendance — Overall Summary</h2>
  <p style="margin:0 0 16px;color:#4b5563">
    <strong>Period:</strong> ${esc(periodLabel)} (${esc(start)} → ${esc(end)})<br/>
    <strong>Scope:</strong> ${esc(departmentLabel)}<br/>
    <strong>Employees:</strong> ${summaries.length} · <strong>Calendar days:</strong> ${calendarDays}
  </p>
  <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;margin-bottom:20px">
    <tr style="background:#eef2ff">
      <td><strong>Present days</strong></td><td style="text-align:right">${totals.presentDays}</td>
      <td><strong>Total hours</strong></td><td style="text-align:right">${totals.totalHours.toFixed(1)}h</td>
    </tr>
    <tr>
      <td><strong>Complete days</strong></td><td style="text-align:right">${totals.completeDays}</td>
      <td><strong>Incomplete days</strong></td><td style="text-align:right">${totals.incompleteDays}</td>
    </tr>
    <tr>
      <td><strong>No punch days</strong></td><td colspan="3" style="text-align:right">${totals.noPunchDays}</td>
    </tr>
  </table>
  <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:13px">
    <thead><tr style="background:#f9fafb">
      <th align="left">Employee</th>
      <th align="center">Present</th>
      <th align="center">Complete</th>
      <th align="center">Incomplete</th>
      <th align="center">No punch</th>
      <th align="right">Total Hrs</th>
      <th align="right">Avg Hrs/Day</th>
    </tr></thead>
    <tbody>${rows}</tbody>
    <tfoot><tr style="background:#f1f5f9;font-weight:600">
      <td>TOTAL — ${summaries.length} employee${summaries.length !== 1 ? 's' : ''}</td>
      <td align="center">${totals.presentDays}</td>
      <td align="center">${totals.completeDays || '—'}</td>
      <td align="center">${totals.incompleteDays || '—'}</td>
      <td align="center">${totals.noPunchDays || '—'}</td>
      <td align="right">${totals.totalHours > 0 ? `${(Math.round(totals.totalHours * 100) / 100).toFixed(1)}h` : '—'}</td>
      <td align="right">—</td>
    </tr></tfoot>
  </table>
  <p style="font-size:12px;color:#6b7280;margin-top:16px">
    Present = days with check-in or hours · Complete = check-in and check-out both recorded ·
    Incomplete = check-in only · No punch = calendar days with no attendance row.
  </p>
  <p style="font-size:12px;color:#9ca3af;margin-top:12px">
    Sent from Bait Al Shaar Attendance System. The Overall Summary PDF is attached.
  </p>
</body>
</html>`;
}

export function buildOfficeOverallSummaryWhatsAppMessage(input: {
  start: string;
  end: string;
  departmentLabel: string;
  calendarDays: number;
  summaries: OfficeOverallSummaryRow[];
}): string {
  const { start, end, departmentLabel, calendarDays, summaries } = input;
  const totals = computeOfficeOverallGrandTotals(summaries);
  return [
    'Office Attendance — Overall Summary',
    `Period: ${formatPeriodLabel(start, end)} (${start} → ${end})`,
    `Scope: ${departmentLabel}`,
    `Employees: ${summaries.length} · Calendar days: ${calendarDays}`,
    '',
    `Present days: ${totals.presentDays}`,
    `Complete days: ${totals.completeDays}`,
    `Incomplete days: ${totals.incompleteDays}`,
    `No punch days: ${totals.noPunchDays}`,
    `Total hours: ${(Math.round(totals.totalHours * 100) / 100).toFixed(1)}h`,
    '',
    'Please attach the Overall Summary PDF/Excel saved from the Office Employees page.',
  ].join('\n');
}
