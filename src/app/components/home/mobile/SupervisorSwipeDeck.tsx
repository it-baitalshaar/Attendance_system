'use client';

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { DepartmentTheme } from '@/app/constants/themes';
import type { HomeEmployee } from '@/app/types/home';
import { EMPTY_SWIPE_TOUCHES, type SwipeTouchState } from '@/app/lib/swipeCardChecklist';
import { SupervisorMobileCard } from './SupervisorMobileCard';
import type { ProjectNameOverride } from './ProjectHoursEditor';

const SLIDE_MS = 280;

interface SupervisorSwipeDeckProps {
  employees: HomeEmployee[];
  confirmed: Set<string>;
  department: string;
  showEntryMode: boolean;
  disabled?: boolean;
  theme: DepartmentTheme;
  projectsOverride?: ProjectNameOverride | null;
  onConfirmed: (employeeId: string) => void;
  onUnconfirm: (employeeId: string) => void;
  onShowList: () => void;
}

/**
 * One employee at a time. Confirm & Next (or a finished absence note) slides
 * to the next person who is not confirmed. A horizontal drag, or the arrows,
 * moves without confirming anyone.
 */
export function SupervisorSwipeDeck({
  employees,
  confirmed,
  department,
  showEntryMode,
  disabled,
  theme,
  projectsOverride,
  onConfirmed,
  onUnconfirm,
  onShowList,
}: SupervisorSwipeDeckProps) {
  const isSaqiya = theme.id === 'saqiya';
  const firstOpen = employees.findIndex((emp) => !confirmed.has(emp.employee_id));
  const [index, setIndex] = useState(firstOpen < 0 ? 0 : firstOpen);
  const [slide, setSlide] = useState({ x: 0, animate: false });
  const [caughtUp, setCaughtUp] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const timer = useRef<number | null>(null);
  const alive = useRef(true);
  const reduceMotion = useRef(false);
  const indexRef = useRef(index);
  const employeesRef = useRef(employees);
  const confirmedRef = useRef(confirmed);
  const [touchesById, setTouchesById] = useState<Record<string, SwipeTouchState>>({});
  const drag = useRef<{ x: number; y: number; pointerId: number; horizontal: boolean } | null>(null);

  indexRef.current = index;
  employeesRef.current = employees;
  confirmedRef.current = confirmed;

  useEffect(() => {
    reduceMotion.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current != null) window.clearTimeout(timer.current);
    };
  }, []);

  useEffect(() => {
    setIndex((current) => Math.min(current, Math.max(0, employees.length - 1)));
  }, [employees.length]);

  const clearTimer = () => {
    if (timer.current != null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };

  const settle = (next: number, dir: 1 | -1) => {
    clearTimer();
    if (reduceMotion.current) {
      setIndex(next);
      setSlide({ x: 0, animate: false });
      busy.current = false;
      return;
    }
    const width = (stageRef.current?.offsetWidth ?? 320) + 32;
    busy.current = true;
    setSlide({ x: dir * -width, animate: true });
    timer.current = window.setTimeout(() => {
      if (!alive.current) return;
      setIndex(next);
      setSlide({ x: dir * width, animate: false });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!alive.current) return;
          setSlide({ x: 0, animate: true });
          busy.current = false;
        });
      });
    }, SLIDE_MS);
  };

  const go = (delta: number) => {
    if (busy.current || delta === 0) return;
    const list = employeesRef.current;
    const next = indexRef.current + delta;
    if (next < 0 || next >= list.length) {
      setSlide({ x: 0, animate: true });
      return;
    }
    setCaughtUp(false);
    settle(next, delta > 0 ? 1 : -1);
  };

  const jump = (next: number) => {
    if (busy.current || next === indexRef.current) return;
    setCaughtUp(false);
    settle(next, next > indexRef.current ? 1 : -1);
  };

  const confirmAndNext = (employeeId: string) => {
    onConfirmed(employeeId);
    if (busy.current) return;
    const list = employeesRef.current;
    const seen = confirmedRef.current;
    const from = list.findIndex((emp) => emp.employee_id === employeeId);
    let next = -1;
    for (let i = Math.max(0, from) + 1; i < list.length; i += 1) {
      if (list[i].employee_id !== employeeId && !seen.has(list[i].employee_id)) {
        next = i;
        break;
      }
    }
    if (next === -1) {
      for (let i = 0; i < from; i += 1) {
        if (!seen.has(list[i].employee_id)) {
          next = i;
          break;
        }
      }
    }
    if (next === -1) {
      setCaughtUp(true);
      return;
    }
    setCaughtUp(false);
    settle(next, next > from ? 1 : -1);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (busy.current || event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, label')) return;
    drag.current = { x: event.clientX, y: event.clientY, pointerId: event.pointerId, horizontal: false };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.horizontal) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) > Math.abs(dx)) {
        drag.current = null;
        return;
      }
      start.horizontal = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    setSlide({ x: dx, animate: false });
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!start.horizontal) return;
    const dx = event.clientX - start.x;
    if (dx <= -56) go(1);
    else if (dx >= 56) go(-1);
    else setSlide({ x: 0, animate: true });
  };

  if (employees.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-theme-accent/70">No employees match this search.</p>
    );
  }

  const employee = employees[Math.min(index, employees.length - 1)];
  const allMarked = employees.every((emp) => confirmed.has(emp.employee_id));
  const rotating = !slide.animate && slide.x !== 0;
  const tilt = rotating ? Math.max(-6, Math.min(6, slide.x / 40)) : 0;
  const ink = isSaqiya ? 'bg-theme-primary' : 'bg-[#710D15]';
  const arrow =
    'flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-lg font-semibold text-theme-accent shadow-sm touch-manipulation disabled:opacity-30';

  return (
    <section aria-roledescription="carousel" aria-label="Employees, one at a time">
      <div className="mb-3 flex items-center gap-2">
        <button type="button" className={arrow} aria-label="Previous employee" disabled={index <= 0} onClick={() => go(-1)}>
          ‹
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-center text-sm font-semibold text-theme-accent" aria-live="polite">
            {index + 1} / {employees.length}
            <span className="ml-2 font-normal text-theme-accent/70">
              {employee.name}
            </span>
          </p>
          <div className="mt-1.5 flex items-center justify-center gap-1 overflow-x-auto px-1">
            {employees.map((emp, dot) => {
              const on = dot === index;
              const done = confirmed.has(emp.employee_id);
              return (
                <button
                  key={emp.employee_id}
                  type="button"
                  aria-label={`${emp.name}, ${dot + 1} of ${employees.length}${done ? ', confirmed' : ''}`}
                  aria-current={on ? 'true' : undefined}
                  onClick={() => jump(dot)}
                  className={`h-2 shrink-0 rounded-full touch-manipulation ${
                    on ? `w-6 ${ink}` : done ? 'w-2 bg-green-600' : 'w-2 bg-black/15'
                  }`}
                />
              );
            })}
          </div>
        </div>
        <button
          type="button"
          className={arrow}
          aria-label="Next employee"
          disabled={index >= employees.length - 1}
          onClick={() => go(1)}
        >
          ›
        </button>
      </div>

      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-xs leading-snug text-theme-accent/70">
          Swipe to look around. Present needs hours, overtime, a note, then Confirm & Next. Absent or Vacation moves on after the reason and note.
        </p>
        <button
          type="button"
          onClick={onShowList}
          className={`min-h-11 shrink-0 rounded-2xl px-3.5 text-sm font-semibold text-white shadow-sm touch-manipulation ${ink}`}
        >
          List
        </button>
      </div>

      {(caughtUp || (allMarked && !disabled)) && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-900">
          <p>Everyone in this list is confirmed. Review, then submit.</p>
          <button
            type="button"
            onClick={onShowList}
            className="min-h-11 shrink-0 rounded-xl bg-green-700 px-3 text-sm font-semibold text-white touch-manipulation"
          >
            List
          </button>
        </div>
      )}

      <div
        ref={stageRef}
        className="overflow-x-hidden"
        style={{ touchAction: 'pan-y' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div
          onTransitionEnd={(event) => {
            if (event.target !== event.currentTarget || event.propertyName !== 'transform') return;
            if (slide.x !== 0) return;
            setSlide((current) => (current.x === 0 ? { x: 0, animate: false } : current));
          }}
          style={{
            transform:
              slide.x === 0 && !slide.animate
                ? undefined
                : `translate3d(${slide.x}px,0,0) rotate(${tilt}deg)`,
            transition: slide.animate ? `transform ${SLIDE_MS}ms cubic-bezier(.2,.8,.2,1)` : 'none',
          }}
        >
          <SupervisorMobileCard
            key={employee.employee_id}
            employee={employee}
            department={department}
            showEntryMode={showEntryMode}
            disabled={disabled}
            reviewed={false}
            confirmed={confirmed.has(employee.employee_id)}
            touches={touchesById[employee.employee_id] ?? EMPTY_SWIPE_TOUCHES}
            theme={theme}
            projectsOverride={projectsOverride}
            deck
            onReviewed={() => {}}
            onTouch={(patch) =>
              setTouchesById((prev) => ({
                ...prev,
                [employee.employee_id]: {
                  ...EMPTY_SWIPE_TOUCHES,
                  ...prev[employee.employee_id],
                  ...patch,
                },
              }))
            }
            onEdit={() => onUnconfirm(employee.employee_id)}
            onConfirm={() => confirmAndNext(employee.employee_id)}
          />
        </div>
      </div>
    </section>
  );
}
