import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { sendMail } from '@/lib/email';
import {
  buildOfficeOverallSummaryEmailHtml,
  buildOfficeOverallSummaryPdf,
  computeOfficeOverallSummaries,
  fetchOfficeMonthlyReport,
  officeOverallSummaryPdfFilename,
} from '@/lib/officeAttendanceReport';
import { formatPeriodLabel } from '@/lib/payrollPeriod';

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function datesInRange(start: string, end: string): string[] {
  const out: string[] = [];
  const cur = new Date(`${start}T00:00:00.000Z`);
  const last = new Date(`${end}T00:00:00.000Z`);
  while (cur <= last) {
    out.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

async function ensureAdmin() {
  const cookieStore = cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Unauthorized', status: 401 as const };
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  if (!profile || (profile as { role?: string }).role !== 'admin') {
    return { error: 'Forbidden', status: 403 as const };
  }
  return { user, supabase };
}

export async function POST(request: Request) {
  try {
    const auth = await ensureAdmin();
    if ('error' in auth) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const { supabase } = auth;

    const body = (await request.json().catch(() => ({}))) as {
      start?: unknown;
      end?: unknown;
      department?: unknown;
    };
    if (!isIsoDate(body.start) || !isIsoDate(body.end)) {
      return NextResponse.json({ error: 'start and end dates are required (YYYY-MM-DD)' }, { status: 400 });
    }
    let start = body.start;
    let end = body.end;
    if (start > end) [start, end] = [end, start];

    const department =
      typeof body.department === 'string' && body.department.trim() ? body.department.trim() : null;

    const { data: emailRows, error: emailErr } = await supabase
      .from('payroll_report_emails')
      .select('email');

    if (emailErr) {
      return NextResponse.json({ error: emailErr.message }, { status: 500 });
    }
    const recipients = (emailRows ?? [])
      .map((r: { email: string }) => r.email)
      .filter(Boolean);
    if (recipients.length === 0) {
      return NextResponse.json(
        { error: 'No recipient emails saved. Add at least one email in the send panel below.' },
        { status: 400 }
      );
    }

    const { results } = await fetchOfficeMonthlyReport(supabase, start, end);
    const filtered = department
      ? results.filter(
          (r) => (r.employee.department || '').trim().toLowerCase() === department.toLowerCase()
        )
      : results;
    if (filtered.length === 0) {
      return NextResponse.json(
        { error: 'No office attendance data for the selected period and department.' },
        { status: 400 }
      );
    }

    const dates = datesInRange(start, end);
    const summaries = computeOfficeOverallSummaries(filtered, dates);
    const departmentLabel = department ?? 'All departments';

    const html = buildOfficeOverallSummaryEmailHtml({
      start,
      end,
      departmentLabel,
      calendarDays: dates.length,
      summaries,
    });

    const doc = buildOfficeOverallSummaryPdf(summaries, start, end, departmentLabel);
    const pdfBuffer = Buffer.from(doc.output('arraybuffer'));
    const pdfFilename = officeOverallSummaryPdfFilename(start, end);

    const periodLabel = formatPeriodLabel(start, end);
    const subject = `Office Attendance — Overall Summary — ${periodLabel}${
      department ? ` — ${department}` : ''
    }`;

    const result = await sendMail({
      to: recipients,
      subject,
      html,
      attachments: [{ filename: pdfFilename, content: pdfBuffer, contentType: 'application/pdf' }],
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error ?? 'Failed to send email' }, { status: 500 });
    }

    return NextResponse.json({ ok: true, sent: recipients.length });
  } catch (err) {
    console.error('[office/send-overall-report]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
