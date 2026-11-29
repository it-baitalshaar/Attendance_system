'use client'
import React, { useState, useEffect, useCallback } from 'react';
import Checkbox from './CheckBox';
import ConstrDropdown from './CostrDropdown';
import MaintenanceDropdown from './MaintenanceDropdown';
import { useDispatch, useSelector } from 'react-redux';
import { AppDispatch, RootState } from '@/redux/store';
import { setTotalProject, setLeftHours, setAttendanceStatus, setEmployeesStatus, add_notes, Add_notes_to_cases_without_projects, setAttendanceEntry, setAttendanceNotes, removeProjectFromEmployee } from '@/redux/slice';
import OthersComponents from './OthersComponent';
import debounce from 'lodash/debounce';
import { OVERTIME_TYPE_LABELS, normalizeOvertimeType } from '@/app/constants/overtime';
import { useOptionalOvertimeCalendarContext } from '@/app/context/OvertimeCalendarContext';
import { isWeekendForDepartment, formatWeekendDaysSummary } from '@/app/lib/overtimeCalendar';

interface Employee {
  id: string;
  name: string;
  employee_id:string
  position:string
}

interface EmployeeCardProps {
  employee: Employee;
  /** When true, hide the Standard/Customize checkboxes (page already has mode selector). */
  hideModeToggle?: boolean;
  /** When true, card behaves in Customize mode (show projects section) when present. */
  isCustomizeFromParent?: boolean;
  /** When true, card is read-only (e.g. after submission). */
  disabled?: boolean;
  /** Initial status from Standard mode so Customize shows the same selection. */
  initialStatus?: 'present' | 'absent' | 'vacation';
  /** Initial notes from Standard mode so Customize shows the same note. */
  initialNotes?: string | null;
  /** When true, show "How many projects" when Present (for Standard mode – same as Customize). */
  showProjectsWhenPresent?: boolean;
  themeId?: 'default' | 'saqiya';
}

interface EmployeeManagerProps {
  employees: Employee[];
}

interface ProjectData {
  project: string;
  hours: string;
}

interface employee_status {
  status_attendance: string | null
  status_employee: string | null
}

interface Project {
  type: string | null;
  hours?: number;
}

const EmployeeCard: React.FC<EmployeeCardProps> = ({ employee, hideModeToggle = false, isCustomizeFromParent = false, disabled = false, initialStatus, initialNotes, showProjectsWhenPresent = false, themeId }) => {
  const [isAttend, setIsAttend] = useState<boolean>(initialStatus === 'present');
  const [isStandar, setIsStandar] = useState<boolean>(true);
  const [isCustomize, setIsCustomize] = useState<boolean>(false);
  const [isAbsent, setIsAbsent] = useState<boolean>(initialStatus === 'absent');
  const [ishold, setIshold] = useState<boolean>(initialStatus === 'vacation');
  const [isConstruction, setIsconstructions] = useState<boolean>(false);
  const [isMaintenance, setIsmaintenance] = useState<boolean>(false);
  const [isBoth, setIsBoth] = useState<boolean>(false);
  const [isCustomer, setIsCustomer] = useState<boolean>(false);
  const [project, setProject] = useState<boolean>(false);
  const [attendance, setAttendance] = useState<string | undefined>(initialStatus === 'present' ? 'Present' : undefined);
  const [weekendSelected, setWeekendSelected] = useState(false);
  const [holidaySelected, setHolidaySelected] = useState(false);
  const [halfDayAMSelected, setHalfDayAMSelected] = useState(false);
  const [halfDayPMSelected, setHalfDayPMSelected] = useState(false);
  const [absenceReason, setAbsenceReason] = useState('');
  const [overtimeHours, setOvertimeHours] = useState<number | null>(null);
  let   [inputHours, setInputHours] = useState<number | 0>(0);
  const [workingHours, setworkingHours] = useState<number | null>(null);
  const [notes, setNotes] = useState(initialNotes ?? '');
  const [isHold, setIsHold] = useState(false);
  const [selectedProjects, setSelectedProjects] = useState<ProjectData[]>([]);  // Store selected projects
  const [staus, setStatus] = useState<employee_status>();  // Store selected projects

  const dispatch = useDispatch<AppDispatch>();

  const left_Hours = useSelector((state: RootState) =>
    state.project.leftHours
  );
  const department = useSelector((state: RootState) => state.project.department);
  const employees_statis = useSelector((state: RootState) => state.project.employees);
  const employeesStatisRef = React.useRef(employees_statis);
  employeesStatisRef.current = employees_statis;
  const calendar = useOptionalOvertimeCalendarContext();

  // Weekend is only selectable on the department's configured weekend days.
  // Fail open when the calendar is unavailable or has no weekend configured.
  const weekendRuleKnown =
    Boolean(calendar?.selectedDate) && (calendar?.config.weekendDays.length ?? 0) > 0;
  const weekendSelectionAllowed =
    !weekendRuleKnown ||
    isWeekendForDepartment(calendar!.selectedDate, calendar!.config.weekendDays);

  useEffect(() => {
    if (department !== 'Construction') {
      setIsStandar(false);
      return;
    }
    // Standard is the Construction UI default. Do not write Present over a mark
    // that is already in Redux — mounting this card (for example after switching
    // from the phone layout) must not change Absent, Vacation, or a subtype.
    setIsStandar(true);
    setIsCustomize(false);
    const stored = employeesStatisRef.current.find((row) => row.employee_id === employee.employee_id);
    const statusRow = stored?.employee_status?.[0];
    if (statusRow?.status_attendance || statusRow?.status_employee) return;
    dispatch(setAttendanceStatus({ status: 'present', employee_id: employee.employee_id }));
    dispatch(setEmployeesStatus({ status: 'Present', employee_id: employee.employee_id }));
  }, [department, employee.employee_id, dispatch]);

  // Sync from server/parent: when initialStatus/initialNotes are provided, keep card state and Redux in sync.
  // When absent, do NOT overwrite status_employee here so the "Reason for Absence" dropdown value is preserved.
  useEffect(() => {
    if (initialStatus === undefined) return;
    setIsAttend(initialStatus === 'present');
    setIsAbsent(initialStatus === 'absent');
    setIshold(initialStatus === 'vacation');
    setIsHold(initialStatus === 'vacation');
    setAttendance(initialStatus === 'present' ? 'Present' : undefined);
    setNotes(initialNotes ?? '');
    dispatch(setAttendanceStatus({ status: initialStatus, employee_id: employee.employee_id }));
    if (initialStatus === 'present') {
      const storedType = employeesStatisRef.current.find((row) => row.employee_id === employee.employee_id)
        ?.employee_status?.[0]?.status_employee;
      // A subtype (Half Day, Weekend, Holiday-Work, …) is already the mark.
      // Forcing Present here is what wiped it when the classic card mounted.
      if (!storedType || storedType === 'Present') {
        dispatch(setEmployeesStatus({ status: 'Present', employee_id: employee.employee_id }));
      }
    }
    else if (initialStatus === 'vacation') dispatch(setEmployeesStatus({ status: 'vacation', employee_id: employee.employee_id }));
    else if (initialStatus === 'absent') { /* leave status_employee unchanged so Reason for Absence dropdown is not overwritten */ }
    if (initialNotes != null && initialNotes !== '') {
      dispatch(Add_notes_to_cases_without_projects({ employee_id: employee.employee_id, notes: initialNotes }));
      dispatch(setAttendanceNotes({ employee_id: employee.employee_id, notes: initialNotes }));
      const n = initialNotes.toLowerCase();
      // A Weekend marker is only re-seeded when the day really is a weekend for
      // this department. Otherwise a stale marker silently re-checks the box and
      // gets written straight back on a working day.
      const hasWeekendMarker = /(?:^|\n)\s*(?:attendance type:\s*)?weekend\s*(?=\n|$)/i.test(
        initialNotes
      );
      const weekendAllowed = weekendSelectionAllowed;
      setWeekendSelected(hasWeekendMarker && weekendAllowed);
      setHolidaySelected(n.includes('holiday'));
      setHalfDayAMSelected(n.includes('half day am'));
      setHalfDayPMSelected(n.includes('half day pm'));
      // Keep Redux status_employee in sync so re-submission preserves the type
      if (n.includes('half day am')) dispatch(setEmployeesStatus({ status: 'Half Day AM', employee_id: employee.employee_id }));
      else if (n.includes('half day pm')) dispatch(setEmployeesStatus({ status: 'Half Day PM', employee_id: employee.employee_id }));
      else if (hasWeekendMarker && weekendAllowed) dispatch(setEmployeesStatus({ status: 'Weekend', employee_id: employee.employee_id }));
      else if (n.includes('holiday')) dispatch(setEmployeesStatus({ status: 'Holiday-Work', employee_id: employee.employee_id }));
    }
  }, [initialStatus, initialNotes, employee.employee_id, dispatch, weekendSelectionAllowed]);



  const applyAttendanceTypeToRedux = (weekend: boolean, holiday: boolean, halfDayAM = false, halfDayPM = false) => {
    const parts: string[] = [];
    if (weekend) parts.push('Weekend');
    if (holiday) parts.push('Holiday');
    if (halfDayAM) parts.push('Half Day AM');
    if (halfDayPM) parts.push('Half Day PM');
    const notesVal = parts.length ? parts.join(', ') : null;
    dispatch(setAttendanceNotes({ employee_id: employee.employee_id, notes: notesVal }));
    if (notesVal) dispatch(Add_notes_to_cases_without_projects({ employee_id: employee.employee_id, notes: notesVal }));
    const statusForApi = weekend ? 'Weekend' : holiday ? 'Holiday-Work' : halfDayAM ? 'Half Day AM' : halfDayPM ? 'Half Day PM' : 'Present';
    dispatch(setEmployeesStatus({ status: statusForApi, employee_id: employee.employee_id }));
    if (weekend || holiday || halfDayAM || halfDayPM) {
      setProject(true);
    }
  };

  const handleDropDownAttendance = (select_status: string, fromDropdown = false) => {
    const clearAll = () => { setWeekendSelected(false); setHolidaySelected(false); setHalfDayAMSelected(false); setHalfDayPMSelected(false); };
    if (fromDropdown) {
      if (select_status === 'Weekend') {
        if (!weekendSelectionAllowed) return;
        clearAll(); setWeekendSelected(true);
        setAttendance('Present');
        applyAttendanceTypeToRedux(true, false, false, false);
      } else if (select_status === 'Holiday-Work') {
        clearAll(); setHolidaySelected(true);
        setAttendance('Present');
        applyAttendanceTypeToRedux(false, true, false, false);
      } else if (select_status === 'Half Day AM') {
        clearAll(); setHalfDayAMSelected(true);
        setAttendance('Present');
        applyAttendanceTypeToRedux(false, false, true, false);
      } else if (select_status === 'Half Day PM') {
        clearAll(); setHalfDayPMSelected(true);
        setAttendance('Present');
        applyAttendanceTypeToRedux(false, false, false, true);
      } else if (select_status === 'Present') {
        clearAll();
        setAttendance('Present');
        applyAttendanceTypeToRedux(false, false, false, false);
      } else {
        clearAll();
        setAttendance(undefined);
      }
      return;
    }
    if (select_status === 'Weekend') {
      if (!weekendSelectionAllowed) return;
      const next = !weekendSelected;
      clearAll(); setWeekendSelected(next);
      if (!next) setAttendance(undefined);
      else setAttendance('Present');
      applyAttendanceTypeToRedux(next, false, false, false);
    } else if (select_status === 'Holiday-Work') {
      const next = !holidaySelected;
      clearAll(); setHolidaySelected(next);
      if (!next) setAttendance(undefined);
      else setAttendance('Present');
      applyAttendanceTypeToRedux(false, next, false, false);
    } else if (select_status === 'Half Day AM') {
      const next = !halfDayAMSelected;
      clearAll(); setHalfDayAMSelected(next);
      if (!next) setAttendance(undefined);
      else setAttendance('Present');
      applyAttendanceTypeToRedux(false, false, next, false);
    } else if (select_status === 'Half Day PM') {
      const next = !halfDayPMSelected;
      clearAll(); setHalfDayPMSelected(next);
      if (!next) setAttendance(undefined);
      else setAttendance('Present');
      applyAttendanceTypeToRedux(false, false, false, next);
    } else if (select_status === 'undefined' || select_status === 'Present') {
      setAttendance(select_status === 'Present' ? 'Present' : undefined);
      clearAll();
      if (select_status === 'Present') applyAttendanceTypeToRedux(false, false, false, false);
    } else {
      setAttendance(undefined);
    }
  };

  useEffect(() => {
    if (disabled || !calendar || calendar.loading || !isAttend || isAbsent || isHold) return;
    if (weekendSelected || holidaySelected || halfDayAMSelected || halfDayPMSelected) return;

    const suggested = calendar.suggestedAttendanceStatus;
    if (suggested === 'Weekend') {
      handleDropDownAttendance('Weekend');
    } else if (suggested === 'Holiday-Work') {
      handleDropDownAttendance('Holiday-Work');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- calendar default once per date when no type selected
  }, [
    calendar?.selectedDate,
    calendar?.suggestedAttendanceStatus,
    calendar?.loading,
    disabled,
    isAttend,
    isAbsent,
    isHold,
    weekendSelected,
    holidaySelected,
    halfDayAMSelected,
    halfDayPMSelected,
  ]);

  const handleinputChange = (e: React.ChangeEvent<HTMLInputElement>, index: number) => {

    // // // // console.log(handleInputChange(e))
    const updatedProjectData = [...selectedProjects];
  
    // If the object at the current index doesn't exist, initialize it
    if (!updatedProjectData[index]) {
      updatedProjectData[index] = { project: '', hours: '' }; // Initialize with empty values
    }
  
    // Update the hours field at the current index
    updatedProjectData[index].hours = e.target.value;
  
    setSelectedProjects(updatedProjectData); // Update state
  };

  const handleStandarChange = (type: 'standard' | 'customize') => {

    setIsStandar(type === 'standard');
    setIsCustomize(type === 'customize');

    if ((type === 'standard') && department === 'Construction')
    {
      // setIsAttend(true)

      const the_employee = employees_statis.find(employee_id => employee_id.employee_status)
      console.log("this is the employee ",  the_employee)
      setStatus(the_employee?.employee_status![0])
      console.log("this is the status ", staus)
      dispatch(setAttendanceStatus({status:"present", employee_id: employee.employee_id}))
      dispatch(setEmployeesStatus({status: "Present", employee_id: employee.employee_id}))
      // handleAttendChange(isAttend)
      console.log("this is the statis for the attendance ", isAttend)
      // handleInputChange(1)
      // setProject(true);
      // setVisibleProjects(1);
      // setHowManyProjects(1)
      // setArryProjects()
    }
  };
  

  const syncStatusToAttendanceEntry = (status: 'present' | 'absent' | 'vacation') => {
    const notes = (employee1?.employee_status?.[0] as { note?: string | null } | undefined)?.note ?? attendanceEntryNotes ?? null;
    dispatch(setAttendanceEntry({ employee_id: employee.employee_id, status, notes }));
  };

  const handleAttendChange = (e: React.ChangeEvent<HTMLInputElement> |  boolean) => {

    const newAttendance = typeof e === 'boolean' ? e : e.target.checked;

    setIsAttend(newAttendance);
    if (newAttendance) {
      setIsAbsent(false);
      setIsHold(false);
    }
    if ((isAttend === false || isAttend === true) && isStandar)
    {
      if (newAttendance === false) {
        setProject(false);
        setArryProjects([]);
        dispatch(setTotalProject(0));
      }
      if (isAttend === false)
      {
        handleStandarChange('standard');
        addProject();
      }
      else {
        dispatch(setAttendanceStatus({status:"present", employee_id: employee.employee_id}))
        dispatch(setEmployeesStatus({status: "Present", employee_id: employee.employee_id}))
        syncStatusToAttendanceEntry('present');
      }
    }
    else
    {
        dispatch(setAttendanceStatus({status:"present", employee_id: employee.employee_id}))
        syncStatusToAttendanceEntry('present');
        if (left_Hours === 8)
        {
          dispatch(setLeftHours(0))
        }
        if (newAttendance) {
          setArryProjects([]);
          dispatch(setTotalProject(0));
          setProject(false);
          setAbsenceReason('');
        }
        else
        {
          setArryProjects([]);
          dispatch(setTotalProject(0));
          setProject(false);
        }
    }
  };

  const handleAbsentChange = (e: React.ChangeEvent<HTMLInputElement>) => {

    setIsAbsent(e.target.checked);
    dispatch(setAttendanceStatus({status:"absent", employee_id: employee.employee_id}))
    syncStatusToAttendanceEntry('absent');
    if (e.target.checked) {
      setIsAttend(false);
      setIsHold(false);
      setIshold(false);
      setAttendance('');
      setProject(false);
    }
  };

  const handleProjects = (projectType: string) => {
    if (projectType == 'Construction')
    {
      if (isConstruction == true)
        setIsconstructions(false)
      else if (isMaintenance == true)
      {
        setIsmaintenance(false)
        setIsBoth(false);
        setIsconstructions(true)
      }
      else
      {
        setIsconstructions(true)
        setIsBoth(false)
        setIsCustomer(false)
      }
    }
    else if (projectType == 'maintenance')
    {
      if (isConstruction == true)
      {
        setIsconstructions(false)
        setIsmaintenance(true)
      }
      else if (isMaintenance == true)
        setIsmaintenance(false); 
      else
      {
        setIsmaintenance(true); 
        setIsBoth(false)
        setIsCustomer(false)
      }
    }
    else if(projectType == 'both')
    {
      if (isBoth == true)
        setIsBoth(false)
      else if (isMaintenance == true || isConstruction == true || isCustomer == true)
      {
        setIsmaintenance(false)
        setIsCustomer(false)
        setIsconstructions(false)
        setIsBoth(true);
      }
      else
        setIsBoth(true)
    }
    else if (projectType == 'customer')
    {
      if (isCustomer == true)
        setIsCustomer(false)
      else if (isMaintenance == true || isConstruction == true || isBoth == true)
      {
        setIsmaintenance(false)
        setIsconstructions(false)
        setIsBoth(false);
        setIsCustomer(true)
      }
      else
        setIsCustomer(true)
    }
  };
  const handleHoldChange = () => {
    dispatch(setAttendanceStatus({status:"vacation", employee_id: employee.employee_id}))
    syncStatusToAttendanceEntry('vacation');
    setIsHold((prev) => !prev);
    setIsAttend(false);
    setIsAbsent(false);
    setProject(false);
    setArryProjects([]);
    dispatch(setTotalProject(0));
  };

  const [arr_projects, setArryProjects] = useState<Project[]>([]);

  const addProject = () => {
    setArryProjects((prev) => {
      if (prev.length >= 5) return prev;
      const next = attendance === 'half-day'
        ? [...prev, { type: null, hours: 4 }]
        : [...prev, { type: null }];
      dispatch(setTotalProject(next.length));
      return next;
    });
    setProject(true);
    setVisibleProjects((prev) => prev + 1);
  };

  const handleAbsentReason = (e: string) => {
    if (e !== "")
    {
      setAbsenceReason(e)
      if (e === 'Sick Leave')
      {
        addProject();
      }
      dispatch(setEmployeesStatus({status:e, employee_id: employee.employee_id}))
    }
  };

  const handleProjectTypeChange = (index: number, type: string) => {
    setArryProjects((prevProjects) => {
      const updatedProjects = [...prevProjects];
      updatedProjects[index].type = type;
      return updatedProjects;
    });
  };

  const [visibleProjects, setVisibleProjects] = useState<number>(1);

  const handleShowNextProject = () => {
    setVisibleProjects((prevVisible) => Math.min(prevVisible + 1, arr_projects.length)); // Increase visible projects up to the total number of projects
  };

  const employee1 = useSelector((state: RootState) =>
    state.project.employees.find(emp => emp.employee_id === employee.employee_id)
  );

  const removeProjectAt = (index: number) => {
    const lenBefore = employee1?.projects?.projectId?.length ?? 0;
    if (index < 0 || index >= lenBefore) return;
    const afterLen = lenBefore - 1;

    dispatch(removeProjectFromEmployee({ employee_id: employee.employee_id, project_index: index }));

    setArryProjects((prev) => {
      let next: Project[];
      if (prev.length > index) {
        next = prev.filter((_, i) => i !== index);
      } else {
        next = Array.from({ length: afterLen }, () => ({ type: null }));
      }
      dispatch(setTotalProject(next.length));
      if (next.length === 0) setProject(false);
      setVisibleProjects((vp) => Math.max(1, Math.min(vp, Math.max(1, next.length))));
      return next;
    });
  };

  const removeLastProject = () => {
    const lenBefore = employee1?.projects?.projectId?.length ?? 0;
    if (lenBefore <= 0) return;
    removeProjectAt(lenBefore - 1);
  };

  const reduxAbsenceReason = employee1?.employee_status?.[0]?.status_employee;
  useEffect(() => {
    if (initialStatus === 'absent' && reduxAbsenceReason && ['Sick Leave', 'Absence with excuse', 'Absence without excuse'].includes(reduxAbsenceReason)) {
      setAbsenceReason(reduxAbsenceReason);
    }
  }, [initialStatus, reduxAbsenceReason]);

  const attendanceEntryNotes = useSelector((state: RootState) =>
    state.project.attendanceEntries[employee.employee_id]?.notes ?? null
  );

  const total_projects = useSelector((state: RootState) =>
    state.project.totalProjects
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce() hides callback deps; dispatch is stable
  const debouncedDispatch = useCallback(
    debounce((emp: Employee, isHoldVal: boolean, absenceReasonVal: string, newNotes: string) => {
      if (isHoldVal || (absenceReasonVal === 'Absence with excuse' || absenceReasonVal === 'Absence without excuse')) {
        dispatch(Add_notes_to_cases_without_projects({ employee_id: emp.employee_id, notes: newNotes }));
      } else {
        dispatch(add_notes({ employee_id: emp.employee_id, project_index: 0, notes: newNotes }));
      }
      dispatch(setAttendanceNotes({ employee_id: emp.employee_id, notes: newNotes || null }));
    }, 300),
    [dispatch]
  );

  // Clean up the debounced function on component unmount
  useEffect(() => {
    return () => {
      debouncedDispatch.cancel();
    };
  }, [debouncedDispatch]);
  const handleNote = (e: React.ChangeEvent<HTMLInputElement>) => {
    // setNotes(notes)
    // console.log("this is the ", isHold , absenceReason, employee.employee_id, notes)
    // if (isHold || (absenceReason === "Personal Leave" || absenceReason === "Absence without excuse"))
    // {
    //   dispatch(Add_notes_to_cases_without_projects({employee_id:employee.employee_id, notes:notes}))
    // }
    // else
    // {
    //   dispatch(add_notes({employee_id:employee.employee_id , project_index:0, notes:notes}))
    // }
    // // dispatch
    // console.log("this is the note ,", notes)

    const newNotes = e.target.value;
    setNotes(newNotes);
    debouncedDispatch(employee, isHold, absenceReason, newNotes);
  };

  const isSaqiya = themeId === 'saqiya';
  const cardClass = isSaqiya
    ? 'p-4 w-full min-w-0 max-w-[23rem] mx-auto rounded-theme-card border-2 border-theme-accent bg-theme-card-bg flex flex-col items-center shadow-sm'
    : 'p-4 w-full min-w-0 max-w-[23rem] mx-auto rounded-lg shadow-md bg-[#710D15] flex flex-col items-center';
  const selectedRing = isSaqiya
    ? 'ring-4 ring-theme-accent ring-offset-2 ring-offset-theme-card-bg'
    : 'ring-4 ring-white ring-offset-2 ring-offset-[#710D15]';

  return (
    <div className={`${cardClass} ${disabled ? 'pointer-events-none opacity-70' : ''}`}>
      <h2 className={`text-xl font-semibold mb-4 ${isSaqiya ? 'text-theme-primary' : 'text-[#D94853]'}`}>الحضور</h2>
      <p className={`pl-4 my-5 text-2xl ${isSaqiya ? 'text-theme-accent' : 'text-white'}`}>{employee.name}</p>
      <hr className={`h-5 w-[15.26rem] ${isSaqiya ? 'bg-theme-accent/20' : ''}`}/>
      <div className={`p-4 pr-0 text-center ${isSaqiya ? 'text-theme-accent' : 'text-white'}`}>
      <div className="pr-0 space-y-4 flex flex-col items-center">

      {/* Check here to make sure before display the stander or customize options */}
      {!hideModeToggle && (department === 'Construction' || department === 'Maintenance') && (
        <>
        <div className='flex gap-5 mb-5'>
          <div>
            <Checkbox
              label="Stander" 
              checked={isStandar} 
              onChange={() => handleStandarChange('standard')}
            />
          </div>
          <div>
            <Checkbox
              label="Customize" 
              checked={isCustomize} 
              onChange={() => handleStandarChange('customize')}
            />
          </div>

        </div>
        </>
      )}

      {/* {isStandar !== true && (
        <>

        </>
      )} */}

        {/* Status: buttons in Standard (showProjectsWhenPresent), checkboxes otherwise */}
      {showProjectsWhenPresent ? (
        <div className="w-full space-y-2">
          <label className={`block text-sm font-medium ${isSaqiya ? 'text-theme-accent' : 'text-white'}`}>Status</label>
          <div className="flex flex-wrap gap-2 justify-center">
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleAttendChange(true)}
              aria-pressed={isAttend}
              className={`min-h-[44px] min-w-[72px] px-3 sm:px-4 py-2.5 rounded-theme-card text-white text-sm font-medium transition touch-manipulation bg-green-600 ${
                isAttend ? selectedRing : 'opacity-60 hover:opacity-80'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {isAttend && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                Present
              </span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleAbsentChange({ target: { checked: true } } as React.ChangeEvent<HTMLInputElement>)}
              aria-pressed={isAbsent}
              className={`min-h-[44px] min-w-[72px] px-3 sm:px-4 py-2.5 rounded-theme-card text-white text-sm font-medium transition touch-manipulation bg-red-600 ${
                isAbsent ? selectedRing : 'opacity-60 hover:opacity-80'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {isAbsent && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                Absent
              </span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={handleHoldChange}
              aria-pressed={isHold}
              className={`min-h-[44px] min-w-[72px] px-3 sm:px-4 py-2.5 rounded-theme-card text-white text-sm font-medium transition touch-manipulation bg-yellow-500 ${
                isHold ? selectedRing : 'opacity-60 hover:opacity-80'
              }`}
            >
              <span className="inline-flex items-center gap-1.5">
                {isHold && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                Vacation
              </span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {(isAbsent === false && isHold === false) && (
            <div>
              <Checkbox label="present" checked={isAttend} onChange={handleAttendChange} />
            </div>
          )}
          {(isAttend === false && isHold === false) && (
            <div>
              <Checkbox label="absent" checked={isAbsent} onChange={handleAbsentChange} />
            </div>
          )}
          {(isAttend === false && isAbsent === false) && (
            <div>
              <Checkbox label="vacation" checked={isHold} onChange={handleHoldChange} />
            </div>
          )}
        </>
      )}
      </div>
      {/* End the scop */}

      {/* Attendance type: buttons when Standard (hideModeToggle), dropdown otherwise */}
      {(isAttend) && (
        <div className="w-full space-y-2">
          <label className={`block text-sm font-medium mb-1 ${isSaqiya ? 'text-theme-accent' : 'text-white'}`}>حاله الحضور</label>
          <p className={`text-xs mb-1 ${isSaqiya ? 'text-theme-accent/80' : 'text-white/80'}`}>
            Select one: Weekend, Holiday, Half Day AM or Half Day PM (or neither).
          </p>
          {calendar?.holidayNameForDate && (
            <p
              className={`text-xs sm:text-sm mb-2 px-2 py-1.5 rounded-md border ${
                isSaqiya
                  ? 'bg-amber-100/90 border-amber-300 text-amber-950'
                  : 'bg-amber-100/95 border-amber-300/80 text-amber-950'
              }`}
            >
              Holiday reason: <span className="font-semibold">{calendar.holidayNameForDate}</span>
            </p>
          )}
          {hideModeToggle ? (
            <div className="flex flex-wrap gap-2 justify-center">
              <button
                type="button"
                disabled={disabled || !weekendSelectionAllowed}
                title={
                  !weekendSelectionAllowed && calendar
                    ? `Weekend is ${formatWeekendDaysSummary(calendar.config.weekendDays)} for this department`
                    : undefined
                }
                onClick={() => handleDropDownAttendance('Weekend')}
                aria-pressed={weekendSelected}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium transition touch-manipulation bg-blue-600 text-white ${
                  weekendSelected ? selectedRing : 'opacity-60 hover:opacity-80'
                } ${!weekendSelectionAllowed ? 'cursor-not-allowed' : ''}`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {weekendSelected && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                  Weekend
                </span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleDropDownAttendance('Holiday-Work')}
                aria-pressed={holidaySelected}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium transition touch-manipulation bg-amber-500 text-white ${
                  holidaySelected ? selectedRing : 'opacity-60 hover:opacity-80'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {holidaySelected && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                  Holiday
                </span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleDropDownAttendance('Half Day AM')}
                aria-pressed={halfDayAMSelected}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium transition touch-manipulation bg-orange-500 text-white ${
                  halfDayAMSelected ? selectedRing : 'opacity-60 hover:opacity-80'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {halfDayAMSelected && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                  Half Day AM
                </span>
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleDropDownAttendance('Half Day PM')}
                aria-pressed={halfDayPMSelected}
                className={`min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium transition touch-manipulation bg-orange-500 text-white ${
                  halfDayPMSelected ? selectedRing : 'opacity-60 hover:opacity-80'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {halfDayPMSelected && <span className="text-white drop-shadow-sm" aria-hidden>✓</span>}
                  Half Day PM
                </span>
              </button>
            </div>
          ) : (
            <select
              value={weekendSelected ? 'Weekend' : holidaySelected ? 'Holiday-Work' : halfDayAMSelected ? 'Half Day AM' : halfDayPMSelected ? 'Half Day PM' : (attendance ?? 'undefined')}
              onChange={(e) => handleDropDownAttendance(e.target.value, true)}
              className="w-full sm:w-[10rem] p-2 border rounded-lg focus:ring focus:ring-blue-200 text-black"
            >
              <option value="undefined">Status of attend</option>
              <option value="Present">Present</option>
              <option value="Weekend" disabled={!weekendSelectionAllowed}>Weekend</option>
              <option value="Holiday-Work">holiday</option>
              <option value="Half Day AM">Half Day AM (7:30–12:00)</option>
              <option value="Half Day PM">Half Day PM (13:00–16:30)</option>
            </select>
          )}
        </div>
      )}
      {/* Project section: show for Present, when Weekend selected, or when Holiday selected (same as Weekend) */}
      {((attendance !== undefined && (weekendSelected || holidaySelected || !holidaySelected) && !isAbsent && !isHold && (isCustomizeFromParent || isStandar !== true)) || (showProjectsWhenPresent && isAttend && !isAbsent && !isHold && (weekendSelected || holidaySelected || !holidaySelected))) && (
      <div className="mt-[4rem]">
        <button
          type="button"
          disabled={disabled || arr_projects.length >= 5}
          onClick={addProject}
          className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium bg-blue-500 text-white hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed transition"
        >
          Add project
        </button>
        {arr_projects.length > 0 && (
          <p className="text-sm text-white/80 mt-2">
            {arr_projects.length} project{arr_projects.length !== 1 ? 's' : ''} on this day
          </p>
        )}
      </div>
    )}
    {isCustomer && (
        <div  className="mt-10">
          {Array.from({ length: arr_projects.length }).map((_, index) => (
            <div key={index} className="my-3">
              {<OthersComponents employee_id={employee.employee_id} input_index={index} atten_status={staus} />}
            </div>
          ))}
      </div>
      )}

      {( project) && (
        <div className="mt-10">
          {arr_projects.slice(0, visibleProjects).map((proj, index) => (
            <div key={index} className="my-[2.5rem] flex flex-col justfiy-center items-center">
              <hr className='w-[15.26rem] h-6'/>
              {/* Project number as a button-style label */}
              <div className='text-lg font-medium bg-white text-black px-5 py-2.5 rounded-xl min-w-[150px] text-center shadow-sm border border-gray-200'>
                المشروع <span className="text-lg font-bold mr-3">{index + 1}</span>
              </div>
              {/* Project type as toggle buttons (same logic as before) */}
              <div className="flex flex-wrap items-center justify-center gap-3 mt-10">
                <button
                  type="button"
                  onClick={() => handleProjectTypeChange(index, 'maintenance')}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium transition touch-manipulation ${
                    proj.type === 'maintenance'
                      ? 'bg-blue-500 text-white ring-2 ring-white/50'
                      : 'bg-white/10 text-white border border-white/30 hover:bg-white/20'
                  }`}
                >
                  صيانه
                </button>
                <button
                  type="button"
                  onClick={() => handleProjectTypeChange(index, 'Construction')}
                  className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium transition touch-manipulation ${
                    proj.type === 'Construction'
                      ? 'bg-blue-500 text-white ring-2 ring-white/50'
                      : 'bg-white/10 text-white border border-white/30 hover:bg-white/20'
                  }`}
                >
                  مقاولات
                </button>
                {department !== 'Construction' && (
                  <button
                    type="button"
                    onClick={() => handleProjectTypeChange(index, 'customer')}
                    className={`min-h-[40px] px-4 py-2 rounded-lg text-sm font-medium transition touch-manipulation ${
                      proj.type === 'customer'
                        ? 'bg-blue-500 text-white ring-2 ring-white/50'
                        : 'bg-white/10 text-white border border-white/30 hover:bg-white/20'
                    }`}
                  >
                    مشاريع اخرى
                  </button>
                )}
              </div>

              {/* Conditionally show dropdowns based on the selected project type */}
              <div className="mt-10">
                {proj.type === 'Construction' && (
                  <div>
                    <ConstrDropdown
                      employee_id={employee.employee_id}
                      position={employee.position}
                      input_index={index}
                    />
                  </div>
                )}

                {proj.type === 'maintenance' && (
                  <MaintenanceDropdown
                    employee_id={employee.employee_id}
                    input_index={index}
                    departments={department}
                  />
                )}

                {proj.type === 'customer' && (
                  <OthersComponents
                    employee_id={employee.employee_id}
                    input_index={index}
                    atten_status={staus}
                  />
                )}
              </div>
            </div>
          ))}

          {/* Show "Show Next Project" button if there are more projects to display */}
          {visibleProjects < arr_projects.length && (
            <button
              type="button"
              onClick={handleShowNextProject}
              className="mt-5 p-2 bg-blue-500 text-white rounded"
            >
              Show Next Project
            </button>
          )}
          {/* Remove last project */}
          {arr_projects.length > 0 && (
            <button
              type="button"
              onClick={removeLastProject}
              className="mt-5 p-2 bg-red-500/80 text-white rounded hover:bg-red-600"
            >
              Remove last project
            </button>
          )}
        </div>
      )}
      {(isAttend || isAbsent) && (
          <div className='mt-10'>
            <h3>Selected Projects:</h3>
            {employee1?.projects?.projectId.map((projectId, index) => {
              const pn = projectId.projectName;
              const projectLabel = Array.isArray(pn)
                ? (pn[index] ?? pn[0] ?? '')
                : String(pn ?? '');
              return (
              <ul key={index}>
                <div className="bg-white my-[18px] py-[10px] px-3 rounded-[21px] flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                  <div className="flex-1 min-w-0">
                  <li className='text-black'>
                    <span className="text-blue-700 text-bold-800">Project {index + 1}:</span> {projectLabel}
                  </li>
                  <li className='text-black'>
                    <span className="text-blue-700 text-bold-800">Hours:</span> {projectId.hours}
                  </li>
                  <li className='text-black'>
                    <span className="text-blue-700 text-bold-800">Overtime:</span> {projectId.overtime}
                  </li>
                  <li className='text-black text-sm text-gray-700'>
                    <span className="text-blue-700 font-semibold">Overtime type:</span>{' '}
                    {OVERTIME_TYPE_LABELS[normalizeOvertimeType(projectId.overtime_type)]}
                  </li>
                  </div>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={() => removeProjectAt(index)}
                      className="shrink-0 self-end sm:self-center min-h-[40px] px-3 py-2 rounded-lg text-sm font-medium bg-red-600 text-white hover:bg-red-700"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </ul>
              );
            })}
            {/* {`this total hours ${employee1?.projects?.tthour}`} */}
          </div>
        )}
        {isAbsent && (
          <div className="my-[2.5rem]">
            <label className="block text-white mb-2 text-xl">Reason for Absence:</label>
            <select 
              value={absenceReason} 
              onChange={(e) => handleAbsentReason(e.target.value)} 
              className="w-[10rem] p-2 border rounded-lg focus:ring focus:ring-blue-200 text-black"
            >
            <option value="" disabled>Select reason for absence</option>
            <option value="Sick Leave">Sick Leave</option>
            <option value="Absence with excuse">Absence with excuse</option>
            <option value="Absence without excuse">Absence without excuse</option>
            </select>
          </div>
        )}
      </div>
      {/* <div className='w-[60%] h-[2px] bg-blue-500 my-3'></div> */}
      <hr className='h-5 w-[15.26rem]'/>
      <div className='mb-3'>
      <h2 className="text-xl font-semibold text-white mb-4 text-center  ">Notes</h2>
        <input 
          type="text" 
          className='text-black p-2 border rounded-lg focus:ring focus:ring-blue-200 w-full' 
          name="Notes" 
          placeholder='Your note here please'
          value={notes}
          onChange={handleNote}
        />
      </div>
    </div>
  );
};

export default React.memo(EmployeeCard);
