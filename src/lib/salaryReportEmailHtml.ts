import type { SalaryReportEmployee } from '@/app/admin/types/salaryReport';
import type { SalaryReconciliationSummary } from '@/app/admin/types/projectCostReport';
import { formatPeriodLabel } from '@/lib/payrollPeriod';

function fmt(n: number, decimals = 0): string {
  return n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildSalaryReportEmailHtml(input: {
  from: string;
  to: string;
  filterLabel: string;
  viewMode: 'employee' | 'project';
  report: SalaryReportEmployee[];
  summary: SalaryReconciliationSummary;
}): string {
  const { from, to, filterLabel, viewMode, report, summary } = input;
  const periodLabel = formatPeriodLabel(from, to);
  const matched = summary.isMatched;
  const explained = summary.isExplained;
  const awoDeductionDays = summary.employees.reduce(
    (s, e) => s + (e.awoDeductionDays ?? 0),
    0
  );
  const explainedParts: string[] = [];
  if (summary.grandSickLeaveExplainedHours > 0) {
    explainedParts.push(
      `Sick Leave (${summary.grandSickLeaveExplainedHours}h) from ${summary.employees
        .filter((e) => e.sickLeaveExplainedHours > 0.01)
        .sort((a, b) => b.sickLeaveExplainedHours - a.sickLeaveExplainedHours)
        .map(
          (e) =>
            `${e.employeeId} (${e.sickLeaveExplainedHours}h${
              e.sickLeaveDays > 0 ? ` · ${e.sickLeaveDays}d` : ''
            })`
        )
        .join(', ')} — not charged to projects`
    );
  }
  if (summary.grandAwoDeduction > 0) {
    explainedParts.push(
      `AWO deduction (${awoDeductionDays}d · −${fmt(summary.grandAwoDeduction, 2)}) — lowers salary, not a project cost`
    );
  }
  const explainedSummary =
    explainedParts.length > 0
      ? explainedParts.join('; ')
      : 'explained (no attendance fix needed)';

  const employeeRows = [...summary.employees]
    .sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance))
    .map((e) => {
      const reason =
        e.varianceReason === 'sick_leave'
          ? `Sick Leave (${e.sickLeaveExplainedHours}h)`
          : e.varianceReason === 'awo_deduction'
            ? `AWO deduction (${e.awoDeductionDays ?? 0}d)`
            : e.varianceReason === 'mixed'
              ? `SL ${e.sickLeaveExplainedHours}h + missing ${e.unexplainedHours}h`
              : e.varianceReason === 'missing_project_hours'
                ? `Missing project hours (${e.unexplainedHours}h)`
                : e.varianceReason === 'rounding'
                  ? 'Rounding'
                  : '—';
      const effectiveVariance = e.variance + (e.awoDeductionAmount ?? 0);
      const highlight =
        Math.abs(effectiveVariance) > 0.5 || Math.abs(e.hoursVariance) > 0.01
          ? e.varianceReason === 'sick_leave' || e.varianceReason === 'awo_deduction'
            ? ' style="background:#f0f9ff"'
            : ' style="background:#fffbeb"'
          : '';
      return `<tr${highlight}>
        <td>${esc(e.employeeName)}<br/><span style="color:#6b7280;font-size:11px">${esc(e.employeeId)}</span></td>
        <td style="text-align:right">${fmt(e.totalSalary)}</td>
        <td style="text-align:right">${e.projectTotalCost > 0 ? fmt(e.projectTotalCost, 2) : '—'}</td>
        <td style="text-align:right">${e.totalHours}h</td>
        <td style="text-align:right">${e.projectHours > 0 ? `${e.projectHours}h` : '—'}</td>
        <td style="text-align:center">${Math.abs(e.variance) <= 0.5 ? '✓' : fmt(e.variance, 2)}</td>
        <td style="font-size:12px">${esc(reason)}</td>
      </tr>`;
    })
    .join('');

  const projectRows = summary.projects
    .map(
      (p) => `<tr>
        <td>${esc(p.projectName)}</td>
        <td style="text-align:right">${p.totalWorkingHours}</td>
        <td style="text-align:right">${fmt(p.totalBaseValue, 2)}</td>
        <td style="text-align:right">${p.totalOvertimeValue > 0 ? fmt(p.totalOvertimeValue, 2) : '—'}</td>
        <td style="text-align:right;font-weight:600">${fmt(p.totalCost, 2)}</td>
      </tr>`
    )
    .join('');

  const detailNote =
    viewMode === 'project'
      ? `<p>Detailed project breakdown is available in the admin app (${report.length} employee record(s) in period).</p>`
      : '';

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Salary &amp; Project Cost Report</title></head>
<body style="font-family:Segoe UI,Arial,sans-serif;max-width:900px;margin:0 auto;padding:16px;color:#111">
  <h2 style="color:#312e81;margin:0 0 8px">Salary &amp; Project Cost Report</h2>
  <p style="margin:0 0 16px;color:#4b5563">
    <strong>Period:</strong> ${esc(periodLabel)}<br/>
    <strong>Scope:</strong> ${esc(filterLabel)}<br/>
    <strong>View:</strong> ${viewMode === 'project' ? 'By Project' : 'By Employee'}
  </p>
  <table border="1" cellpadding="8" cellspacing="0" style="border-collapse:collapse;width:100%;margin-bottom:20px">
    <tr style="background:#eef2ff">
      <td><strong>Total Salary</strong></td><td style="text-align:right">${fmt(summary.grandTotalSalary)}</td>
      <td><strong>Project Cost</strong></td><td style="text-align:right">${fmt(summary.grandProjectCost, 2)}</td>
    </tr>
    <tr>
      <td><strong>Variance</strong></td>
      <td colspan="3" style="text-align:right;color:${matched ? '#059669' : explained ? '#0369a1' : '#b45309'}">
        ${
          matched
            ? 'Matched ✓'
            : explained
              ? `${fmt(summary.grandVariance, 2)} — ${explainedSummary}`
              : fmt(summary.grandVariance, 2) + ' — check attendance project hours'
        }
      </td>
    </tr>
  </table>
  <h3 style="font-size:14px;color:#374151">By Employee</h3>
  <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:24px">
    <thead><tr style="background:#f9fafb">
      <th align="left">Employee</th>
      <th align="right">Total Salary</th>
      <th align="right">Project Total</th>
      <th align="right">Work Hrs</th>
      <th align="right">Logged Hrs</th>
      <th align="center">Cost Δ</th>
      <th align="left">Reason</th>
    </tr></thead>
    <tbody>${employeeRows}</tbody>
    <tfoot><tr style="background:#f1f5f9;font-weight:600">
      <td>TOTAL</td>
      <td align="right">${fmt(summary.grandTotalSalary)}</td>
      <td align="right">${fmt(summary.grandProjectCost, 2)}</td>
      <td colspan="4"></td>
    </tr></tfoot>
  </table>
  <h3 style="font-size:14px;color:#374151">Project Cost Totals</h3>
  <table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse;width:100%;font-size:13px;margin-bottom:16px">
    <thead><tr style="background:#f9fafb">
      <th align="left">Project</th>
      <th align="right">Work Hrs</th>
      <th align="right">Base</th>
      <th align="right">OT</th>
      <th align="right">Total</th>
    </tr></thead>
    <tbody>${projectRows}</tbody>
  </table>
  ${detailNote}
  <p style="margin-top:24px;font-size:12px;color:#9ca3af">Sent from Bait Al Shaar Attendance System. The full report PDF is attached to this email.</p>
</body>
</html>`;
}

export function buildSalaryReportWhatsAppMessage(input: {
  from: string;
  to: string;
  filterLabel: string;
  summary: SalaryReconciliationSummary;
}): string {
  const period = formatPeriodLabel(input.from, input.to);
  const lines = [
    `Salary & Project Cost Report`,
    `Period: ${period}`,
    `Scope: ${input.filterLabel}`,
    ``,
    `Total Salary: ${fmt(input.summary.grandTotalSalary)}`,
    `Project Cost: ${fmt(input.summary.grandProjectCost, 2)}`,
    input.summary.isMatched
      ? `Status: Matched ✓`
      : input.summary.isExplained
        ? `Variance: ${fmt(input.summary.grandVariance, 2)}${(() => {
            const parts: string[] = [];
            if (input.summary.grandSickLeaveExplainedHours > 0) {
              parts.push(
                `Sick Leave ${input.summary.grandSickLeaveExplainedHours}h from ${input.summary.employees
                  .filter((e) => e.sickLeaveExplainedHours > 0.01)
                  .map((e) => e.employeeId)
                  .join(', ')} — not charged to projects`
              );
            }
            if (input.summary.grandAwoDeduction > 0) {
              const days = input.summary.employees.reduce(
                (s, e) => s + (e.awoDeductionDays ?? 0),
                0
              );
              parts.push(
                `AWO deduction ${days}d −${fmt(input.summary.grandAwoDeduction, 2)} — lowers salary, not a project cost`
              );
            }
            return parts.length > 0 ? ` (${parts.join('; ')})` : '';
          })()}`
        : `Variance: ${fmt(input.summary.grandVariance, 2)} (check attendance project hours)`,
    `Employees: ${input.summary.employeeCount}`,
    ``,
    `Please attach the report PDF (saved from Print / Save as PDF in the admin app).`,
  ];
  return lines.join('\n');
}
