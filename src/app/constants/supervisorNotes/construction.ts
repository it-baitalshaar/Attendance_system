/**
 * Quick-pick notes for the Construction department (Bait Alshaar field crew).
 *
 * How the department is identified: `departments.name` / the home selector
 * value `Construction` (employee IDs are usually `BS####`, but a `BS` code is
 * the hiring company, not the current department — do not key this list off
 * the ID prefix).
 *
 * SOURCE: There is no predefined note list in the app. Construction notes are
 * free text on `Attendance.notes` (via the project note or `employee_status.note`;
 * placeholder in `EmployeeCard` is "Your note here please"). The connected
 * Supabase project for this environment does not hold the Attendance tables,
 * so these chips are a starter set of short site comments — not a frequency
 * report. Edit this array; each string is saved verbatim.
 */
export const CONSTRUCTION_NOTE_CHIPS = [
  'Late arrival',
  'Left early',
  'Moved to another site',
  'Waiting for materials',
  'Rain / no work',
  'Overtime approved',
] as const;
