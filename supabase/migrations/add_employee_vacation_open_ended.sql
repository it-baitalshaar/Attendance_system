-- Open-ended vacation periods.
--
-- A vacation period with only a start date (return date unknown). The Attendance
-- Report runs it to the end of each report period, then auto-closes it the day
-- before the employee's next non-vacation attendance row appears.
--
-- Safe to run on the existing table: `employee_vacations` only ever held closed
-- ranges (both dates NOT NULL), so dropping NOT NULL widens what is allowed.

ALTER TABLE public.employee_vacations ALTER COLUMN to_date DROP NOT NULL;

ALTER TABLE public.employee_vacations DROP CONSTRAINT IF EXISTS employee_vacations_range_check;
ALTER TABLE public.employee_vacations
  ADD CONSTRAINT employee_vacations_range_check
  CHECK (to_date IS NULL OR to_date >= from_date);

COMMENT ON COLUMN public.employee_vacations.to_date IS
  'Last vacation day (inclusive). NULL = open-ended: no known return date; the report auto-closes it the day before the next submitted attendance.';
COMMENT ON TABLE public.employee_vacations IS
  'Approved vacation periods per employee. Days inside a period (open-ended included) are reported as vacation (V), not missing.';
