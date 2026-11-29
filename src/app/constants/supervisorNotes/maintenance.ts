/**
 * Quick-pick notes for Maintenance.
 *
 * Identified by department name `Maintenance` (same hours-based submit path as
 * Construction, `BS####` hiring prefix). Seeded the same way as Construction:
 * the notes field is free text and live Attendance rows were not available
 * here. Edit freely — strings are saved verbatim on `Attendance.notes`.
 */
export const MAINTENANCE_NOTE_CHIPS = [
  'Late arrival',
  'Left early',
  'Waiting for parts',
  'Follow-up visit',
  'Customer not available',
  'Extra work approved',
] as const;
