import type { DepartmentThemeId } from '@/app/constants/themes';
import { CONSTRUCTION_NOTE_CHIPS } from './construction';
import { MAINTENANCE_NOTE_CHIPS } from './maintenance';
import { SAQIYA_NOTE_CHIPS } from './saqiya';

export { CONSTRUCTION_NOTE_CHIPS, MAINTENANCE_NOTE_CHIPS, SAQIYA_NOTE_CHIPS };

/**
 * Which editable note list the phone layout shows.
 * Al Saqiya wins when the department theme is `saqiya` or the name matches,
 * even if the employee ID is still a `BS` code.
 */
export function noteChipsForDepartment(
  department: string | null | undefined,
  themeId?: DepartmentThemeId | null
): readonly string[] {
  if (themeId === 'saqiya') return SAQIYA_NOTE_CHIPS;
  const key = (department ?? '').trim().toLowerCase();
  if (key.includes('saqiya')) return SAQIYA_NOTE_CHIPS;
  if (key === 'maintenance') return MAINTENANCE_NOTE_CHIPS;
  return CONSTRUCTION_NOTE_CHIPS;
}
