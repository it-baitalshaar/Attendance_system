'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import debounce from 'lodash/debounce';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/redux/store';
import type { DepartmentTheme } from '@/app/constants/themes';
import { noteChipsForDepartment } from '@/app/constants/supervisorNotes';
import { parseNotes } from '@/app/lib/attendanceNotesFormat';
import { useOptionalOvertimeCalendarContext } from '@/app/context/OvertimeCalendarContext';
import { formatWeekendDaysSummary, isWeekendForDepartment } from '@/app/lib/overtimeCalendar';
import type { HomeEmployee } from '@/app/types/home';
import {
  EMPTY_SWIPE_TOUCHES,
  swipeChecklist,
  type SwipeTouchState,
} from '@/app/lib/swipeCardChecklist';
import { NoteChips } from './NoteChips';
import { ProjectHoursEditor, type ProjectNameOverride } from './ProjectHoursEditor';
import {
  ABSENCE_REASONS,
  type AbsenceReason,
  markAttendanceOnlyAbsent,
  markAttendanceOnlyPresent,
  markAttendanceOnlyVacation,
  markHoursEmployeeAbsent,
  markHoursEmployeePresent,
  markHoursEmployeeVacation,
  saveHoursUserNote,
  setAttendanceOnlyAbsenceReason,
  setAttendanceOnlyProjectsText,
  setAttendanceOnlyType,
  setAttendanceOnlyUserNote,
  setHoursAbsenceReason,
  setHoursAttendanceType,
  userNoteFromHoursRecord,
  type PresentSubtype,
} from './supervisorAttendanceActions';

interface SupervisorMobileCardProps {
  employee: HomeEmployee;
  department: string;
  showEntryMode: boolean;
  disabled?: boolean;
  reviewed?: boolean;
  theme: DepartmentTheme;
  projectsOverride?: ProjectNameOverride | null;
  onReviewed: (employeeId: string) => void;
  /**
   * Swipe deck. Working days wait for Confirm & Next. Absent, Vacation, and
   * Sick Leave move on after the reason and note, because hours and overtime
   * do not apply.
   */
  deck?: boolean;
  touches?: SwipeTouchState;
  confirmed?: boolean;
  onTouch?: (patch: Partial<SwipeTouchState>) => void;
  onConfirm?: () => void;
  onEdit?: () => void;
}

function pillClass(label: string) {
  const key = label.toLowerCase();
  if (key === 'not set') return 'bg-black/5 text-theme-accent/80';
  if (key.includes('vacation')) return 'bg-yellow-100 text-yellow-900';
  if (key.includes('sick') || key.includes('absent') || key === 'a') return 'bg-red-100 text-red-800';
  if (key.includes('weekend')) return 'bg-blue-100 text-blue-900';
  if (key.includes('holiday')) return 'bg-amber-100 text-amber-950';
  if (key.includes('half')) return 'bg-orange-100 text-orange-900';
  return 'bg-green-100 text-green-800';
}

export function SupervisorMobileCard({
  employee,
  department,
  showEntryMode,
  disabled,
  reviewed,
  theme,
  projectsOverride,
  onReviewed,
  deck,
  touches = EMPTY_SWIPE_TOUCHES,
  confirmed,
  onTouch,
  onConfirm,
  onEdit,
}: SupervisorMobileCardProps) {
  const dispatch = useDispatch<AppDispatch>();
  const calendar = useOptionalOvertimeCalendarContext();
  const isSaqiya = theme.id === 'saqiya';
  const reduxEmp = useSelector((state: RootState) =>
    state.project.employees.find((emp) => emp.employee_id === employee.employee_id)
  );
  const entry = useSelector((state: RootState) => state.project.attendanceEntries[employee.employee_id]);

  const statusAttendance = showEntryMode
    ? (reduxEmp?.employee_status?.[0]?.status_attendance ?? entry?.status ?? 'present')
    : (entry?.status ?? 'present');
  const statusEmployee = reduxEmp?.employee_status?.[0]?.status_employee ?? '';
  const notes = showEntryMode
    ? (reduxEmp?.employee_status?.[0]?.note ?? entry?.notes ?? null)
    : (entry?.notes ?? null);
  const parsed = parseNotes(showEntryMode ? (entry?.notes ?? notes) : notes);
  const attendanceType = showEntryMode
    ? statusEmployee || 'Present'
    : parsed.attendanceType;
  const projectNote = reduxEmp?.projects?.projectId?.[0]?.note ?? null;
  const userNote = showEntryMode
    ? userNoteFromHoursRecord(reduxEmp?.employee_status?.[0]?.note, projectNote)
    : parsed.userNote;
  const hasProjectRow = (reduxEmp?.projects?.projectId?.length ?? 0) > 0;

  const chips = noteChipsForDepartment(department, theme.id);
  const weekendDays = calendar?.config.weekendDays ?? [];
  const selectedDate = calendar?.selectedDate ?? '';
  const weekendRuleKnown = Boolean(selectedDate) && weekendDays.length > 0;
  const weekendAllowed = !weekendRuleKnown || isWeekendForDepartment(selectedDate, weekendDays);
  const weekendHint = weekendRuleKnown
    ? `Weekend is ${formatWeekendDaysSummary(weekendDays)} for this department`
    : '';

  const [overtimeTypeShown, setOvertimeTypeShown] = useState(false);
  const touchesRef = useRef(touches);
  touchesRef.current = touches;
  const advanceTimer = useRef<number | null>(null);

  const checklistCtx = {
    showEntryMode,
    department,
    statusAttendance,
    attendanceType,
    overtimeEnabled: reduxEmp?.overtime_enabled !== false,
    overtimeTypeShown,
  };
  const checklist = swipeChecklist(checklistCtx, touches);
  const followUp = Boolean(deck) && (statusAttendance === 'absent' || statusAttendance === 'vacation');
  const statusChosen = !deck || touches.status;
  const followUpRef = useRef<HTMLDivElement>(null);

  const clearAdvanceTimer = () => {
    if (advanceTimer.current != null) window.clearTimeout(advanceTimer.current);
    advanceTimer.current = null;
  };

  useEffect(() => () => clearAdvanceTimer(), []);

  const focusFollowUp = () => {
    window.setTimeout(() => {
      followUpRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
  };

  const record = (patch: Partial<SwipeTouchState>, advance: boolean) => {
    if (!deck) {
      onReviewed(employee.employee_id);
      return;
    }
    onEdit?.();
    onTouch?.(patch);
    if (!advance) return;
    const next = { ...EMPTY_SWIPE_TOUCHES, ...touchesRef.current, ...patch };
    const result = swipeChecklist(checklistCtx, next);
    if (result.autoAdvance && result.missing.length === 0) onConfirm?.();
  };

  const appliedSuggestion = useRef<string | null>(null);
  useEffect(() => {
    if (!showEntryMode || disabled || !calendar || calendar.loading) return;
    const key = calendar.selectedDate;
    if (appliedSuggestion.current === key) return;
    const suggested = calendar.suggestedAttendanceStatus;
    if (statusAttendance && statusAttendance !== 'present') {
      appliedSuggestion.current = key;
      return;
    }
    if (statusEmployee === 'Present' || (statusEmployee && statusEmployee !== 'Present')) {
      appliedSuggestion.current = key;
      return;
    }
    if (suggested !== 'Weekend' && suggested !== 'Holiday-Work') return;
    if (suggested === 'Weekend' && !weekendAllowed) {
      appliedSuggestion.current = key;
      return;
    }
    appliedSuggestion.current = key;
    setHoursAttendanceType(dispatch, employee.employee_id, suggested);
  }, [
    showEntryMode,
    disabled,
    calendar,
    calendar?.loading,
    calendar?.selectedDate,
    calendar?.suggestedAttendanceStatus,
    statusAttendance,
    statusEmployee,
    weekendAllowed,
    dispatch,
    employee.employee_id,
  ]);

  const noteCtx = useRef({
    showEntryMode,
    statusAttendance,
    statusEmployee,
    hasProjectRow,
    notes: entry?.notes ?? null,
  });
  noteCtx.current = {
    showEntryMode,
    statusAttendance,
    statusEmployee,
    hasProjectRow,
    notes: entry?.notes ?? null,
  };

  const persistNote = useMemo(
    () =>
      debounce((text: string) => {
        const ctx = noteCtx.current;
        if (ctx.showEntryMode) {
          saveHoursUserNote(dispatch, {
            employeeId: employee.employee_id,
            text,
            isVacation: ctx.statusAttendance === 'vacation',
            absenceReason: ABSENCE_REASONS.includes(ctx.statusEmployee as AbsenceReason)
              ? ctx.statusEmployee
              : '',
            hasProjectRow: ctx.hasProjectRow,
          });
        } else {
          setAttendanceOnlyUserNote(dispatch, employee.employee_id, ctx.notes, text.trim());
        }
      }, 300),
    [dispatch, employee.employee_id]
  );

  useEffect(() => () => persistNote.cancel(), [persistNote]);

  const onNote = (text: string) => {
    const isChip = text === '' || chips.some((chip) => chip === text);
    if (deck) {
      clearAdvanceTimer();
      if (text === '') {
        record({ note: false }, false);
      } else if (chips.some((chip) => chip === text)) {
        record({ note: true }, true);
      } else if (text.trim()) {
        record({ note: true }, false);
        advanceTimer.current = window.setTimeout(() => {
          const next = { ...EMPTY_SWIPE_TOUCHES, ...touchesRef.current, note: true };
          const result = swipeChecklist(checklistCtx, next);
          if (result.autoAdvance && result.missing.length === 0) onConfirm?.();
        }, 700);
      } else {
        record({ note: false }, false);
      }
    } else {
      onReviewed(employee.employee_id);
    }
    if (isChip) {
      persistNote.cancel();
      if (showEntryMode) {
        saveHoursUserNote(dispatch, {
          employeeId: employee.employee_id,
          text,
          isVacation: statusAttendance === 'vacation',
          absenceReason: ABSENCE_REASONS.includes(statusEmployee as AbsenceReason) ? statusEmployee : '',
          hasProjectRow,
        });
      } else {
        setAttendanceOnlyUserNote(dispatch, employee.employee_id, entry?.notes ?? null, text.trim());
      }
      return;
    }
    persistNote(text);
  };

  const subtypeLabel =
    deck && !touches.status
      ? 'Not set'
      : statusAttendance === 'absent'
      ? ABSENCE_REASONS.includes(attendanceType as AbsenceReason)
        ? attendanceType
        : 'Absent'
      : statusAttendance === 'vacation'
        ? 'Vacation'
        : attendanceType && attendanceType !== 'Present'
          ? attendanceType
          : 'Present';

  const projectSummary = (reduxEmp?.projects?.projectId ?? [])
    .map((row, index) => {
      const name = Array.isArray(row.projectName) ? row.projectName[index] || row.projectName[0] : '';
      if (!name) return '';
      const hours = typeof row.hours === 'number' && row.hours > 0 ? `${row.hours}h` : '';
      const ot = typeof row.overtime === 'number' && row.overtime > 0 ? `+${row.overtime} OT` : '';
      return [name, hours, ot].filter(Boolean).join(' ');
    })
    .filter(Boolean)
    .join(' · ');

  const deckReady = !deck || touches.status;
  const showProjects =
    showEntryMode &&
    deckReady &&
    (statusAttendance === 'present' || (statusEmployee === 'Sick Leave' && !deck));
  const showTypes = statusAttendance === 'present' && deckReady;

  const selectSubtype = (type: PresentSubtype) => {
    if (disabled) return;
    if (type === 'Weekend' && !weekendAllowed) return;
    record({ status: true }, false);
    const current = attendanceType === type;
    if (showEntryMode) {
      setHoursAttendanceType(dispatch, employee.employee_id, current ? 'Present' : type);
    } else if (type !== 'Holiday-Work') {
      setAttendanceOnlyType(
        dispatch,
        employee.employee_id,
        entry?.notes ?? null,
        current ? 'Present' : type
      );
    }
  };

  const shell = isSaqiya
    ? 'border-2 border-theme-accent bg-theme-card-bg shadow-[0_8px_24px_rgba(14,76,130,0.08)]'
    : 'border border-[#710D15]/15 bg-white shadow-[0_8px_24px_rgba(113,13,21,0.08)]';

  return (
    <article
      className={`flex flex-col gap-3 rounded-2xl p-3.5 sm:p-4 ${shell} ${
        disabled ? 'pointer-events-none opacity-70' : ''
      }`}
    >
      <header className="order-1 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3
            className={`truncate text-lg font-semibold leading-tight ${
              isSaqiya ? 'text-theme-accent' : 'text-[#710D15]'
            }`}
            style={isSaqiya ? { fontFamily: 'var(--font-heading-en)' } : undefined}
          >
            {employee.name}
          </h3>
          <p className="mt-0.5 font-mono text-xs tracking-wide text-theme-accent/70">{employee.employee_id}</p>
          <p className="mt-1 text-sm text-theme-accent/80">
            {[employee.department || department, employee.position].filter(Boolean).join(' · ')}
          </p>
          {(projectSummary || (!showEntryMode && parsed.projectsText)) && (
            <p className="mt-1 line-clamp-2 text-sm text-theme-accent">
              {projectSummary || parsed.projectsText}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${pillClass(subtypeLabel)}`}>
            {subtypeLabel}
          </span>
          {(deck ? confirmed : reviewed) && (
            <span className="text-[11px] font-medium uppercase tracking-wide text-green-700">
              {deck ? 'Confirmed' : 'Marked'}
            </span>
          )}
        </div>
      </header>

      <div className="order-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          aria-pressed={statusChosen && statusAttendance === 'present'}
          onClick={() => {
            record({ status: true }, false);
            if (showEntryMode) markHoursEmployeePresent(dispatch, employee.employee_id);
            else markAttendanceOnlyPresent(dispatch, employee.employee_id, entry?.notes ?? null);
          }}
          className={`col-span-2 min-h-14 rounded-2xl text-base font-semibold text-white shadow-sm transition active:scale-[0.99] touch-manipulation ${
            statusChosen && statusAttendance === 'present' ? 'bg-green-600 ring-2 ring-green-800 ring-offset-2' : 'bg-green-600/70'
          }`}
        >
          Present
        </button>
        <button
          type="button"
          aria-pressed={statusChosen && statusAttendance === 'absent'}
          onClick={() => {
            record({ status: true }, false);
            if (showEntryMode) markHoursEmployeeAbsent(dispatch, employee.employee_id);
            else markAttendanceOnlyAbsent(dispatch, employee.employee_id, entry?.notes ?? null);
            if (deck) focusFollowUp();
          }}
          className={`min-h-12 rounded-2xl text-sm font-semibold text-white touch-manipulation ${
            statusChosen && statusAttendance === 'absent' ? 'bg-red-600 ring-2 ring-red-800 ring-offset-2' : 'bg-red-600/70'
          }`}
        >
          Absent
        </button>
        <button
          type="button"
          aria-pressed={statusChosen && statusAttendance === 'vacation'}
          onClick={() => {
            record({ status: true }, false);
            if (showEntryMode) markHoursEmployeeVacation(dispatch, employee.employee_id);
            else markAttendanceOnlyVacation(dispatch, employee.employee_id, entry?.notes ?? null);
            if (deck) focusFollowUp();
          }}
          className={`min-h-12 rounded-2xl text-sm font-semibold text-white touch-manipulation ${
            statusChosen && statusAttendance === 'vacation' ? 'bg-yellow-500 ring-2 ring-yellow-700 ring-offset-2' : 'bg-yellow-500/70'
          }`}
        >
          Vacation
        </button>
      </div>

      <div
        ref={followUp ? followUpRef : undefined}
        data-absence-followup={followUp ? statusAttendance : undefined}
        className={
          followUp
            ? 'order-3 rounded-2xl border-2 border-theme-primary/50 bg-theme-subtle/50 p-3'
            : 'contents'
        }
      >
      {followUp && (
        <div className="mb-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-theme-accent/70">
            {statusAttendance === 'absent' ? 'Reason and note' : 'Note'}
          </p>
          <p className="mt-1 text-sm text-theme-accent/80">
            {statusAttendance === 'absent'
              ? 'Hours and overtime don’t apply. Pick a reason and a note — the next person comes up on its own.'
              : 'Hours and overtime don’t apply. Pick a note, or No note — the next person comes up on its own.'}
          </p>
        </div>
      )}

      {statusAttendance === 'absent' && (
        <div className={`${followUp ? 'mb-3' : 'order-3'} flex flex-wrap gap-2`}>
          {ABSENCE_REASONS.map((reason) => {
            const selected = attendanceType === reason;
            return (
              <button
                key={reason}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  record({ status: true, reason: true }, true);
                  if (showEntryMode) setHoursAbsenceReason(dispatch, employee.employee_id, reason);
                  else setAttendanceOnlyAbsenceReason(dispatch, employee.employee_id, entry?.notes ?? null, reason);
                }}
                className={`min-h-11 rounded-full px-3.5 text-sm font-medium touch-manipulation ${
                  selected ? 'bg-red-600 text-white' : 'border border-red-200 bg-red-50 text-red-800'
                }`}
              >
                {reason === 'Absence with excuse'
                  ? 'With excuse'
                  : reason === 'Absence without excuse'
                    ? 'No excuse'
                    : reason}
              </button>
            );
          })}
        </div>
      )}

      {showTypes && (
        <div className="order-3">
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-theme-accent/70">
            Attendance type
          </p>
          {calendar?.holidayNameForDate && (
            <p className="mb-2 rounded-xl border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-950">
              Holiday: <span className="font-semibold">{calendar.holidayNameForDate}</span>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <TypeButton
              label="Weekend"
              selected={attendanceType === 'Weekend'}
              disabled={Boolean(disabled) || !weekendAllowed}
              title={!weekendAllowed ? weekendHint : undefined}
              className={attendanceType === 'Weekend' ? 'bg-blue-600 text-white' : 'bg-blue-50 text-blue-900'}
              onClick={() => selectSubtype('Weekend')}
            />
            {showEntryMode && (
              <TypeButton
                label="Holiday"
                selected={attendanceType === 'Holiday-Work'}
                className={attendanceType === 'Holiday-Work' ? 'bg-amber-500 text-white' : 'bg-amber-50 text-amber-950'}
                onClick={() => selectSubtype('Holiday-Work')}
              />
            )}
            <TypeButton
              label="Half Day AM"
              selected={attendanceType === 'Half Day AM'}
              className={attendanceType === 'Half Day AM' ? 'bg-orange-500 text-white' : 'bg-orange-50 text-orange-900'}
              onClick={() => selectSubtype('Half Day AM')}
            />
            <TypeButton
              label="Half Day PM"
              selected={attendanceType === 'Half Day PM'}
              className={attendanceType === 'Half Day PM' ? 'bg-orange-500 text-white' : 'bg-orange-50 text-orange-900'}
              onClick={() => selectSubtype('Half Day PM')}
            />
          </div>
          {weekendRuleKnown && !weekendAllowed && (
            <p className="mt-1.5 text-xs text-theme-accent/70">{weekendHint}. Weekend can only be selected that day.</p>
          )}
        </div>
      )}

      {showProjects && (
        <div className="order-4">
        <ProjectHoursEditor
          employeeId={employee.employee_id}
          department={department}
          disabled={disabled}
          projectsOverride={projectsOverride}
          trackExplicit={deck ? (field) => record({ [field]: true }, false) : undefined}
          onProjectCleared={
            deck
              ? () => record({ project: false, hours: false, overtime: false, overtimeType: false }, false)
              : undefined
          }
          onOvertimeTypeShown={
            deck ? (shown) => setOvertimeTypeShown((prev) => (prev === shown ? prev : shown)) : undefined
          }
        />
        </div>
      )}

      {!showEntryMode && statusAttendance === 'present' && deckReady && (
        <label className={`block ${deck ? 'order-5' : 'order-4'}`}>
          <span className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-theme-accent/70">
            Projects
          </span>
          <textarea
            rows={2}
            disabled={disabled}
            placeholder="e.g. Project A 4h; Project B 4h"
            value={parsed.projectsText}
            onChange={(e) => {
              if (deck) onEdit?.();
              else onReviewed(employee.employee_id);
              setAttendanceOnlyProjectsText(
                dispatch,
                employee.employee_id,
                entry?.notes ?? null,
                e.target.value.trim()
              );
            }}
            className="w-full rounded-2xl border border-theme-accent/15 bg-white p-3 text-base text-theme-accent"
          />
        </label>
      )}

      {(deckReady || !deck) && (
      <div className={followUp ? '' : 'order-5'}>
        <NoteChips
          chips={chips}
          value={userNote}
          disabled={disabled}
          placeholder={showEntryMode ? 'Your note here please' : 'Optional note'}
          onChange={onNote}
          noneLabel={deck ? 'No note' : undefined}
          noneSelected={Boolean(deck && touches.note && !userNote)}
          onNone={() => {
            clearAdvanceTimer();
            record({ note: true }, true);
            persistNote.cancel();
            if (showEntryMode) {
              saveHoursUserNote(dispatch, {
                employeeId: employee.employee_id,
                text: '',
                isVacation: statusAttendance === 'vacation',
                absenceReason: ABSENCE_REASONS.includes(statusEmployee as AbsenceReason) ? statusEmployee : '',
                hasProjectRow,
              });
            } else {
              setAttendanceOnlyUserNote(dispatch, employee.employee_id, entry?.notes ?? null, '');
            }
          }}
        />
      </div>
      )}
      </div>

      {deck && !checklist.nonWorking && (
        <div className="order-6" data-swipe-checklist>
          <p
            className={`text-sm ${checklist.missing.length === 0 ? 'text-green-800' : 'text-theme-accent'}`}
            data-swipe-missing={checklist.missing.map((row) => row.label).join(' · ')}
          >
            {checklist.missing.length === 0
              ? 'Ready to confirm'
              : `Still needed: ${checklist.missing.map((row) => row.label).join(' · ')}`}
          </p>
          <button
            type="button"
            data-confirm-next
            disabled={disabled || checklist.missing.length > 0}
            onClick={() => onConfirm?.()}
            className="mt-2 min-h-14 w-full rounded-2xl bg-theme-primary text-base font-semibold text-white shadow-sm touch-manipulation disabled:opacity-40"
          >
            Confirm & Next
          </button>
        </div>
      )}
    </article>
  );
}

function TypeButton({
  label,
  selected,
  disabled,
  title,
  className,
  onClick,
}: {
  label: string;
  selected: boolean;
  disabled?: boolean;
  title?: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`min-h-11 rounded-full px-3.5 text-sm font-medium touch-manipulation disabled:cursor-not-allowed disabled:opacity-40 ${className} ${
        selected ? 'ring-2 ring-offset-2 ring-theme-accent/40' : ''
      }`}
    >
      {label}
    </button>
  );
}
