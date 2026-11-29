import { createSupabbaseFrontendClient } from '@/lib/supabase';

/**
 * Active project lists for the supervisor attendance cards.
 * Queries are the same ones `CostrDropdown`, `MaintenanceDropdown`, and
 * `OthersComponent` already run — kept here so the phone layout cannot
 * drift onto a different project set.
 */

async function fetchNames(
  departments: string[],
  projectStatus: string
): Promise<string[]> {
  const supabase = createSupabbaseFrontendClient();
  const { data, error } = await supabase
    .from('projects')
    .select('project_name')
    .in('department', departments)
    .eq('project_status', projectStatus);

  if (error) {
    console.error('Error fetching projects:', error);
    return [];
  }
  return (data ?? [])
    .map((row: { project_name?: string | null }) => row.project_name ?? '')
    .filter((name) => name.length > 0);
}

/** `CostrDropdown` — Construction + shared list, active only. */
export function fetchConstructionProjectNames(): Promise<string[]> {
  return fetchNames(['Construction Maintenance', 'Construction'], 'active');
}

/** `MaintenanceDropdown` — Maintenance + shared list, active only. */
export function fetchMaintenanceProjectNames(): Promise<string[]> {
  return fetchNames(['Maintenance', 'Construction Maintenance'], 'active');
}

/** `OthersComponent` — includes the legacy `none active` status filter. */
export function fetchOtherProjectNames(): Promise<string[]> {
  return fetchNames(['Maintenance', 'Construction Maintenance', 'Construction'], 'none active');
}
