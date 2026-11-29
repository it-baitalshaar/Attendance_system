'use client';

import { useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/redux/store';
import { overtime_hours, removeProjectFromEmployee, setTotalProject } from '@/redux/slice';
import { OvertimeHoursFields } from '@/app/component/OvertimeHoursFields';
import { useOptionalOvertimeCalendarContext } from '@/app/context/OvertimeCalendarContext';
import { useProjectOvertimeCalendarSync } from '@/app/hooks/useProjectOvertimeCalendarSync';
import { isLeaveAttendanceType } from '@/app/lib/attendanceSubmissionValidation';
import { maxRegularHoursForStatus } from '@/app/lib/employeeRegularHours';
import {
  fetchConstructionProjectNames,
  fetchMaintenanceProjectNames,
  fetchOtherProjectNames,
} from '@/app/lib/fetchAttendanceProjects';
import { DEFAULT_OVERTIME_TYPE, normalizeOvertimeType } from '@/app/constants/overtime';
import { HourStepper } from './HourStepper';
import {
  applySingleProjectBaseHours,
  commitRegularHours,
  selectConstructionProject,
  selectMaintenanceProject,
  selectOtherProject,
} from './supervisorAttendanceActions';

export type ProjectKind = 'construction' | 'maintenance' | 'customer';

export interface ProjectNameOverride {
  construction: string[];
  maintenance: string[];
  customer: string[];
}

interface ProjectHoursEditorProps {
  employeeId: string;
  department: string;
  disabled?: boolean;
  /** Skip Supabase and show these names. Used by the screenshot preview only. */
  projectsOverride?: ProjectNameOverride | null;
  /** Swipe deck. Marks a field the supervisor actually tapped. */
  trackExplicit?: (field: 'project' | 'hours' | 'overtime' | 'overtimeType') => void;
  onProjectCleared?: () => void;
  onOvertimeTypeShown?: (shown: boolean) => void;
}

function projectLabel(projectName: string[] | undefined, index: number): string {
  if (!projectName?.length) return '';
  return projectName[index] || projectName.find((name) => name) || '';
}

function ProjectRow({
  employeeId,
  department,
  index,
  kind,
  names,
  disabled,
  onlyRow,
  onKind,
  trackExplicit,
  onProjectCleared,
  onOvertimeTypeShown,
}: {
  employeeId: string;
  department: string;
  index: number;
  kind: ProjectKind;
  names: string[];
  disabled?: boolean;
  onlyRow: boolean;
  onKind: (kind: ProjectKind) => void;
  trackExplicit?: (field: 'project' | 'hours' | 'overtime' | 'overtimeType') => void;
  onProjectCleared?: () => void;
  onOvertimeTypeShown?: (shown: boolean) => void;
}) {
  const dispatch = useDispatch<AppDispatch>();
  const calendar = useOptionalOvertimeCalendarContext();
  useProjectOvertimeCalendarSync(employeeId, index);
  const [filter, setFilter] = useState('');
  const [listOpen, setListOpen] = useState(false);

  const employee = useSelector((state: RootState) =>
    state.project.employees.find((emp) => emp.employee_id === employeeId)
  );
  const leftHours = useSelector((state: RootState) => state.project.leftHours);
  const row = employee?.projects?.projectId?.[index];
  const statusEmployee = employee?.employee_status?.[0]?.status_employee ?? '';
  const statusAttendance = employee?.employee_status?.[0]?.status_attendance ?? '';
  const overtimeAllowed = employee?.overtime_enabled !== false;
  const selected = projectLabel(row?.projectName, index);

  useEffect(() => {
    if (!selected) setListOpen(true);
  }, [selected]);
  const baseHours = maxRegularHoursForStatus(statusEmployee);
  const isLeave = isLeaveAttendanceType(statusEmployee);

  useEffect(() => {
    if (overtimeAllowed) return;
    dispatch(
      overtime_hours({
        overtime_Hours: 0,
        employee_id: employeeId,
        project_index: index,
        overtime_type: 'normal',
      })
    );
  }, [overtimeAllowed, dispatch, employeeId, index]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const pool = names.filter((name) => !q || name.toLowerCase().includes(q));
    if (selected && !pool.includes(selected)) return [selected, ...pool];
    return pool;
  }, [names, filter, selected]);

  const choose = (name: string) => {
    if (disabled) return;
    const overtimeType =
      calendar && !calendar.loading ? calendar.resolveDefault(statusEmployee) : DEFAULT_OVERTIME_TYPE;
    if (kind === 'construction') {
      selectConstructionProject(dispatch, {
        employeeId,
        projectIndex: index,
        projectName: name,
        baseHours,
        overtimeType,
      });
    } else if (kind === 'maintenance') {
      selectMaintenanceProject(dispatch, {
        employeeId,
        projectIndex: index,
        projectName: name,
        department,
        statusEmployee,
        overtimeType,
      });
    } else {
      selectOtherProject(dispatch, {
        employeeId,
        projectIndex: index,
        projectName: name,
        overtimeType,
      });
      if (onlyRow) {
        applySingleProjectBaseHours(dispatch, {
          employeeId,
          projectIndex: index,
          hours: baseHours,
        });
      }
    }
    trackExplicit?.('project');
    if (
      department.trim().toLowerCase() === 'construction' ||
      statusEmployee === 'Weekend' ||
      statusEmployee === 'Holiday-Work' ||
      (kind === 'customer' && onlyRow)
    ) {
      trackExplicit?.('hours');
    }
  };

  const halfDay = statusEmployee === 'Half Day AM' || statusEmployee === 'Half Day PM';
  const showManualHours =
    statusAttendance === 'present' &&
    ((kind === 'maintenance' && department !== 'Construction') || kind === 'customer') &&
    (statusEmployee === 'Present' || (halfDay && Boolean(trackExplicit)));

  const storedHours = typeof row?.hours === 'number' && row.hours > 0 ? row.hours : 0;
  const hourQuick = [4, 6, 8, baseHours].filter((n, i, arr) => n > 0 && n <= 12 && arr.indexOf(n) === i);

  const showOvertime = Boolean(selected) && overtimeAllowed && !isLeave;
  const overtimeMax = kind === 'customer' ? 4 : 12;
  const overtimeChoices = Array.from({ length: overtimeMax + 1 }, (_, i) => i);

  const kindButtons: { id: ProjectKind; label: string }[] =
    department === 'Construction'
      ? [
          { id: 'construction', label: 'Construction · مقاولات' },
          { id: 'maintenance', label: 'Maintenance · صيانة' },
        ]
      : [
          { id: 'maintenance', label: 'Maintenance · صيانة' },
          { id: 'construction', label: 'Construction · مقاولات' },
          { id: 'customer', label: 'Other · مشاريع اخرى' },
        ];

  return (
    <div className="rounded-2xl border border-theme-accent/10 bg-white/80 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-theme-accent">Project {index + 1}</p>
        {selected && !disabled && (
          <button
            type="button"
            onClick={() => {
              dispatch(removeProjectFromEmployee({ employee_id: employeeId, project_index: index }));
              onProjectCleared?.();
            }}
            className="min-h-10 rounded-full px-3 text-sm font-medium text-red-700 touch-manipulation"
          >
            Remove
          </button>
        )}
      </div>
      <div className="mb-2 flex flex-wrap gap-2">
        {kindButtons.map((btn) => (
          <button
            key={btn.id}
            type="button"
            disabled={disabled}
            aria-pressed={kind === btn.id}
            onClick={() => onKind(btn.id)}
            className={`min-h-11 rounded-full px-3 text-sm font-medium touch-manipulation ${
              kind === btn.id
                ? 'bg-[#710D15] text-white'
                : 'border border-theme-accent/15 bg-white text-theme-accent'
            }`}
          >
            {btn.label}
          </button>
        ))}
      </div>
      {selected && !listOpen ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => setListOpen(true)}
          className="mb-2 flex min-h-12 w-full items-center justify-between rounded-2xl bg-theme-primary px-3 text-left text-sm font-medium text-theme-white touch-manipulation"
        >
          <span className="truncate">{selected}</span>
          <span className="ml-2 shrink-0 text-xs uppercase tracking-wide text-white/80">Change</span>
        </button>
      ) : (
        <>
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        disabled={disabled}
        placeholder="Find a project"
        className="mb-2 w-full min-h-11 rounded-xl border border-theme-accent/15 bg-white px-3 text-base text-theme-accent"
      />
      <div className="flex max-h-40 flex-wrap gap-2 overflow-y-auto">
        {visible.length === 0 && (
          <p className="text-sm text-theme-accent/70">No projects match.</p>
        )}
        {visible.map((name) => {
          const isOn = selected === name;
          return (
            <button
              key={name}
              type="button"
              disabled={disabled}
              aria-pressed={isOn}
              onClick={() => choose(name)}
              className={`min-h-11 max-w-full rounded-full px-3.5 text-left text-sm font-medium touch-manipulation ${
                isOn
                  ? 'bg-theme-primary text-theme-white shadow-sm'
                  : 'border border-theme-accent/15 bg-theme-subtle text-theme-accent'
              }`}
            >
              {name}
          </button>
        );
        })}
      </div>
        </>
      )}
      {selected && (
        <p className="mt-2 text-sm text-theme-accent">
          Regular hours on this project:{' '}
          <span className="font-semibold tabular-nums">{storedHours || '—'}</span>
        </p>
      )}
      {selected && Math.abs(storedHours - baseHours) > 0.01 && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            applySingleProjectBaseHours(dispatch, {
              employeeId,
              projectIndex: index,
              hours: baseHours,
            });
            trackExplicit?.('hours');
          }}
          className="mt-2 min-h-11 rounded-full bg-theme-subtle px-3.5 text-sm font-medium text-theme-accent touch-manipulation"
        >
          Set {baseHours}h for this day
        </button>
      )}
      {showManualHours && selected && (
        <div className="mt-3">
          <HourStepper
            label="Regular hours"
            value={storedHours}
            min={1}
            max={8}
            quick={hourQuick.filter((n) => n <= 8 && n >= 1)}
            disabled={disabled}
            onChange={(hours) => {
              commitRegularHours(dispatch, {
                employeeId,
                projectIndex: index,
                hours,
                leftHours,
              });
              trackExplicit?.('hours');
            }}
          />
        </div>
      )}
      {trackExplicit && showOvertime && (
        <button
          type="button"
          data-no-overtime
          disabled={disabled}
          onClick={() => {
            dispatch(
              overtime_hours({
                overtime_Hours: 0,
                employee_id: employeeId,
                project_index: index,
                overtime_type: normalizeOvertimeType(row?.overtime_type),
              })
            );
            trackExplicit('overtime');
          }}
          className="mt-3 min-h-11 rounded-full border border-theme-accent/15 bg-white px-3.5 text-sm font-semibold text-theme-accent touch-manipulation"
        >
          No overtime
        </button>
      )}
      <OvertimeHoursFields
        employee_id={employeeId}
        project_index={index}
        show={showOvertime}
        variant="chips"
        hourChoices={overtimeChoices}
        hoursPlaceholder="Overtime hours"
        hoursSelectChildren={null}
        onChipsChange={
          trackExplicit
            ? (kind) => trackExplicit(kind === 'hours' ? 'overtime' : 'overtimeType')
            : undefined
        }
        onChipsControls={
          onOvertimeTypeShown
            ? (controls) => onOvertimeTypeShown(Boolean(showOvertime) && controls.showType)
            : undefined
        }
      />
    </div>
  );
}

export function ProjectHoursEditor({
  employeeId,
  department,
  disabled,
  projectsOverride,
  trackExplicit,
  onProjectCleared,
  onOvertimeTypeShown,
}: ProjectHoursEditorProps) {
  const dispatch = useDispatch<AppDispatch>();
  const employee = useSelector((state: RootState) =>
    state.project.employees.find((emp) => emp.employee_id === employeeId)
  );
  const savedCount = employee?.projects?.projectId?.length ?? 0;
  const [rowCount, setRowCount] = useState(1);

  useEffect(() => {
    setRowCount((current) => Math.min(5, Math.max(current, savedCount || 1)));
  }, [savedCount]);

  const [kinds, setKinds] = useState<ProjectKind[]>(() => [
    department === 'Maintenance' ? 'maintenance' : 'construction',
  ]);
  const [lists, setLists] = useState<ProjectNameOverride>({
    construction: projectsOverride?.construction ?? [],
    maintenance: projectsOverride?.maintenance ?? [],
    customer: projectsOverride?.customer ?? [],
  });
  const [loading, setLoading] = useState(!projectsOverride);

  useEffect(() => {
    dispatch(setTotalProject(rowCount));
  }, [dispatch, rowCount]);

  useEffect(() => {
    if (projectsOverride) {
      setLists(projectsOverride);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      fetchConstructionProjectNames(),
      fetchMaintenanceProjectNames(),
      fetchOtherProjectNames(),
    ])
      .then(([construction, maintenance, customer]) => {
        if (cancelled) return;
        setLists({ construction, maintenance, customer });
      })
      .catch(() => {
        if (!cancelled) setLists({ construction: [], maintenance: [], customer: [] });
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [projectsOverride]);

  const namesFor = (kind: ProjectKind) =>
    kind === 'construction' ? lists.construction : kind === 'maintenance' ? lists.maintenance : lists.customer;

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-theme-accent/70">Projects & hours</p>
      {loading && <p className="text-sm text-theme-accent/70">Loading projects…</p>}
      {Array.from({ length: rowCount }, (_, index) => (
        <ProjectRow
          key={index}
          employeeId={employeeId}
          department={department}
          index={index}
          kind={kinds[index] ?? (department === 'Maintenance' ? 'maintenance' : 'construction')}
          names={namesFor(kinds[index] ?? (department === 'Maintenance' ? 'maintenance' : 'construction'))}
          disabled={disabled}
          onlyRow={rowCount === 1}
          trackExplicit={trackExplicit}
          onProjectCleared={onProjectCleared}
          onOvertimeTypeShown={onOvertimeTypeShown}
          onKind={(kind) =>
            setKinds((prev) => {
              const next = [...prev];
              next[index] = kind;
              return next;
            })
          }
        />
      ))}
      {rowCount < 5 && !disabled && (
        <button
          type="button"
          onClick={() => setRowCount((n) => Math.min(5, n + 1))}
          className="min-h-11 w-full rounded-2xl border border-dashed border-theme-accent/25 text-sm font-medium text-theme-accent touch-manipulation"
        >
          Add another project
        </button>
      )}
    </div>
  );
}
