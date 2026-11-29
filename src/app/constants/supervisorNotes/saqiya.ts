/**
 * Quick-pick notes for Al Saqiya.
 *
 * How the department is identified: home value `Saqiya` (label "Al Saqiya"),
 * `departments.theme_id = saqiya`, or any department name containing "saqiya".
 * New hires use `SA####`, but transferred staff can keep a `BS####` code —
 * the list follows the department, not the ID prefix.
 *
 * SOURCE: Al Saqiya uses the simplified card. The supervisor note is the free
 * text after the optional `Attendance type:` / `Projects:` lines
 * (`AttendanceEmployeeCard`, placeholder "Optional note"). No predefined list
 * exists in code, and live Attendance rows were not readable from this
 * environment, so this is an editable starter set. Values are saved verbatim
 * in that same free-text note line.
 */
export const SAQIYA_NOTE_CHIPS = [
  'Permission from supervisor',
  'Hospital / clinic',
  'Family emergency',
  'Travel',
  'Arrived late',
  'Left early',
] as const;
