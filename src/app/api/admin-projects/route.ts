import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

function getAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    const missing = !url ? 'NEXT_PUBLIC_SUPABASE_URL' : 'SUPABASE_SERVICE_ROLE_KEY';
    throw new Error(`${missing} is required`);
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

/**
 * Attendance_projects.project_id -> projects.project_id is a plain FK with no
 * ON UPDATE / ON DELETE CASCADE, so the child rows can only be moved to a key
 * that already exists in `projects`. Rename therefore runs as
 * insert-new-row -> move history -> delete-old-row, and every step undoes the
 * ones before it on failure.
 */
async function moveAttendanceProjectId(
  supabase: ReturnType<typeof getAdminClient>,
  fromKeys: string[],
  toId: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  for (const tableName of ['Attendance_projects', 'attendance_projects'] as const) {
    let tableFound = true;

    for (const fromKey of fromKeys) {
      if (!fromKey || fromKey === toId) continue;

      const { error } = await supabase
        .from(tableName)
        .update({ project_id: toId })
        .eq('project_id', fromKey);

      if (!error) continue;

      // Ignore the alternate (legacy) table name; report real update failures.
      if (/relation|does not exist|schema cache/i.test(error.message)) {
        tableFound = false;
        break;
      }

      return {
        ok: false,
        error: `Failed to update attendance history: ${error.message}`,
      };
    }

    if (tableFound) return { ok: true };
  }

  return { ok: true };
}

async function renameProjectWithHistory(
  supabase: ReturnType<typeof getAdminClient>,
  args: {
    fromId: string;
    fromName: string;
    toId: string;
    department: string;
    projectStatus: string;
    createdAt?: string | null;
  }
): Promise<{ ok: true } | { ok: false; error: string }> {
  // 1. Create the new key first so Attendance_projects can satisfy its FK.
  const { error: insertError } = await supabase.from('projects').insert({
    project_id: args.toId,
    project_name: args.toId,
    department: args.department,
    project_status: args.projectStatus,
    overtime_rate: 0,
    ...(args.createdAt ? { created_at: args.createdAt } : {}),
  });

  if (insertError) {
    return {
      ok: false,
      error:
        insertError.code === '23505'
          ? `A project named "${args.toId}" already exists`
          : insertError.message,
    };
  }

  // 2. Move the attendance history onto the new key. Legacy rows may hold the
  // old project name instead of the old project_id, so both are moved.
  const moved = await moveAttendanceProjectId(
    supabase,
    [args.fromId, args.fromName],
    args.toId
  );
  if (!moved.ok) {
    await supabase.from('projects').delete().eq('project_id', args.toId);
    return moved;
  }

  // 3. Drop the old project row.
  const { error: deleteError } = await supabase
    .from('projects')
    .delete()
    .eq('project_id', args.fromId);

  if (deleteError) {
    await moveAttendanceProjectId(
      supabase,
      [args.toId],
      args.fromId
    );
    await supabase.from('projects').delete().eq('project_id', args.toId);
    return {
      ok: false,
      error: `Failed to rename project: ${deleteError.message}`,
    };
  }

  return { ok: true };
}

/**
 * Count attendance rows pointing at a project. Legacy rows may hold the project
 * name rather than its id, so both keys are counted.
 */
async function countAttendanceRows(
  supabase: ReturnType<typeof getAdminClient>,
  projectId: string,
  projectName?: string
): Promise<number> {
  const keys = Array.from(
    new Set([projectId, projectName ?? ''].map((k) => k.trim()).filter(Boolean))
  );

  const { count, error } = await supabase
    .from('Attendance_projects')
    .select('id', { count: 'exact', head: true })
    .in('project_id', keys);

  if (error) {
    if (/relation|does not exist|schema cache/i.test(error.message)) return 0;
    throw new Error(error.message);
  }

  return count ?? 0;
}

async function ensureAdmin() {
  const cookieStore = cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) {
          return cookieStore.get(name)?.value;
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { error: 'Unauthorized', status: 401 as const };
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .single();

  if (!profile || (profile as { role?: string }).role !== 'admin') {
    return { error: 'Forbidden', status: 403 as const };
  }

  return { user };
}

export async function GET() {
  const authResult = await ensureAdmin();
  if ('error' in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  try {
    const supabase = getAdminClient();

    const { data, error } = await supabase
      .from('projects')
      .select('project_id, project_name, department, project_status')
      .order('project_name');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ projects: data ?? [] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const authResult = await ensureAdmin();
  if ('error' in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  try {
    const body = await request.json();
    const { project_name, department, project_status } = body;

    const trimmed = typeof project_name === 'string' ? project_name.trim() : '';
    if (!trimmed) {
      return NextResponse.json(
        { error: 'Project name is required' },
        { status: 400 }
      );
    }

    const validDepts = ['Construction', 'Maintenance', 'Construction Maintenance'];
    const dept = validDepts.includes(department) ? department : 'Construction';

    const validStatuses = ['active', 'none active'];
    const status = validStatuses.includes(project_status)
      ? project_status
      : 'active';

    const supabase = getAdminClient();

    // projects.project_id is a text primary key with no DB default and it doubles
    // as the value stored in Attendance_projects.project_id, so it must equal the name.
    // projects.overtime_rate is legacy and unused (OT rates live on Attendance_projects),
    // but it is NOT NULL without a default, so it must be sent as 0 like every existing row.
    const [{ data: sameId }, { data: sameName }] = await Promise.all([
      supabase.from('projects').select('project_id').eq('project_id', trimmed).limit(1),
      supabase.from('projects').select('project_id').eq('project_name', trimmed).limit(1),
    ]);

    if ((sameId?.length ?? 0) > 0 || (sameName?.length ?? 0) > 0) {
      return NextResponse.json(
        { error: `A project named "${trimmed}" already exists` },
        { status: 409 }
      );
    }

    const { data, error } = await supabase
      .from('projects')
      .insert({
        project_id: trimmed,
        project_name: trimmed,
        department: dept,
        project_status: status,
        overtime_rate: 0,
      })
      .select('project_id, project_name, department, project_status')
      .single();

    if (error) {
      const message =
        error.code === '23505'
          ? `A project named "${trimmed}" already exists`
          : error.message;
      return NextResponse.json({ error: message }, { status: 400 });
    }

    return NextResponse.json({ project: data });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const authResult = await ensureAdmin();
  if ('error' in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  try {
    const body = await request.json();
    const { project_id, project_name, department, project_status } = body;

    if (!project_id || typeof project_id !== 'string') {
      return NextResponse.json(
        { error: 'Project ID is required' },
        { status: 400 }
      );
    }

    const supabase = getAdminClient();

    const { data: current, error: loadError } = await supabase
      .from('projects')
      .select('project_id, project_name, department, project_status, created_at')
      .eq('project_id', project_id)
      .maybeSingle();

    if (loadError) {
      return NextResponse.json({ error: loadError.message }, { status: 400 });
    }
    if (!current) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const payload: Record<string, string> = {};
    let renamedTo: string | null = null;

    if (typeof project_name === 'string') {
      const trimmed = project_name.trim();
      if (!trimmed) {
        return NextResponse.json(
          { error: 'Project name cannot be empty' },
          { status: 400 }
        );
      }

      // Rename only when the name itself changed. Comparing project_id here
      // rewrites the primary key on a type/status edit whenever id and name
      // differ, and Attendance_projects_project_id_fkey rejects that update.
      if (trimmed !== current.project_name) {
        const [{ data: sameId }, { data: sameName }] = await Promise.all([
          supabase
            .from('projects')
            .select('project_id')
            .eq('project_id', trimmed)
            .neq('project_id', project_id)
            .limit(1),
          supabase
            .from('projects')
            .select('project_id')
            .eq('project_name', trimmed)
            .neq('project_id', project_id)
            .limit(1),
        ]);

        if ((sameId?.length ?? 0) > 0 || (sameName?.length ?? 0) > 0) {
          return NextResponse.json(
            { error: `A project named "${trimmed}" already exists` },
            { status: 409 }
          );
        }

        // Keep project_id === project_name so attendance history and dropdowns stay aligned.
        payload.project_name = trimmed;
        payload.project_id = trimmed;
        renamedTo = trimmed;
      }
    }

    if (department !== undefined) {
      const validDepts = [
        'Construction',
        'Maintenance',
        'Construction Maintenance',
      ];
      if (validDepts.includes(department)) {
        payload.department = department;
      }
    }

    if (project_status !== undefined) {
      if (project_status === 'active' || project_status === 'none active') {
        payload.project_status = project_status;
      }
    }

    if (Object.keys(payload).length === 0) {
      return NextResponse.json({
        ok: true,
        project_id: current.project_id,
      });
    }

    // A rename changes projects.project_id, which attendance history references
    // through a non-cascading FK. Recreate the row under the new key instead of
    // updating the primary key in place, otherwise Postgres raises 23503
    // (Attendance_projects_project_id_fkey).
    if (renamedTo && renamedTo !== project_id) {
      const renameResult = await renameProjectWithHistory(supabase, {
        fromId: project_id,
        fromName: current.project_name,
        toId: renamedTo,
        department: payload.department ?? current.department,
        projectStatus: payload.project_status ?? current.project_status,
        createdAt: current.created_at,
      });

      if (!renameResult.ok) {
        return NextResponse.json(
          { error: renameResult.error },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        project_id: renamedTo,
        renamed: true,
      });
    }

    const { error } = await supabase
      .from('projects')
      .update(payload)
      .eq('project_id', project_id);

    if (error) {
      const message =
        error.code === '23505'
          ? `A project named "${payload.project_name ?? ''}" already exists`
          : error.message;
      return NextResponse.json({ error: message }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      project_id,
      renamed: false,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const authResult = await ensureAdmin();
  if ('error' in authResult) {
    return NextResponse.json(
      { error: authResult.error },
      { status: authResult.status }
    );
  }

  try {
    const body = await request.json().catch(() => ({}));
    const projectId = (body as { project_id?: unknown }).project_id;

    if (!projectId || typeof projectId !== 'string') {
      return NextResponse.json(
        { error: 'Project ID is required' },
        { status: 400 }
      );
    }

    const supabase = getAdminClient();

    const { data: current, error: loadError } = await supabase
      .from('projects')
      .select('project_id, project_name')
      .eq('project_id', projectId)
      .maybeSingle();

    if (loadError) {
      return NextResponse.json({ error: loadError.message }, { status: 400 });
    }
    if (!current) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    // A project that already owns attendance hours is historical payroll data.
    // Deleting it would silently rewrite past attendance and salary reports, so
    // it is refused: the admin renames it (history follows the rename) or sets
    // it to Paused (hidden from the attendance dropdowns).
    const linkedRows = await countAttendanceRows(
      supabase,
      projectId,
      current.project_name
    );

    if (linkedRows > 0) {
      return NextResponse.json(
        {
          error: `"${current.project_name}" is linked to ${linkedRows} attendance record(s), so it cannot be deleted. Rename it or set its status to Paused instead.`,
          code: 'PROJECT_IN_USE',
          attendanceCount: linkedRows,
        },
        { status: 409 }
      );
    }

    const { error: deleteError } = await supabase
      .from('projects')
      .delete()
      .eq('project_id', projectId);

    if (deleteError) {
      const message =
        deleteError.code === '23503'
          ? `"${current.project_name}" is still linked to attendance records and cannot be deleted. Rename it or set it to Paused instead.`
          : deleteError.message;
      return NextResponse.json({ error: message }, { status: 400 });
    }

    return NextResponse.json({
      ok: true,
      project_id: projectId,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Server error' },
      { status: 500 }
    );
  }
}
