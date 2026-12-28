'use client';

import { useState, useEffect, useCallback } from 'react';
import {
  loadPayrollReportDelivery,
  addPayrollReportEmail,
  deletePayrollReportEmail,
  savePayrollReportWhatsApp,
  EMAIL_REGEX,
  type PayrollReportEmailRow,
} from '../../services/payrollReportDeliveryService';
import {
  buildWhatsAppUrl,
  isValidWhatsAppNumber,
} from '@/lib/payrollReportWhatsApp';
import { buildMailtoUrl } from '@/lib/payrollReportMailto';
import { buildSalaryReportWhatsAppMessage } from '@/lib/salaryReportEmailHtml';
import { formatPeriodLabel } from '@/lib/payrollPeriod';
import type { SalaryReconciliationSummary } from '../../types/projectCostReport';

export type PayrollReportKind = 'salary' | 'attendance' | 'office-overall';

interface PayrollReportDeliveryPanelProps {
  reportKind: PayrollReportKind;
  hasReport: boolean;
  disabled?: boolean;
  from?: string;
  to?: string;
  department?: string | null;
  employeeId?: string | null;
  viewMode?: 'employee' | 'project';
  filterLabel?: string;
  reconciliationSummary?: SalaryReconciliationSummary | null;
  attendanceWhatsApp?: {
    employeeCount: number;
    grandTotalSalary: number;
  };
  onBuildAttendanceWhatsAppMessage?: () => string;
  /** Optional title override (e.g. Office Overall Summary). */
  title?: string;
  /** Optional helper text override. */
  description?: string;
  /** Optional subject override for the email compose window. */
  customSubject?: string;
  /** Custom WhatsApp/email summary builder (used by Office Overall Summary). */
  onBuildCustomWhatsAppMessage?: () => string | null;
  /** Optional server-side email send (sends to the saved recipients with attachment). */
  onSendEmailServer?: () => Promise<{ ok: boolean; sent?: number; error?: string }>;
}

export function PayrollReportDeliveryPanel({
  reportKind,
  hasReport,
  disabled,
  from = '',
  to = '',
  filterLabel = 'All Departments',
  reconciliationSummary = null,
  onBuildAttendanceWhatsAppMessage,
  title = 'Send report (Email & WhatsApp)',
  description,
  customSubject,
  onBuildCustomWhatsAppMessage,
  onSendEmailServer,
}: PayrollReportDeliveryPanelProps) {
  const [emails, setEmails] = useState<PayrollReportEmailRow[]>([]);
  const [whatsappNumber, setWhatsappNumber] = useState('+971527249586');
  const [newEmail, setNewEmail] = useState('');
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [emailError, setEmailError] = useState('');
  const [saveWaStatus, setSaveWaStatus] = useState('');
  const [sendStatus, setSendStatus] = useState('');
  const [sendingServerEmail, setSendingServerEmail] = useState(false);

  const refresh = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const data = await loadPayrollReportDelivery();
      setEmails(data.emails);
      setWhatsappNumber(data.whatsappNumber);
    } catch {
      setEmails([]);
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleAddEmail = async () => {
    const email = newEmail.trim().toLowerCase();
    if (!email) {
      setEmailError('Enter an email address.');
      return;
    }
    if (!EMAIL_REGEX.test(email)) {
      setEmailError('Invalid email format.');
      return;
    }
    if (emails.some((e) => e.email === email)) {
      setEmailError('This email is already in the list.');
      return;
    }
    setEmailError('');
    const { error } = await addPayrollReportEmail(email);
    if (error) {
      setEmailError(error);
      return;
    }
    setNewEmail('');
    await refresh();
  };

  const handleDeleteEmail = async (id: string) => {
    await deletePayrollReportEmail(id);
    await refresh();
  };

  const handleSaveWhatsApp = async () => {
    if (!whatsappNumber.trim()) {
      setSaveWaStatus('Enter a WhatsApp number.');
      setTimeout(() => setSaveWaStatus(''), 2500);
      return;
    }
    if (!isValidWhatsAppNumber(whatsappNumber)) {
      setSaveWaStatus('Invalid number — use e.g. +971527249586.');
      setTimeout(() => setSaveWaStatus(''), 3000);
      return;
    }
    setSaveWaStatus('Saving…');
    const { error } = await savePayrollReportWhatsApp(whatsappNumber);
    setSaveWaStatus(error ? error : 'Saved.');
    setTimeout(() => setSaveWaStatus(''), 2500);
  };

  const buildSummaryMessage = (): string | null => {
    if (onBuildCustomWhatsAppMessage) {
      return onBuildCustomWhatsAppMessage();
    }
    if (reportKind === 'salary' && reconciliationSummary) {
      return buildSalaryReportWhatsAppMessage({ from, to, filterLabel, summary: reconciliationSummary });
    }
    if (reportKind === 'attendance' && onBuildAttendanceWhatsAppMessage) {
      return onBuildAttendanceWhatsAppMessage();
    }
    return null;
  };

  const buildSubject = (): string => {
    if (customSubject) return customSubject;
    const periodLabel = formatPeriodLabel(from, to);
    if (reportKind === 'salary') return `Salary & Project Cost Report — ${periodLabel}`;
    if (reportKind === 'attendance') return `Attendance Report — ${periodLabel}`;
    return `Office Attendance — Overall Summary — ${periodLabel}`;
  };

  const summaryMessage = buildSummaryMessage();
  const whatsappNumberValid = isValidWhatsAppNumber(whatsappNumber);
  const canSend = hasReport && !disabled;
  const emailReady = canSend && emails.length > 0 && !loadingSettings && !!from && !!to;
  const mailtoHref =
    emailReady && summaryMessage
      ? buildMailtoUrl(
          emails.map((e) => e.email),
          buildSubject(),
          summaryMessage
        )
      : '';
  const whatsappHref =
    canSend && summaryMessage && whatsappNumberValid
      ? buildWhatsAppUrl(whatsappNumber, summaryMessage)
      : '';

  const flashStatus = (message: string, ms = 6000) => {
    setSendStatus(message);
    setTimeout(() => setSendStatus(''), ms);
  };

  const handleSendEmailServer = async () => {
    if (!onSendEmailServer || !canSend) return;
    setSendingServerEmail(true);
    setSendStatus('Sending email…');
    try {
      const result = await onSendEmailServer();
      if (result.ok) {
        flashStatus(
          `Email sent to ${result.sent ?? emails.length} recipient${
            (result.sent ?? emails.length) !== 1 ? 's' : ''
          } with the report PDF attached.`
        );
      } else {
        flashStatus(result.error ?? 'Failed to send email.');
      }
    } catch (err) {
      flashStatus(err instanceof Error ? err.message : 'Failed to send email.');
    } finally {
      setSendingServerEmail(false);
    }
  };

  const handleCopySummary = async () => {
    if (!summaryMessage) {
      flashStatus('Generate the report first.');
      return;
    }
    try {
      await navigator.clipboard.writeText(summaryMessage);
      flashStatus('Summary copied — paste it in WhatsApp, email, or anywhere else.');
    } catch {
      flashStatus('Could not copy the summary. Select and copy it manually.');
    }
  };

  return (
    <div className="mt-6 p-4 rounded-lg border border-gray-200 bg-gray-50/80">
      <h3 className="text-sm font-semibold text-gray-800 mb-1">{title}</h3>
      <p className="text-xs text-gray-500 mb-4">
        {description ?? (
          <>
            <strong>1.</strong> Use <strong>Print / Save as PDF</strong> to save the report.{' '}
            <strong>2.</strong> Send email / Open email or Open WhatsApp below.{' '}
            <strong>3.</strong> Attach the PDF in your email or chat before sending. Recipient emails
            and the WhatsApp number are saved here for reuse each month.
          </>
        )}
      </p>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-1">Saved recipient emails</label>
        {loadingSettings ? (
          <p className="text-sm text-gray-400">Loading…</p>
        ) : (
          <ul className="space-y-1 mb-2">
            {emails.length === 0 ? (
              <li className="text-sm text-gray-500">No emails yet — add one below.</li>
            ) : (
              emails.map((row) => (
                <li
                  key={row.id}
                  className="flex items-center justify-between py-1.5 px-2 rounded bg-white border border-gray-100 text-sm"
                >
                  <span>{row.email}</span>
                  <button
                    type="button"
                    onClick={() => handleDeleteEmail(row.id)}
                    className="text-red-600 hover:underline text-xs"
                  >
                    Delete
                  </button>
                </li>
              ))
            )}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="email"
            value={newEmail}
            onChange={(e) => {
              setNewEmail(e.target.value);
              setEmailError('');
            }}
            placeholder="finance@company.com"
            className="border rounded px-3 py-2 w-64 max-w-full text-sm"
          />
          <button
            type="button"
            onClick={handleAddEmail}
            className="bg-indigo-600 text-white px-3 py-2 rounded text-sm hover:bg-indigo-700"
          >
            + Add email
          </button>
        </div>
        {emailError && <p className="text-red-500 text-xs mt-1">{emailError}</p>}
      </div>

      <div className="mb-4">
        <label className="block text-sm font-medium mb-1">WhatsApp recipient</label>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="tel"
            value={whatsappNumber}
            onChange={(e) => setWhatsappNumber(e.target.value)}
            placeholder="+971527249586"
            className={`border rounded px-3 py-2 w-48 max-w-full text-sm ${
              whatsappNumber.trim() && !whatsappNumberValid ? 'border-red-400' : ''
            }`}
          />
          <button
            type="button"
            onClick={handleSaveWhatsApp}
            className="px-3 py-2 text-sm rounded border border-gray-300 bg-white hover:bg-gray-50"
          >
            Save number
          </button>
          {saveWaStatus && <span className="text-xs text-gray-600">{saveWaStatus}</span>}
        </div>
        {whatsappNumber.trim() && !whatsappNumberValid ? (
          <p className="text-xs text-red-500 mt-1">
            Enter a valid WhatsApp number (e.g. +971527249586 or 0527249586).
          </p>
        ) : (
          <p className="text-xs text-gray-400 mt-1">Default: +971527249586. Edit and save to change.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {onSendEmailServer && (
          <button
            type="button"
            onClick={handleSendEmailServer}
            disabled={!emailReady || sendingServerEmail}
            className="px-4 py-2 text-sm rounded bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40 font-medium"
          >
            {sendingServerEmail ? 'Sending…' : 'Send email'}
          </button>
        )}
        {emailReady && mailtoHref ? (
          <a
            href={mailtoHref}
            onClick={() =>
              flashStatus('Email app opened — attach the PDF you saved from Print / Save as PDF.')
            }
            className={
              onSendEmailServer
                ? 'px-4 py-2 text-sm rounded border border-emerald-600 bg-white text-emerald-700 hover:bg-emerald-50 font-medium'
                : 'px-4 py-2 text-sm rounded bg-emerald-600 text-white hover:bg-emerald-700 font-medium'
            }
          >
            Open email
          </a>
        ) : (
          <button
            type="button"
            disabled
            className="px-4 py-2 text-sm rounded bg-emerald-600 text-white opacity-40 font-medium cursor-not-allowed"
          >
            Open email
          </button>
        )}
        {whatsappHref ? (
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              flashStatus('WhatsApp opened — attach the PDF you saved from Print / Save as PDF.')
            }
            className="px-4 py-2 text-sm rounded bg-[#25D366] text-white hover:opacity-90 font-medium"
          >
            Open WhatsApp
          </a>
        ) : (
          <button
            type="button"
            disabled
            className="px-4 py-2 text-sm rounded bg-[#25D366] text-white opacity-40 font-medium cursor-not-allowed"
          >
            Open WhatsApp
          </button>
        )}
        <button
          type="button"
          onClick={handleCopySummary}
          disabled={!summaryMessage}
          className="px-3 py-2 text-sm rounded border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40"
        >
          Copy summary
        </button>
      </div>
      {sendStatus && <p className="mt-2 text-sm text-gray-700">{sendStatus}</p>}
      {!hasReport && (
        <p className="mt-2 text-xs text-amber-700">Generate the report first, then send.</p>
      )}
    </div>
  );
}
