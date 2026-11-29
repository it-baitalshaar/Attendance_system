/**
 * What a swipe card still needs before it can move on.
 * Touches are UI-only: a value already sitting in Redux (default Present,
 * a loaded row, a weekend suggestion) does not count.
 * The saved attendance payload is unchanged.
 */

export type SwipeTouchField =
  | 'status'
  | 'reason'
  | 'project'
  | 'hours'
  | 'overtime'
  | 'overtimeType'
  | 'note';

export interface SwipeTouchState {
  status: boolean;
  reason: boolean;
  project: boolean;
  hours: boolean;
  overtime: boolean;
  overtimeType: boolean;
  note: boolean;
}

export const EMPTY_SWIPE_TOUCHES: SwipeTouchState = {
  status: false,
  reason: false,
  project: false,
  hours: false,
  overtime: false,
  overtimeType: false,
  note: false,
};

export interface SwipeChecklistContext {
  /** Construction and Maintenance. Saqiya is attendance-only and has no hours. */
  showEntryMode: boolean;
  department: string;
  /** `present` | `absent` | `vacation` */
  statusAttendance: string;
  /** `status_employee`, or the notes attendance type on Saqiya. */
  attendanceType: string;
  overtimeEnabled: boolean;
  /** True when the overtime type chips are actually on screen. */
  overtimeTypeShown: boolean;
}

export interface SwipeRequirement {
  id: SwipeTouchField;
  label: string;
  met: boolean;
}

export interface SwipeChecklist {
  /**
   * Absent, vacation, and the absence reasons (Sick Leave, with excuse,
   * without excuse). Classic does not require hours or overtime on these.
   */
  nonWorking: boolean;
  /** Slide to the next person as soon as every line is met. No Confirm tap. */
  autoAdvance: boolean;
  requirements: SwipeRequirement[];
  missing: SwipeRequirement[];
}

/**
 * Construction writes the day's regular hours in the same action as the
 * project (8h, or 4.5 / 3.5 on a half day). Maintenance does that for
 * Weekend and Holiday-Work (8h). Other working days on Maintenance ask
 * for an explicit hours tap, matching the classic hours dropdown.
 */
export function regularHoursFollowProject(department: string, attendanceType: string): boolean {
  if (department.trim().toLowerCase() === 'construction') return true;
  return attendanceType === 'Weekend' || attendanceType === 'Holiday-Work';
}

export function isNonWorkingSwipeStatus(statusAttendance: string, attendanceType: string): boolean {
  const status = (statusAttendance || '').trim().toLowerCase();
  if (status === 'absent' || status === 'vacation') return true;
  return (
    attendanceType === 'Sick Leave' ||
    attendanceType === 'Absence with excuse' ||
    attendanceType === 'Absence without excuse'
  );
}

export function swipeChecklist(ctx: SwipeChecklistContext, touches: SwipeTouchState): SwipeChecklist {
  const nonWorking = isNonWorkingSwipeStatus(ctx.statusAttendance, ctx.attendanceType);

  if (!touches.status) {
    const requirements: SwipeRequirement[] = [{ id: 'status', label: 'Status', met: false }];
    return { nonWorking, autoAdvance: false, requirements, missing: requirements };
  }

  const requirements: SwipeRequirement[] = [{ id: 'status', label: 'Status', met: true }];

  if (nonWorking) {
    if ((ctx.statusAttendance || '').trim().toLowerCase() === 'absent') {
      requirements.push({ id: 'reason', label: 'Absence reason', met: touches.reason });
    }
    requirements.push({ id: 'note', label: 'Note or No note', met: touches.note });
    const missing = requirements.filter((row) => !row.met);
    return { nonWorking: true, autoAdvance: true, requirements, missing };
  }

  if (ctx.showEntryMode) {
    requirements.push({ id: 'project', label: 'Project', met: touches.project });
    if (!regularHoursFollowProject(ctx.department, ctx.attendanceType)) {
      requirements.push({ id: 'hours', label: 'Regular hours', met: touches.hours });
    }
    if (ctx.overtimeEnabled && touches.project) {
      requirements.push({
        id: 'overtime',
        label: 'Overtime or No overtime',
        met: touches.overtime,
      });
      if (ctx.overtimeTypeShown) {
        requirements.push({
          id: 'overtimeType',
          label: 'Overtime type',
          met: touches.overtimeType,
        });
      }
    }
  }

  requirements.push({ id: 'note', label: 'Note or No note', met: touches.note });
  const missing = requirements.filter((row) => !row.met);
  return { nonWorking: false, autoAdvance: false, requirements, missing };
}
