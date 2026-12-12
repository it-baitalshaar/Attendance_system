-- Non-destructive: index only. No row is added, updated, or deleted.
-- Idempotent: CREATE INDEX IF NOT EXISTS.
--
-- Attendance_projects.project_id had no index, so every project rename, delete
-- guard (count of linked rows), and report lookup seq-scanned the whole table
-- (~18k rows). The delete guard counts rows before allowing a project to be
-- removed, so this index keeps that check instant.

CREATE INDEX IF NOT EXISTS "Attendance_projects_project_id_idx"
  ON public."Attendance_projects" (project_id);

COMMENT ON INDEX public."Attendance_projects_project_id_idx" IS
  'Speeds up project rename/delete guards and attendance lookups by project';
