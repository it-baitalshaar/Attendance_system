# PROJECT_INDEX — AI & Developer Map

> **Purpose:** Single-file project index for fast AI context. Read this first before editing.
> **Last indexed:** 2026-12-28 | **Stack:** Next.js 14 (App Router) + Supabase + Redux Persist + Tailwind
> **Update rule:** When you add routes, tables, migrations, or major features — append a line to §Changelog and update the relevant section.

---

## 0. Where to look (AI quick nav)

| Task | Start here |
|------|------------|
| Field worker attendance submit | `src/app/page.tsx` → `useHomeSubmit` → `Track_Attendance` + `Attendance` |
| Attendance completeness rules (submit guard + report warnings) | `src/app/lib/attendanceSubmissionValidation.ts` — single source of truth for 8h / 4.5h / 3.5h / OT checks |
| Weekend / holiday OT defaults | `OvertimeCalendarContext` + `overtimeCalendar.ts` + `HomeCalendarDayBanner` + Admin → Departments tab |
| Admin dashboard tab | `src/app/admin/page.tsx` → tab via `?tab=` |
| Payroll / attendance reports | `payrollCalculation.ts` + `attendanceReportService.ts` + `inheritSickLeaveProjects.ts` + `fetchAttendanceRowsForReport.ts` + `employeeDepartmentAtDate.ts` |
| Attendance Report templates | `attendanceReportTemplate.ts` — `standard` (hours + salary, original) vs `attendance-only` (status counts, no hours/salary). Picked in `AttendanceReportSection`, default by department (Saqiya → attendance-only), remembered per department |
| Employee joining date / pre-join gaps | `Employee.joining_date` (add + manage employee) → `attendanceReportPreJoin.ts` — days before joining are hidden from the report's `no attendance record` banner and `Not recorded` / `Missing` counts. Toggle remembered per department, default ON |
| Employee vacation periods | `employee_vacations` (Manage Employee → Vacation periods) → `fetchEmployeeVacations.ts` + `buildAttendanceReport` — days inside a period with no Attendance row become V (Vacation) days, never "no attendance record". `to_date` NULL = open-ended (auto-closes before the next real attendance) |
| Inactive employees | `Employee.status = 'inactive'` → `attendanceReportPreJoin.ts` (`resolveExpectedWindow` + `resolveInactiveEmployeeNotice`) — days after the last recorded day are not expected behind a per-department checkbox; an employee active earlier in the period then stopping before period end gets the amber supervisor note `INACTIVE_SUPERVISOR_NOTE` ("Marked inactive by supervisor — employee is on vacation or may have resigned") on the card, Overall Summary, email/PDF and WhatsApp |
| Office BioTime sync | `src/app/api/office/biotime/sync/route.ts` + `scripts/office-biotime-sync.js` |
| Office employee emails | `src/lib/officeEmployeeReport.ts` + `/api/office/send-employee-report` |
| Office overall summary (no salary) | `OfficeEmployeesTab` monthly report → Overall Summary (from `/api/office/report`); send option uses shared `PayrollReportDeliveryPanel` + `POST /api/office/send-overall-report` (email with PDF attached + WhatsApp summary) and `src/lib/officeAttendanceReport.ts` |
| Email sending (Gmail) | `src/lib/email.ts` / `emailGmail.ts` — uses `GMAIL_USER` + `GMAIL_APP_PASSWORD` |
| Auth / role gates | `src/middleware.ts` + `profiles.role` |
| DB schema changes | `supabase/migrations/*.sql` — run in Supabase SQL Editor |
| Supabase client choice | §Supabase clients below |

---

## 1. Run & deploy

```bash
pnpm dev          # http://localhost:3000
pnpm build && pnpm start
```

**pnpm 10+:** lifecycle scripts for `core-js` / `unrs-resolver` are approved in `pnpm-workspace.yaml` (`allowBuilds`). If `pnpm dev` fails with `ERR_PNPM_IGNORED_BUILDS`, fix those entries (must be `true`/`false`, not placeholders) then `pnpm install`.

**Deploy:** Vercel. **DB:** Supabase hosted. **Cron:** optional via `CRON_SECRET` + Edge Function `trigger-office-employee-reports-due`.

---

## 2. Environment variables

| Variable | Used by |
|----------|---------|
| `NEXT_PUBLIC_SUPABASE_URL` | All Supabase clients |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser + middleware |
| `SUPABASE_SERVICE_ROLE_KEY` | Admin API routes (bypass RLS) |
| `GMAIL_USER` / `GMAIL_APP_PASSWORD` | All outbound email (reminders, office, payroll) |
| `CRON_SECRET` | `/api/office/send-employee-reports-due` cron auth |

---

## 3. Auth, roles, middleware

**Flow:** `middleware.ts` → `supabase.auth.getUser()` → `profiles.role`.

| Role | Access |
|------|--------|
| `admin` | `/admin/*`, all tabs |
| `manager` / `supervisor` / `regular_user` | `/` home attendance only |
| Super user | `itbaitalshaar@gmail.com` — unlocks **Users** tab (`admin/constants.ts`) |

**Middleware rules:**
- Unauthenticated → `/login`
- Non-admin on `/admin` → `/not-authorized` (note: redirect path uses `/app/not-authorized` — page is at `/not-authorized`)
- Logged-in user with today's `Track_Attendance` row → `/already-attended` (skipped for `/admin`)
- API routes skip middleware session checks

---

## 4. Pages (routes)

| Path | File | Purpose |
|------|------|---------|
| `/` | `src/app/page.tsx` | Construction/Maintenance/Saqiya daily attendance entry |
| `/login` | `src/app/login/page.tsx` | Supabase email/password login |
| `/set-password` | `src/app/set-password/page.tsx` | First-time password set |
| `/already-attended` | `src/app/already-attended/page.tsx` | Block duplicate daily submit |
| `/not-authorized` | `src/app/not-authorized/page.tsx` | Role denied |
| `/admin` | `src/app/admin/page.tsx` | Admin hub (tabs via `?tab=`) |
| `/admin/attendance-reminders` | `src/app/admin/attendance-reminders/page.tsx` | Standalone reminders page (legacy path) |

### Admin tabs (`?tab=`)

`employees` | `officeEmployees` | `departments` | `projects` | `users`* | `attendance` | `reports` | `reminders` | `officeReport` | `profile`

\* `users` tab only for super user email.

---

## 5. API routes

| Method | Route | Auth | Purpose |
|--------|-------|------|---------|
| POST | `/api/submitAttendance` | session | Legacy/server attendance submit. Runs the completeness guard first — returns `409 { code: 'ATTENDANCE_VALIDATION', issues }` unless `validation_override_reason` (≥5 chars) is supplied |
| GET | `/api/attendance-report` | admin | Attendance report JSON; `employee_id` accepts one ID or comma-separated IDs. Also returns `submissions[]` (submit-guard override reasons from `Track_Attendance`) and each employee's `joining_date` + `status`. Approved `employee_vacations` periods are applied (open-ended included), so missing days inside a vacation become V days |
| PATCH | `/api/attendance-report-edit` | admin + service role | Edit attendance rows in reports |
| GET | `/api/salary-report` | admin | Salary + project cost report JSON |
| GET/PATCH | `/api/payroll-report/delivery` | admin | WhatsApp number settings |
| POST/DELETE | `/api/payroll-report/emails` | admin | Saved report recipient emails |
| POST | `/api/payroll-report/send-email` | admin | Server Gmail send (optional). Attendance body honours `template` (`standard` / `attendance-only`); PDF uses the client-captured print area when supplied |
| POST | `/api/payroll-report/pdf` | admin | Server PDF gen (optional) |
| GET/POST/PATCH/DELETE | `/api/admin-users` | super user | User CRUD |
| GET/POST/PATCH/DELETE | `/api/admin-projects` | admin | Project CRUD. PATCH renames `project_id` only when the name changes (type/status edits must not touch the key). `Attendance_projects.project_id` → `projects.project_id` has **no ON UPDATE/DELETE CASCADE**, so a rename runs insert-new-row → move history → delete-old-row (with rollback) instead of updating the PK. DELETE is **allowed only for a project with zero linked attendance rows**; otherwise `409 PROJECT_IN_USE` + `attendanceCount` and the admin is told to rename or pause it (history is never deleted) |
| POST | `/api/admin-set-password` | — | Set password for new users |
| POST | `/api/admin-update-password` | session | Admin self password change |
| POST | `/api/set-password` | — | User password set |
| POST | `/api/office/biotime/sync` | cron/secret | BioTime punch ingest → office tables |
| GET | `/api/office/report` | admin | Office monthly report + overall summary source (hours/punches, no salary); built by `lib/officeAttendanceReport.ts` |
| POST | `/api/office/send-overall-report` | admin | Email the office Overall Summary (HTML + PDF attachment) to saved `payroll_report_emails` recipients for a date range / optional department |
| GET | `/api/office/punches` | admin | Raw punch logs |
| PATCH | `/api/office/attendance-edit` | admin | Edit office check-in/out |
| POST | `/api/office/send-daily-report` | admin | Dept daily email (UAE yesterday) |
| POST | `/api/office/send-employee-report` | admin | Manual employee daily/month-end email |
| GET/POST | `/api/office/send-employee-reports-due` | admin or `CRON_SECRET` | Auto-send due employee reports |

---

## 6. Database tables

### 6.1 Construction / Maintenance / Saqiya (field attendance)

| Table | PK | Notes |
|-------|-----|-------|
| `profiles` | `id` (auth uid) | `role`, `department`, linked to Supabase Auth |
| `Employee` | `employee_id` | `name`, `position`, `department`, `status`, `salary`, `overtime_enabled`, `joining_date` (date; Attendance Report hides days before it) |
| `Employee_history` | `id` | Audit log for employee edits |
| `employee_vacations` | `id` (uuid) | Approved vacation periods: `employee_id` → `Employee`, `from_date`, `to_date` (inclusive, **NULL = open-ended**), `note`. The Attendance/Salary report turns missing days inside a period into V (Vacation) days instead of "no attendance record"; an open-ended period runs to the report end and auto-closes the day before the next non-V attendance |
| `departments` | `id` | `name`, `theme_id`, `allow_future_attendance`, `weekend_days[]`, OT toggles |
| `department_holidays` | `id` | Named dates → default holiday OT (×2.5); `department_id` NULL = all depts |
| `projects` | `project_id` (**text, no DB default**) | Project list for hour allocation. `project_id` = `project_name` by convention — inserts must set both (`/api/admin-projects` POST); rename via PATCH recreates the row under the new key and moves `Attendance_projects.project_id` (FK has no CASCADE). Delete is refused whenever attendance history references the project (`409 PROJECT_IN_USE`) — rename or pause instead. Also `overtime_rate` is NOT NULL with no default but **unused** (real OT rates live on `Attendance_projects`) — insert `0` |
| `Track_Attendance` | composite | Daily submit lock: one row per user per day. Optional submit-guard audit: `validation_override_reason`, `validation_issues` (jsonb) — set when a supervisor submitted an incomplete day on purpose |
| `Attendance` | `id` | Per-employee daily record; **`department`** = roster at submit time (historical reports) |
| `Attendance_projects` | — | Per-project hours + `overtime_hours` + `overtime_type` |
| `attendance_reminder_settings` | `department` | Enable + schedule for construction reminders |
| `attendance_reminder_emails` | `id` | Reminder recipients per department |
| `payroll_report_settings` | `scope` | Default WhatsApp `+971527249586` |
| `payroll_report_emails` | `id` | Permanent payroll report recipients |

**Departments (field):** `Construction`, `Maintenance`, `Saqiya` (`src/app/constants/departments.ts`).

**Employee ID series:** `SA####` = Saqiya; `BS####` = Bait Alshaar (Construction + Maintenance + all BioTime office employees). `office_employees.employee_code` uses the same codes, so new IDs must be checked against both tables (`employeeIdService`).

**Prefix = hiring company, not current department.** An employee hired under Bait Alshaar keeps their `BS` code after transfer to Al Saqia (e.g. `BS0054` = MOHAMMED SHAHJHAN GAZI sits in Al Saqia; `BS0037`–`BS0043` office staff likewise). So a `BS` code in an `Al Saqia` department is **correct, not a data error** — do not "fix" it. The auto-suggested ID for a *new* hire follows the selected department (Saqiya → `SA`, Construction/Maintenance → `BS`).

**Attendance statuses (common):** `Present`, `AWO`, `SL`, `A`, `Vacation`, `Weekend`, `Holiday-Work`, half-day variants.

### 6.2 Office module (BioTime / biometric)

| Table | PK | Notes |
|-------|-----|-------|
| `office_employees` | `id` (uuid) | `employee_code`, name, dept, email, auto-report schedule fields |
| `office_attendance` | `id` | One row/employee/day: `check_in`, `check_out`, `worked_hours` (DB trigger) |
| `office_attendance_logs` | `id` | Every punch (deduped); source of truth before reconcile |
| `office_employee_overrides` | — | Per-employee report overrides |
| `office_qr_sessions` | — | QR check-in sessions |
| `office_report_settings` | `department` | Daily dept report enable/schedule |
| `office_report_emails` | `id` | Dept report recipients |

**Timezone:** `Asia/Dubai` for office reports. **Reconcile RPC:** `reconcileOfficeAttendanceDay` / `DateRange` in `src/lib/officeAttendanceReconcileRpc.ts`.

**Office rules (recent):** Friday half-day, 11am cutoff, logs-first then reconcile, preserve manual `method`, don't overwrite existing `check_out` with NULL.

---

## 7. Module architecture

```
┌─────────────────────────────────────────────────────────────┐
│  FIELD ATTENDANCE (Construction / Maintenance / Saqiya)      │
│  page.tsx → Redux slice → useHomeSubmit → Supabase tables    │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  ADMIN PANEL (/admin)                                        │
│  page.tsx → hooks (data) → services (Supabase) → components  │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  REPORTS (shared payroll engine)                             │
│  payrollCalculation.ts ← attendanceReportService.ts          │
│  salaryReportService.ts → projectCostReportService.ts        │
│  ReportsTab → AttendanceReportSection / SalaryReportSection  │
└─────────────────────────────────────────────────────────────┘
┌─────────────────────────────────────────────────────────────┐
│  OFFICE (BioTime)                                            │
│  biotime/sync API → office_attendance_logs → reconcile       │
│  OfficeEmployeesTab (realtime) → officeEmployeeReport.ts     │
└─────────────────────────────────────────────────────────────┘
```

---

## 8. Directory map (source)

```
src/
├── middleware.ts                 # Auth + attendance lock + admin gate
├── redux/
│   ├── slice.ts                  # Home attendance state (employees, projects, hours, OT)
│   ├── store.ts                  # Redux + persist (department only)
│   └── provider.tsx
├── lib/                          # Shared server/client utilities
│   ├── supabase.ts               # Browser client (typo: createSupabbaseFrontendClient)
│   ├── supabaseAppRouterClient.ts  # Server components + API routes
│   ├── supabaseReqResClient.ts   # Middleware cookies
│   ├── payrollPeriod.ts          # Payroll month 26→25
│   ├── payrollCalculation.ts     # (re-exported from admin/services)
│   ├── fetchAttendanceReportForApi.ts / fetchSalaryReportForApi.ts
│   ├── fetchAttendanceRowsForReport.ts  # report attendance query (paginated, 1000/page) + historical dept filter
│   ├── attendanceSubmissionValidation.ts  # attendance completeness rules — submit guard + report warnings (single source)
│   ├── attendanceReportTemplate.ts        # Attendance Report templates (standard vs attendance-only) + per-department memory
│   ├── attendanceReportPreJoin.ts         # Expected window per employee (joining date) — pre-join days are not "missing"
│   ├── fetchEmployeeVacations.ts          # Vacation periods for the report period (employee_vacations) → V days
│   ├── attendanceReportVacation.ts         # Open-ended ranges: dayBeforeIso, resolveVacationEnd, clampVacationRange
│   ├── fetchPriorWorkProjectsForSickLeave.ts  # 45-day lookback so SL at period start inherits a project
│   ├── employeeDepartmentAtDate.ts      # resolve dept at date from history
│   ├── officeEmployeeReport.ts   # Office email report builder
│   ├── officeAttendanceReport.ts # Office monthly report + Overall Summary (shared client/server, PDF/HTML/WhatsApp builders)
│   ├── officeAttendanceReconcileRpc.ts
│   ├── email.ts / emailGmail.ts  # Nodemailer Gmail
│   ├── payrollReportWhatsApp.ts / payrollReportMailto.ts
│   ├── attendanceReportEmailHtml.ts / salaryReportEmailHtml.ts
│   ├── capturePrintAreaPdf.ts / reportPdf/
│   ├── printPageOrientation.ts   # Inject @page size at print time (portrait/landscape)
│   └── projectDisplayName.ts
└── app/
    ├── page.tsx                  # Home attendance UI
    ├── layout.tsx                # Fonts + Redux provider
    ├── login/ set-password/ already-attended/ not-authorized/
    ├── hooks/                    # useHomeAuth, useHomePageState, useHomeSubmit, useDepartmentTheme
    ├── components/home/          # Home page sub-components
    ├── components/theme/         # Al Saqiya branding, GeometricDivider
    ├── component/                # Legacy shared UI (EmployeeCard, OvertimeHoursFields, etc.)
    ├── constants/                # departments, themes, overtime, workerCardReportAr
    ├── services/homeService.ts   # Fetch employees for home
    ├── lib/loadAttendanceForDateAndDepartment.ts
    ├── utils/SubmitAttendance.ts
    ├── api/                      # All route.ts handlers (see §5)
    └── admin/
        ├── page.tsx              # Tab shell
        ├── constants.ts          # SUPER_USER_EMAIL
        ├── types/                # admin, attendanceReport, salaryReport, projectCostReport
        ├── hooks/                # One hook per tab/feature (see §9)
        ├── services/             # Supabase CRUD + report builders (see §10)
        ├── components/           # Tab UIs + reports/ + attendance/ + employees/
        ├── utils/adminAttendanceUtils.ts
        └── attendance-reminders/ # Reminders + office-report sub-module

supabase/
├── migrations/                   # SQL migrations (see §11)
├── functions/
│   ├── send-office-daily-report/
│   ├── send-office-employee-report/
│   └── trigger-office-employee-reports-due/  # Calls app cron route
└── config.toml

scripts/
├── office-biotime-sync.js        # External BioTime → Supabase sync
├── office-biotime-sync-employees.js
└── bootstrap-super-admin-password.js

docs/
├── PROJECT_INDEX.md              # ← this file
├── OFFICE_SCHEMA_RUN_ORDER.md
├── BIOTIME_TO_SUPABASE_OFFICE_SYNC_SPEC.md
└── OFFICE_EMPLOYEES_SYNC_RULES.md
```

---

## 9. Admin hooks index

| Hook | Tab / feature |
|------|---------------|
| `useAdminAuth` | Auth, tab state, profile password |
| `useEmployeeManagement` | Employees tab CRUD + manage modal + auto Employee ID suggestion (SA/BS series from `Employee` + `office_employees`) + vacation periods (add closed/open-ended, remove, set return date) |
| `useEmployeeFilters` | Employee list filters + **sort** (name / ID / department / position / status, asc/desc; ID sort is numeric-aware, blank values sink) |
| `useDepartmentManagement` | Departments tab |
| `useProjectManagement` | Projects tab — load / add / update / **delete** (`deleteProject` returns `DeleteProjectOutcome`; a project with linked attendance comes back `projectInUse` and is never removed) |
| `useUserManagement` | Users tab (super user) |
| `useAttendanceDashboard` | Attendance tab list/filters |
| `useLeaveReportDashboard` | Leave report in attendance tab |
| `useAttendanceReport` | Reports → attendance (multi employee IDs via `employee_id` query) |
| `useSalaryReport` | Reports → salary/project cost |
| `useOfficeEmployeesRealtime` | Office employees live dashboard |
| `useRemindersData` / `useRemindersAuth` | Reminders tab |
| `useOfficeReportData` | Office report settings |
| `useDepartmentFutureAttendance` | Home — future date picker gate |
| `OvertimeCalendarProvider` / `useOvertimeCalendarContext` | Home — weekend/holiday OT defaults from dept calendar |

---

## 10. Admin services index

| Service | Responsibility |
|---------|----------------|
| `employeeService` | Employee CRUD |
| `employeeVacationService` | `employee_vacations` CRUD (Manage Employee → Vacation periods) |
| `employeeIdService` | Next Employee ID per department: **SA** = Saqiya, **BS** = Construction/Maintenance/office. Max serial scanned across `Employee.employee_id` + `office_employees.employee_code` (live: SA0046, BS0054 → next SA0047 / BS0055). Exposes `formatEmployeeId`, `parseEmployeeIdSerial`, `fetchEmployeeIdPools`, `invalidateEmployeeIdPools` |
| `employeeHistoryService` | `Employee_history` |
| `departmentService` | Departments CRUD + employee counts + `weekend_days` |
| `holidayService` | `department_holidays` CRUD (admin) |
| `projectService` | Projects CRUD |
| `userService` | Users via `/api/admin-users` |
| `profileService` | Current admin profile/password |
| `attendanceService` | Admin attendance queries |
| `attendanceReportService` | `buildAttendanceReport()` — day cards, OT buckets. Accepts `departments` so a `Weekend` notes marker only overrides status on a real weekend day |
| `payrollCalculation` | **Single source of payroll math** (hourly rate, OT multipliers) |
| `sickLeaveLaw` | Calendar-year SL pay tiers (1–15 → 8h, 16–45 → 4h, 46+ → 0h) + YTD summary |
| `inheritSickLeaveProjects` | Charge paid SL hours to the previous working day's project (walk back past weekend/vacation/SL) |
| `salaryReportService` | `buildSalaryReport()` — project costs + OT buckets (`otNormal` / `otHoliday` / `otPublicHoliday`) + inherited SL |
| `projectCostReportService` | Project pivot + reconciliation (Hrs Δ / Cost Δ; uncharged SL still explains leftover gaps) |
| `payrollReportDeliveryService` | Saved emails + WhatsApp + send helpers |
| `reportService` | Leave report fetch |
| `remindersService` | `attendance_reminder_*` tables |
| `officeReportService` | `office_report_*` tables |

---

## 11. Migrations index

Run in Supabase SQL Editor unless using CLI `db push`. See `docs/OFFICE_SCHEMA_RUN_ORDER.md` for office bootstrap order.

| File | Adds / changes |
|------|----------------|
| `office_schema_bootstrap_from_biotime.sql` | Full office schema + realtime (new DB) |
| `add_office_attendance_module.sql` | Office tables (CLI path) |
| `add_office_admin_policies.sql` | Admin RLS read on office tables |
| `add_office_tables_to_realtime_publication.sql` | Realtime publication |
| `add_office_attendance_logs_to_realtime.sql` | Logs realtime |
| `add_office_daily_report.sql` | Office dept report settings |
| `add_office_employee_auto_report_settings.sql` | Per-employee auto email schedule |
| `add_office_employee_management_columns.sql` | Office employee admin fields |
| `add_office_employee_personal_email.sql` | Personal email column |
| `add_office_employee_overrides.sql` | Report overrides |
| `rename_office_departments_to_biotime_names.sql` | Dept name alignment |
| `update_office_reconcile_punch_rules.sql` | Friday half-day, 11am rules |
| `20260402120000_office_reconcile_attendance_from_logs.sql` | Reconcile from logs RPC |
| `add_employee_salary.sql` | Employee salary column |
| `add_employee_salary_and_history.sql` | Salary + `Employee_history` |
| `add_employee_joining_date.sql` | `Employee.joining_date` (date) — Attendance Report expects attendance only from this date |
| `add_employee_vacations.sql` | `employee_vacations` table + admin RLS — approved vacation periods; report counts those days as V |
| `add_employee_vacation_open_ended.sql` | `employee_vacations.to_date` becomes nullable — open-ended periods (return date unknown) |
| `add_employee_overtime_enabled.sql` | Per-employee OT toggle |
| `add_department_theme_id.sql` | Dept UI themes |
| `add_department_allow_future_attendance.sql` | Future date submit flag |
| `add_department_overtime_type_toggles.sql` | Dept-level OT type enable |
| `add_attendance_department.sql` | `Attendance.department` for historical dept on each row |
| `add_department_weekend_days.sql` | `departments.weekend_days` (0=Sun…6=Sat) for weekend OT default |
| `add_department_holidays.sql` | `department_holidays` table + RLS |
| `add_attendance_validation_override.sql` | `Track_Attendance.validation_override_reason` + `validation_issues` (submit-guard override audit) |
| `add_attendance_projects_overtime_type.sql` | `overtime_type` on project rows |
| `add_attendance_projects_project_id_index.sql` | Index on `Attendance_projects.project_id` — keeps the project rename/delete guard fast |
| `add_payroll_report_delivery.sql` | `payroll_report_emails` + settings |

---

## 12. Payroll business rules (do not duplicate logic)

**Source of truth:** `src/app/admin/services/payrollCalculation.ts` + `attendanceReportService.ts`

| Rule | Value |
|------|-------|
| Hourly rate | `monthly_salary ÷ (calendar_days_in_month × 8)` using report `from` date |
| Base pay | Σ `working_hours × hourly_rate` per day (includes SL / excused A when hours present) |
| OT multipliers | normal ×1.25, holiday ×1.5, public_holiday ×2.5 (`constants/overtime.ts`) |
| OT hours selectable (home) | Construction + Maintenance project OT dropdown: **0–12** hours (`CostrDropdown`, `MaintenanceDropdown`) |
| OT bucketing | From `Attendance_projects.overtime_type` + attendance status fallback |
| Salary vs project cost | Overall Summary Cost Δ = attendance salary − project logged cost. Hrs Δ = Work Hrs − Logged Hrs. **Paid Sick Leave** is charged to the previous working day's project (`inheritSickLeaveProjects`) so employee and project totals match. Line format: `Sick leave {project}, {hours}h, {amount} · {date}`. If no prior project is found, leftover Hrs Δ is still explained as SL (sky banner). Remaining unexplained hours → fix in Attendance Report. |
| OT display (salary report) | Show OT ×1.25 / W.OT ×1.5 / H.OT ×2.5 hours — not a blended OT Rate |
| Payroll period default | 26th prev month → 25th selected month (`lib/payrollPeriod.ts`). Both the Attendance Report and Salary & Project Cost report use the same Payroll month picker; From/To dates are only editable behind "Custom date range" |
| AWO | Unpaid day (0h → not in base pay) **plus** a flat 1-day penalty `8 × hourly_rate` per AWO day, deducted from Total Salary (`totalSalary = round(base + OT − AWO)`). Example: 30-day month, 1 AWO = 28 days paid + OT. On the Attendance Report the AWO day row PAY shows `—`; the penalty is shown as `AWO −…` in the card header and Overall Summary Deduction column. Salary & Project Cost report passes `awoDeductionAmount`, shows `Base + OT − AWO deduction = Total`, and reconciliation classifies the resulting negative Cost Δ as `awo_deduction` (explained, not a mismatch / not "Rounding"); email + PDF mention the AWO deduction |
| Sick Leave (SL) | **Calendar-year law** (`sickLeaveLaw.ts`): days 1–15 → **8h** full pay, 16–45 → **4h** half pay, 46+ → **0h** unpaid (Jan 1–Dec 31). Prior-year SL days fetched so ordinals continue across payroll periods. **Project:** inherit from the most recent prior day with logged project hours (skips weekend/vacation/other SL). Attendance PROJECT cell shows `Sick leave · {name} {hours}hrs`. Salary/project reports include those hours and amount. Lookback: `fetchPriorWorkProjectsForSickLeave` (45 days before period start). Overall Summary shows SL (period), SL YTD, Full / Half / Unpaid. |
| Report inline edit | `/api/attendance-report-edit` syncs notes `Attendance type:` with status so rebuild does not revert |
| Attendance completeness guard | Single source: `attendanceSubmissionValidation.ts`. Construction + Maintenance only (`collectsAttendanceHours`). Rules: `zero_hours` (Present 0h), `hours_not_standard` (**Present under 8h**; at submit the Present message reads "Normal working hours incomplete: entered Nh of 8h…"; Half Day must match 4.5h AM / 3.5h PM exactly — over-long stays are allowed when OT is logged), `over_8_no_ot` (>8h regular with no OT), `weekend_no_hours` (submit only — report treats a 0h weekend as a rest day; weekend/holiday hours may otherwise vary freely), `weekend_hours_no_ot` (**warning, submit only** — Weekend row with regular working hours > 0 and OT = 0, e.g. BS0042 Dec 6 2026 2h entered as regular instead of weekend ×1.5 OT; report path stays quiet on historical weekends), `weekend_on_workday` (Weekend marker on a day that is not the department's configured weekend), `ot_without_hours` (OT with 0 regular), `overtime_on_leave` (SL / A / AWO / V with OT > 0), `no_absence_reason` (all departments). Submit blocks with `409 ATTENDANCE_VALIDATION` unless an override reason (≥5 chars) is typed; the reason is stored on `Track_Attendance`. The Attendance Report shows the same issues per employee + in the Overall Summary and labels overridden days as explained. Under the `attendance-only` template hour rules are suppressed (only `no_absence_reason` remains), because hours are not collected/shown |
| Leave days never carry OT | SL / A / AWO / V are full-day absences, so overtime is never earned or paid on them. `bucketOvertimeHours` returns 0 OT for leave statuses (attendance **and** salary/project reports). Submit: `/api/submitAttendance` forces `overtime_hours = 0` for leave reasons (Sick Leave still keeps its project rows so paid SL hours are charged), and the home OT field (`CostrDropdown` / `MaintenanceDropdown` / `OthersComponent`) is hidden for leave statuses. Report edit: OT inputs are read-only on leave days and `/api/attendance-report-edit` forces OT 0 for leave codes. Stored OT found on a leave day is returned as `AttendanceReportDay.ignored_overtime` — shown as a red "OT 2h ignored" line in the report + an issue in the data-quality banner, with a one-click **clear** in edit mode |
| Attendance Report templates | `attendanceReportTemplate.ts`: **`standard`** = hours + OT + salary (the original report, default for Construction/Maintenance/All) and **`attendance-only`** = status counts only, no hours/OT/salary (default for `SAQIYA`). The template drives the employee cards, Overall Summary, CSV, print/PDF and email body. Attendance-only hides Hrs/OT/Pay, swaps the card strip to Attended / Half Day AM / Half Day PM / Not recorded, and adds an attendance table in the Overall Summary. The pick is remembered per department in localStorage (`attendanceReportTemplate:<dept>`, `__all__` for all departments); "Reset to default" clears it. Al Saqiya salaries are **not** calculated in reports |
| Joining date / pre-join days | `Employee.joining_date` → `attendanceReportPreJoin.ts` (`resolveExpectedWindow`, `missingDatesInWindow`). The expected window starts at the later of the report `from` and the joining date (the joining day itself still counts), so earlier days are NOT listed as `no attendance record` and do NOT count in the card `Not recorded` stat or the Overall Summary `Missing` column/TOTAL. The card header shows the clamped period + `Joined {date}`; hidden days appear as grey `Before joining date` lines inside the data-quality banner (never counted as issues). Report checkbox "Hide days before the joining date" is remembered per department (`attendanceReportHidePreJoin:<dept>`), default **ON**. Employees with no joining date keep the full range. Hiding pre-join days never changes pay: base pay is already `working_hours × hourly_rate` |
| Vacations (V days) | `employee_vacations` ranges → `fetchEmployeeVacations` → `buildAttendanceReport({ vacationsByEmployee, periodFrom, periodTo })`. A day inside a period that has NO `Attendance` row is added as a synthesized `V` day (0 hours, no OT). Result: it counts in the card `VACATION` stat / Overall Summary `V` column, shows as a V row in the daily table, and is **never** reported as `no attendance record`. Existing rows inside a range are left untouched (no duplicates), the range is clamped to the report period, and weekends inside a range also become V (the `W` total only counts recorded weekend rows, so it does not change). Synthesized V days carry no hours, so pay is unchanged. The salary report passes the same ranges so both reports agree. Needs `periodFrom`/`periodTo`; callers that omit them keep the old behaviour |
| Open-ended vacations | `employee_vacations.to_date IS NULL` → [`attendanceReportVacation.ts`](Attendance_system/src/app/lib/attendanceReportVacation.ts). `resolveVacationEnd` runs the range to the report period end, unless a recorded day **after `from_date` whose status is not V** appears — then the range ends the day before that first day back. Own `V` submissions are ignored so ongoing leave does not close the period early. In the Manage panel the end field is optional (`To (optional)`, empty = open-ended) and an open row shows `→ open-ended` with a **Set return date** action. The report's overlap query must use `.or('to_date.gte.<from>,to_date.is.null')` — a plain `.gte('to_date', from)` silently drops every open row |
| Inactive employees (report) | `Employee.status = 'inactive'` → `resolveExpectedWindow({ status, lastRecordedDate, hideInactiveTail })`. The expected window ends at `min(period end, last recorded day)`, so later days are not counted as gaps; they appear as one grey `Inactive — N later days (...) not counted` line and never as issues. Toggle "Hide days after an inactive employee's last recorded day" is remembered per department (`attendanceReportHideInactiveTail:<dept>`), default **ON**, and only shown when an inactive employee is loaded. An inactive employee with no rows at all in the period never appears. No pay change. **Supervisor inactive note:** `resolveInactiveEmployeeNotice({ status, days, calFrom, calTo })` + `INACTIVE_SUPERVISOR_NOTE` ("Marked inactive by supervisor — employee is on vacation or may have resigned") fires when `status = 'inactive'`, the employee has at least one recorded day in the period, and their last recorded day is before the period end (active part of the month, half month or a little). Shown as an amber strip on the employee card (`inactive-notice`), in the data-quality banner, as an `Inactive` badge + footnote in both Overall Summary tables (`inactive-summary-note`), in the email HTML, Overall Summary PDF and WhatsApp summary. Inactive employees from a previous month (no rows) or who finished the full period are not flagged. No pay change |
| Inactive vs supervisor list | Inactive already removes an employee from the supervisor entry list — [`homeService.ts`](Attendance_system/src/app/services/homeService.ts) filters `.eq('status', 'active')`. The report is built from `Attendance` rows, so it must trim the tail itself; that is the rule above. Vacation wins where a period covers the tail (those days are `V` rows), the inactive rule is the safety net when no vacation period exists |
| Weekend markers only on weekend days | A `Weekend` attendance type lives as free text in `Attendance.notes` and must only be honoured on a day that matches the department's `departments.weekend_days` (Construction Sat `[6]`, Maintenance Sun `[0]`, SAQIYA Fri `[5]`; built-in fallback in `DEFAULT_WEEKEND_DAYS_BY_DEPARTMENT`). Three enforcement points: (1) **entry** — the Weekend button is disabled on non-weekend days (`AttendanceEmployeeCard`, `EmployeeCard`) and `EmployeeCard` no longer re-seeds a Weekend selection from stored notes alone; (2) **submit** — `validateAttendanceSubmission({ date, weekendDays })` raises `weekend_on_workday` (error, blocks with `409 ATTENDANCE_VALIDATION`), enforced in `useHomeSubmit` from the overtime calendar context and in `/api/submitAttendance` from `getDepartmentCalendarConfig().weekendDays` for both flows; (3) **report** — `buildAttendanceReport({ departments })` only lets a notes `Attendance type:` override `status_attendance` on a real weekend day, and `stripWeekendMarker` drops the marker from the NOTES column otherwise (line-scoped, so free prose such as `Weekend I changed …` is kept). Callers that omit `departments` / `date` keep the legacy behaviour, so the report never breaks if `weekend_days` cannot be read |

**Report delivery:** UI opens mailto/WhatsApp; user attaches PDF from Print. Saved emails in `payroll_report_emails`. WhatsApp uses a native `wa.me` anchor (no popup blocker), validates/normalizes phone numbers (`00`/`0`/`5…`/`+971`), and offers **Copy summary** as fallback. The Office Employees → Overall Summary has the same send panel; **Send email** posts to `/api/office/send-overall-report` (Gmail to saved recipients with the Overall Summary PDF attached).

---

## 13. Supabase clients (which to use)

| Function | File | When |
|----------|------|------|
| `createSupabbaseFrontendClient()` | `lib/supabase.ts` | Client components |
| `createSupabaseServerClient()` | `lib/supabaseAppRouterClient.ts` | API routes (cookie session) |
| `createSupabaseServerComponentClient()` | same | Server components |
| `createSupabaseReqResClient()` | `lib/supabaseReqResClient.ts` | Middleware only |
| Service role | inline in API routes | Admin edits bypassing RLS (`SUPABASE_SERVICE_ROLE_KEY`) |

---

## 14. Redux state (home page)

**Persisted:** `department` only (`redux/store.ts`).

**Key actions:** `setDepartment`, `setEmployeeData`, `setAttendanceEntry`, `addProjectToEmployee`, `addHours`, `sum_hours`, `overtime_hours`, `setEmployeeProjectsFromServer`.

**Submit flow:** `useHomeSubmit` → inserts `Track_Attendance` (lock) + `Attendance` + `Attendance_projects`.

---

## 15. Edge functions & scripts

| Asset | Purpose |
|-------|---------|
| `supabase/functions/trigger-office-employee-reports-due` | Cron hits `/api/office/send-employee-reports-due` |
| `supabase/functions/send-office-daily-report` | Legacy/alternate daily report trigger |
| `supabase/functions/send-office-employee-report` | Legacy employee report |
| `scripts/office-biotime-sync.js` | Pull BioTime punches → call sync API or direct DB |
| `scripts/office-biotime-sync-employees.js` | Sync employee master from BioTime |
| `scripts/bootstrap-super-admin-password.js` | One-time super admin setup |

Spec: `docs/BIOTIME_TO_SUPABASE_OFFICE_SYNC_SPEC.md`

---

## 16. Changelog (recent git — update when merging features)

| Date (approx) | Commit theme | Area |
|---------------|--------------|------|
| 2026-12-28 | **Inactive employee report note**: `resolveInactiveEmployeeNotice` + `INACTIVE_SUPERVISOR_NOTE` flag inactive employees who were active earlier in the report period and stopped before period end (e.g. BS0056 26 Nov–18 Dec, SA0008 26 Nov–16 Dec in the 26 Nov–25 Dec payroll period) as "Marked inactive by supervisor — employee is on vacation or may have resigned". Shown on the employee card (amber strip + data-quality banner line), Overall Summary (Inactive badge + footnote in both templates), email HTML, Overall Summary PDF and WhatsApp summary. No pay/schema change | `attendanceReportPreJoin.ts`, `AttendanceReportSection.tsx`, `attendanceReportEmailHtml.ts`, `generateAttendanceReportPdf.ts`, `attendancePrintCaptureCss.ts`, index §0 §12 §16 |
| 2026-12-28 | **Weekend regular-hours warning + BS0042 Dec 6 fix**: new `weekend_hours_no_ot` warning (submit only) fires when a Weekend day has regular working hours > 0 and no OT (override reason still possible); the Present under-8h `hours_not_standard` submit message now reads "Normal working hours incomplete: entered Nh of 8h — put the full 8h in working hours; anything extra goes to overtime". Report path unchanged so old weekend rows stay quiet. Data fix: `Attendance_projects` row for BS0042 / 2026-12-06 (Al Saada Complex) was 2h regular + 0 OT — corrected to 8h regular + 2h holiday OT (matches the other Sundays in Dec 2026); no other historical rows changed | `attendanceSubmissionValidation.ts`, `Attendance_projects` (BS0042 2026-12-06), index §12 §16 |
| 2026-12-28 | **AWO deduction now applied to Total Salary**: `computePayrollFromDays` subtracts the flat AWO penalty (`awoDeductions × 8h × hourlyRate`) from `totalSalary` (`base + OT − AWO`). Previously the AWO day counted 0h (unpaid) and `AWO −33` was only displayed, never subtracted — an employee with 1 AWO in a 30-day month was paid 29 days instead of 28. Attendance card/Overall Summary/email/PDF totals now reduce automatically; AWO day row PAY cell shows `—` (penalty stays in card header + Deduction column). Salary & Project Cost report gained `awoDeductionAmount` (employee) + `grandAwoDeduction` (summary), shows `Base + OT − AWO deduction = Total`, ignores the penalty in `isEmployeeMismatch`, adds `varianceReason: 'awo_deduction'` ("AWO deduction (1d · −33)") and mentions it in the summary banner, email HTML, WhatsApp and PDF | `payrollCalculation.ts`, `AttendanceReportSection.tsx`, `types/salaryReport.ts`, `salaryReportService.ts`, `types/projectCostReport.ts`, `projectCostReportService.ts`, `SalaryReportSection.tsx`, `salaryReportEmailHtml.ts`, `generateSalaryReportPdf.ts`, index §12 §16 |
| 2026-12-28 | **WhatsApp delivery fix + Office Employees UX + send Overall Summary**: report WhatsApp now uses a real `wa.me` anchor (avoids popup blockers), normalizes `00`/`0`/`5…`/`+971` phones, validates the number, adds **Copy summary**, and includes selected-employee scope in the Attendance WhatsApp label. Office Employees monthly report gains search, quick ranges (This month / Last month / Last 7 days), sticky headers, weekday date headers, loaded-range tracking and filtered grand total; employee list moves search into its toolbar, adds clickable sortable headers + clear filters. Overall Summary gains **Send Overall Summary (Email & WhatsApp)** using the shared saved recipients/WhatsApp number: **Send email** emails the summary + PDF attachment via `/api/office/send-overall-report`; details/email/PDF/WhatsApp builders extracted to `lib/officeAttendanceReport.ts` | `PayrollReportDeliveryPanel`, `payrollReportWhatsApp.ts`, `officeAttendanceReport.ts` (new), `/api/office/send-overall-report` (new), `/api/office/report`, `OfficeEmployeesTab.tsx`, `AttendanceReportSection.tsx`, README §5–6, index §0 §5 §8 §12 §16 |
| 2026-12-28 | **Attendance Report: Payroll month picker** — matches the Salary & Project Cost report. Selecting a payroll month auto-fills the report range (26th of previous month → 25th of selected month) via `lib/payrollPeriod.ts`; the From/To date inputs live behind a "Custom date range" checkbox, and unchecking restores the payroll-month bounds. Report generation, templates and calculations are unchanged | `AttendanceReportSection.tsx`, index §16 |
| 2026-12-12 | **Projects: delete a project (only when unused) + rename no longer hits the FK** — the Projects tab row and edit modal gained a Delete action with a confirmation modal; `DELETE /api/admin-projects` counts the linked `Attendance_projects` rows first and **refuses** with `409 PROJECT_IN_USE` + `attendanceCount` when any exist (no force path — history is never deleted), telling the admin to rename or pause instead; the modal turns into a dead end offering **Edit Project**. Empty/mistaken projects delete in one click. Rename was failing with `23503 Attendance_projects_project_id_fkey` because the FK has no `ON UPDATE CASCADE`; PATCH now inserts the new row, moves the history (both `project_id` and legacy name keys), then drops the old row (reverting on failure). New index migration keeps the guard fast | `/api/admin-projects` (PATCH + new DELETE), `projectService.ts`, `useProjectManagement`, `ProjectsTab`, `admin/page.tsx`, `add_attendance_projects_project_id_index.sql`, index §5 §6.1 §9 §11 |
| 2026-11-29 | **Weekend notes only on real weekend days**: the `Weekend` attendance type is free text in `Attendance.notes`, so a `status_attendance='Present'` row could still print "Weekend" in the report NOTES column. Now the department's `weekend_days` decides: `validateAttendanceSubmission` gained `date` + `weekendDays` options and a new `weekend_on_workday` error (wired in `useHomeSubmit` and both `/api/submitAttendance` flows, so a stale client cannot bypass it); the Weekend button is disabled on working days in `AttendanceEmployeeCard` / `EmployeeCard`, and `EmployeeCard` stops re-checking Weekend from stored notes; `buildAttendanceReport` accepts `departments` and only trusts a notes `Attendance type: Weekend` override on a real weekend day, otherwise `stripWeekendMarker` removes the marker line (free prose kept). Report/salary callers pass `departments`; omitting it keeps the legacy path. Backfill: the Weekend marker was cleared from **118** historical rows that sat on a non-weekend day (117 → `notes` NULL, 1 row of real prose preserved). `DEFAULT_WEEKEND_DAYS_BY_DEPARTMENT` gained `saqiya: [5]`. `status_attendance` was left untouched — **102** rows still carry a Weekend *status* on a non-weekend day (100 of them on the "other" weekly off: Construction Sun 39, Maintenance Sat 37, SAQIYA Sun 20; 5 on odd weekdays, 1 with OT) and are awaiting a decision | `attendanceSubmissionValidation.ts`, `attendanceReportService.ts`, `overtimeCalendar.ts`, `api/attendance-report/route.ts`, `api/submitAttendance/route.ts`, `useHomeSubmit.ts`, `AttendanceEmployeeCard.tsx`, `EmployeeCard.tsx`, `fetchAttendanceReportForApi.ts`, index §12 §16 |
| 2026-11-29 | **Open-ended vacations + inactive tail**: `employee_vacations.to_date` is now nullable, so a period can be created with only a start date when the return date is unknown. The report runs an open period to the end of each report window and auto-closes it the day before the first submitted day back (ignoring the employee's own `V` submissions so ongoing leave does not end it early); a new **Set return date** action closes it manually. Manage Employee labels the end field `To (optional)` and shows `→ open-ended`. Separately, `Employee.status = 'inactive'` now ends the report's expected window at the employee's last recorded day, behind a per-department checkbox (`attendanceReportHideInactiveTail:<dept>`, default ON) that appears only when an inactive employee is loaded; hidden days render as one grey `Inactive — N later days not counted` line. Vacation takes precedence (days stay `V`); the inactive rule is the safety net. No pay change — synthesized V days and trimmed days carry 0 hours | `add_employee_vacation_open_ended.sql` (new), `attendanceReportVacation.ts` (new), `attendanceReportPreJoin.ts`, `attendanceReportService.ts`, `attendanceReport.ts` (types), `AttendanceReportSection`, `ManageEmployeePanel`, `EmployeesTab`, `useEmployeeManagement`, `employeeVacationService`, `admin.ts`, `/api/attendance-report`, `fetchAttendanceReportForApi`, `fetchSalaryReportForApi`, `fetchEmployeeVacations`, index §0 §5 §6.1 §8 §10 §11 §12 |
| 2026-11-28 | **Sick leave can no longer carry overtime**: a leave day (SL / A / AWO / V) is a full-day absence. `bucketOvertimeHours` now returns 0 OT for leave statuses, so both the Attendance Report and the Salary/Project Cost report stop paying OT (×1.25) on top of SL hours. New shared rule `overtime_on_leave` in `attendanceSubmissionValidation.ts` blocks such a submit (client pre-check + `/api/submitAttendance` 409), `isLeaveAttendanceType` / `keepsProjectHours` keep the check aligned with what is actually saved, `/api/submitAttendance` forces `overtime_hours = 0` on leave days (SL keeps its project rows for paid-SL charging), and the home OT field is hidden for leave statuses in `OthersComponent` (Construction/Maintenance already hid it). Report edit: OT inputs are read-only on leave days, changing status to a leave code zeroes OT, and `/api/attendance-report-edit` forces OT 0. Existing bad rows are surfaced as `ignored_overtime` (red "OT 2h ignored", one-click **clear** in edit mode) + a report issue instead of being paid | `attendanceSubmissionValidation`, `payrollCalculation`, `attendanceReportService`, `types/attendanceReport`, `AttendanceReportSection`, `/api/submitAttendance`, `/api/attendance-report-edit`, `useHomeSubmit`, `OthersComponent`, `CostrDropdown`, `MaintenanceDropdown`, index §12 §16 |
| 2026-11-28 | **Vacation periods → no "no attendance record" while on leave**: new `employee_vacations` table managed from Manage Employee → "Vacation periods" (add from/to + optional note, remove). The report adds every day inside an approved period that has no Attendance row as a **V (Vacation)** day, so it counts in the card VACATION stat / Overall Summary V column, appears as a V row in the daily table, and is never listed as an issue or counted as `Not recorded` / `Missing`. Existing rows inside a range are untouched, ranges are clamped to the report window, and the same ranges feed the salary report so both agree. Synthesized V days carry 0 hours so pay is unchanged. Reads and writes degrade gracefully before the migration runs. Typical case: vacation submitted on the first day only (e.g. BS0017, Nov 15) and nothing after → 10 phantom gaps disappear | `add_employee_vacations.sql` (new), `employeeVacationService.ts` (new), `fetchEmployeeVacations.ts` (new), `ManageEmployeePanel`, `EmployeesTab`, `useEmployeeManagement`, `types/admin`, `attendanceReportService`, `salaryReportService`, `/api/attendance-report`, `fetchAttendanceReportForApi`, `fetchSalaryReportForApi`, index §0 §6.1 §8 §10 §11 §12 |
| 2026-11-26 | **Employee joining date → no pre-joining gaps in the Attendance Report**: `Employee.joining_date` is captured in the existing Add Employee form and the Manage Employee panel. The report clamps each employee's expected window to start at the joining date, so days before it are no longer listed as `no attendance record` and no longer inflate the card `Not recorded` stat or the Overall Summary `Missing` column/TOTAL. Card header shows the clamped period + `Joined {date}`; hidden days appear as grey `Before joining date` lines that never count as issues. Report checkbox "Hide days before the joining date" is remembered per department (default ON). Employees without a joining date are unchanged, and both employee writes and report reads fall back gracefully if the migration has not been run yet. No pay change (base pay is `working_hours × hourly_rate`) | `add_employee_joining_date.sql` (new), `attendanceReportPreJoin.ts` (new), `EmployeesTab`, `ManageEmployeePanel`, `useEmployeeManagement`, `employeeService`, `types/admin`, `types/attendanceReport`, `attendanceReportService`, `/api/attendance-report`, `fetchAttendanceReportForApi`, `AttendanceReportSection`, index §0 §6.1 §8 §11 §12 |
| 2026-11-26 | **Attendance Report templates** (keeping the old report intact): a `Template` picker adds `standard` (hours + OT + salary — unchanged, still default for Construction/Maintenance/All) and `attendance-only` (status counts only: Attended, P, HD AM, HD PM, H, W, V, AWO, SL, A, Recorded, Not recorded; no hours/OT/salary). Default is department-driven (`SAQIYA` → attendance-only) and the pick is remembered per department in localStorage with a "Reset to default" link. Both templates follow through: employee cards (strip + hidden Pay/OT columns), Overall Summary table, CSV export, print/PDF, WhatsApp text and the email body (`/api/payroll-report/send-email` accepts `template`). Hour-completeness issues are suppressed while attendance-only | `attendanceReportTemplate.ts` (new), `AttendanceReportSection`, `attendanceReportEmailHtml`, `payrollReportDeliveryService`, `/api/payroll-report/send-email`, index §0 §5 §8 §12 |
| 2026-11-26 | **Guard verified end-to-end** (50/50 rule cases + live 409s). Rule refinement: over-8h regular is only flagged when no OT is logged (a 10h + 2h OT day is legitimate), Half Day must still match exactly, and weekend/holiday hours are unconstrained except for the 0h submit rule | `attendanceSubmissionValidation`, index §12 §16 |
| 2026-11-26 | Attendance completeness guard: shared `attendanceSubmissionValidation.ts` blocks submit when hours are missing/non-standard/OT-mismatched or an absence reason is missing, with a "Submit anyway" typed reason saved on `Track_Attendance`. Attendance Report + Overall Summary now show the same issues per employee (merged with missing-days banner), an issues pill, a "Show only employees with issues" filter, an Issues column, and grey "Override: …" lines for explained days. WhatsApp summary carries the issue count | `attendanceSubmissionValidation`, `useHomeSubmit`, `HomeModals`, `/api/submitAttendance`, `/api/attendance-report`, `AttendanceReportSection`, `useAttendanceReport`, `attendanceReportEmailHtml`, migration `add_attendance_validation_override.sql`, index §0 §5 §6.1 §8 §11 §12 |
| 2026-11-24 | Employee List sorting: "Sort:" dropdown (Name / ID / Department / Position / Status, ascending or descending) + clickable column headers with ▲▼ indicator and `aria-sort`. Numeric-aware ID sort (`SA0002` before `SA0013`), blanks last, `Reset` restores Name A–Z | `useEmployeeFilters`, `EmployeeFilters`, `EmployeesTab` |
| 2026-11-24 | Data fix: `office_employees` `SA0037` name was a Django password hash (`pbkdf2_sha256$…`) from the 2026-03-11 import → corrected to **TAHIR NASIM**. Sync paths never write `name`, so it cannot regress. `BS` codes sitting in the Al Saqia office department are intentional transfers (hired under Bait Alshaar) — leave them | `office_employees` data, index §6.1 |
| 2026-11-24 | Add Employee: Employee ID auto-fills with the next free ID and re-fills on every department change; stays editable with a "Use {next}" reset; duplicate IDs (checked against `Employee` + BioTime `office_employees`) are rejected. **SA** = Saqiya (`SA0047` next), **BS** = Construction/Maintenance/office (`BS0055` next) | `employeeIdService`, `useEmployeeManagement`, `EmployeesTab` |
| 2026-11-10 | Project type/status save no longer rewrites `project_id` when the name is unchanged (FK on `Attendance_projects` was rejecting the whole update) | `/api/admin-projects` PATCH, `ProjectsTab` |
| 2026-09-01 | Rebase: keep sick-leave index and restore print/PDF changelog from `pages pdf` | `docs/PROJECT_INDEX.md` |
| 2026-08-31 | Paid sick leave charged to previous working day's project so employee vs project totals match | `inheritSickLeaveProjects`, attendance/salary reports, index §12 |
| 2026-08-31 | Employee/project tables show a **Sick leave** row (hours + amount) under the prior-day project so TOTAL matches salary | `SalaryReportSection` ProjectTable / EmployeeCostTable |
| 2026-08-31 | Fallback: uncharged SL hours attach to the employee’s largest project (UI + API) so the row always appears | `attachUnchargedSickLeaveToLargestProject` |
| 2026-08-25 | Fix attendance print blank pages: drop visibility:hidden (Leave/Salary/Overall still took space); hide non-print via :has(); remove break-inside:avoid on emp cards | `AttendanceReportSection` print CSS |
| 2026-08-25 | Attendance print split: Print employees (portrait/landscape) vs Print Overall Summary (always landscape, separate job) | `AttendanceReportSection`, `printPageOrientation.ts` |
| 2026-08-25 | Attendance Overall Summary always landscape (named `@page`) while employee pages follow Portrait/Landscape toggle | `printPageOrientation.ts`, `AttendanceReportSection` |
| 2026-08-25 | Fix attendance Portrait print: Salary’s global `@page landscape` on same Reports tab overrode it; inject page size at print time | `printPageOrientation.ts`, Attendance/Salary report print |
| 2026-08-25 | Attendance print: Portrait/Landscape toggle (auto short range→landscape, full month→portrait); drop named landscape page that forced Chrome landscape | `AttendanceReportSection` |
| 2026-08-11 | Fix `pnpm-workspace.yaml` allowBuilds placeholders so `pnpm dev` no longer fails with `ERR_PNPM_IGNORED_BUILDS` | `pnpm-workspace.yaml`, index §1 |
| 2026-08-11 | Construction + Maintenance overtime dropdown max raised to 12 hours (was 6 / 4) | `CostrDropdown`, `MaintenanceDropdown`, index §12 |
| 2026-08-03 | Attendance print: cap day-row height for short ranges + kill overflow scrollbars so ≤~31 days stay on one page | `AttendanceReportSection` print CSS |
| 2026-08-03 | Attendance Report employee filter: multi-select checkboxes (2+ employees); API `employee_id` comma-separated | `AttendanceReportSection`, `useAttendanceReport`, `fetchAttendanceRowsForReport`, `/api/attendance-report` |
| 2026-07-29 | Project rename from Manage Projects: PATCH updates `project_id` + `project_name` and cascades `Attendance_projects` | `/api/admin-projects` PATCH, `ProjectsTab` |
| 2026-07-29 | Fix Add Project not-null violations: POST now sets `project_id = project_name` and legacy `overtime_rate = 0` + friendly duplicate-name error | `/api/admin-projects` POST, index §6 |
| 2026-07-28 | Print/Save as PDF default name: `Baitalshaar_{dept}_{month}_{month}_{year}` (e.g. construction_june_july_2026) | `baitalshaarReportFilename`, Salary/Attendance print title, PDF APIs |
| 2026-07-28 | Salary Overall Summary print: keep employee + project totals on one landscape page (no forced break) | `SalaryReportSection` |
| 2026-07-28 | Salary print: landscape + no horizontal scrollbar; Overall Summary Cost Δ/Reason combined, compact columns | `SalaryReportSection` print CSS |
| 2026-07-28 | Salary SL variance banner lists employee ID(s) with hours (clickable → card) | `SalaryReportSection`, salary email/PDF |
| 2026-07-28 | Salary variance Reason: Sick Leave vs missing project hours; SL-explained banner (no false “fix attendance”) | `projectCostReportService`, `SalaryReportSection`, salary email/PDF |
| 2026-07-28 | Salary Overall Summary: mismatches-only filter, sort by Cost Δ, click-to-employee; OT ×1.25/×1.5/×2.5 columns (no blended rate) | `SalaryReportSection`, `salaryReportService`, `projectCostReport` types |
| 2026-07-27 | Leave Report: Department + Employee filters (generate per person / department) | `ReportsTab`, `useLeaveReportDashboard`, `reportService` |
| 2026-07-26 | SL law: calendar-year tiers (1–15→8h, 16–45→4h, 46+→0h); Overall Summary SL YTD + Full/Half/Unpaid; prior-year fetch | `sickLeaveLaw`, `fetchPriorSickLeaveDays`, `attendanceReportService`, `AttendanceReportSection` |
| 2026-07-26 | SL: show daily PAY + default 8hrs without project; hide SL project col; report edit syncs notes Attendance type | `attendanceReportService`, `AttendanceReportSection`, `attendance-report-edit` |
| 2026-07-21 | Office Overall Summary (present/complete/hours; no salary) + Print under monthly report | `OfficeEmployeesTab.tsx` |
| 2026-07-19 | Attendance/salary reports: page past Supabase 1000-row limit so late-period days are not dropped | `fetchAttendanceRowsForReport.ts` |
| 2026-06-15 | No-OT employees (foremen/supervisors): cap regular hours at 8, zero OT | `employeeRegularHours.ts`, Redux, submit, report |
| 2026-06-15 | Attendance report print: compact date row + ~31 days/page | `AttendanceReportSection` print CSS |
| 2026-06-15 | OT defaults fixed: holiday → public holiday OT, weekend → weekend OT | `resolveDefaultOvertimeType`, `CalendarOvertimeDefaultsSync` |
| 2026-06-15 | Holiday name shown on attendance home when admin date matches | `HomeCalendarDayBanner`, `holidayNameForDate` in calendar context |
| 2026-06-15 | Weekend/holiday calendar → auto OT defaults + admin holidays | `overtimeCalendar.ts`, `OvertimeCalendarContext`, `department_holidays`, Departments tab |
| 2026-06-15 | Saqiya absent reason dropdown (SL / excused / AWO) | `AttendanceEmployeeCard.tsx`, `useHomeSubmit.ts` |
| 2026-06-15 | Attendance report summary weekend days from dept `weekend_days` DB | `overtimeCalendar.ts`, `AttendanceReportSection.tsx` |
| 2026-06-15 | AI project index + post-task update rules | `docs/PROJECT_INDEX.md`, `.cursor/rules/`, `AGENTS.md`, `CLAUDE.md` |
| 2026-06 | Email + WhatsApp share for reports | `PayrollReportDeliveryPanel`, payroll APIs |
| 2026-06 | OT overlay / duplicate hours fix | `attendanceReportService`, report UI |
| 2026-06 | PDF name header | `capturePrintAreaPdf` / report PDF |
| 2026-06 | OT calculation fixes | `payrollCalculation`, `bucketOvertimeHours` |
| 2026-06 | Project cost reports | `projectCostReportService`, `SalaryReportSection` |
| 2026-06 | Half-day fixes | attendance report + office reconcile |
| 2026-06 | AWO deduction / vacation | `summarizeAttendanceDays` |
| 2026-06 | Report inline editing | `/api/attendance-report-edit` |
| 2026-05 | Office reconcile: logs-first, out-of-order punches | `biotime/sync`, reconcile RPC |
| 2026-05 | Friday half-day + 11am cutoff | `update_office_reconcile_punch_rules.sql` |
| 2026-05 | Office check-in/out edit in monthly report | `officeEmployeeReport`, attendance-edit API |
| 2026-05 | Service role route for attendance edit (RLS bypass) | `attendance-report-edit` |

---

## 17. Conventions for AI edits

1. **Payroll math:** Never reimplement in UI — extend `payrollCalculation.ts` or `buildAttendanceReport`.
2. **Attendance completeness:** Never reimplement hour thresholds — extend `attendanceSubmissionValidation.ts` (used by submit guard, API, and report).
2. **New admin tab:** Add to `VALID_TABS` in `admin/page.tsx`, create hook + service + component.
3. **New API route:** Use `createSupabaseServerClient`; admin routes check `profiles.role === 'admin'`.
4. **New DB column:** Add migration SQL in `supabase/migrations/` + update service types + §6 table entry here.
5. **Office punch logic:** Logs insert first, then reconcile RPC — do not write `worked_hours` manually.
6. **Email:** All features share `GMAIL_USER` / `GMAIL_APP_PASSWORD` — no per-feature mail env vars.
7. **Naming:** Supabase tables use mixed case (`Employee`, `Attendance`) for legacy field module; `office_*` lowercase.
8. **Components:** Prefer `src/app/components/` for new home UI; `src/app/component/` is legacy (still used).

---

## 18. AI agent entry points (auto-loaded by editors)

| File | Tool |
|------|------|
| `.cursor/rules/project-index.mdc` | Cursor (`alwaysApply: true`) — read index before, update after every task |
| `AGENTS.md` | Cursor agents, Codex, generic AI tools |
| `CLAUDE.md` | Claude Code / Claude in VS Code |
| `.github/copilot-instructions.md` | GitHub Copilot in VS Code |

All point here first. Keep this file updated; rules stay short and link to §0–§20.

## 19. Related docs

| Doc | Contents |
|-----|----------|
| `README.md` | User-facing feature guide, env setup, workflows |
| `docs/OFFICE_SCHEMA_RUN_ORDER.md` | Which migrations to run for office module |
| `docs/BIOTIME_TO_SUPABASE_OFFICE_SYNC_SPEC.md` | BioTime field mapping + table columns |
| `docs/OFFICE_EMPLOYEES_SYNC_RULES.md` | Employee sync rules |
| `scripts/README-office-biotime-sync.md` | Running BioTime sync script |
| `supabase/migrations/README.md` | Employee salary/history migration notes |

---

## 20. Maintenance — required after every AI task

**Rule:** Every agent session that edits this repo must end with an index pass.

### Closing checklist

1. List what changed (files, routes, tables, behavior).
2. Update the matching sections (only what changed):

| Change | Section(s) |
|--------|------------|
| API route | §5 + §8 |
| Page / admin tab | §4 + §8 (+ §9 if new hook) |
| DB table / column | §6 + §11 |
| Hook | §9 |
| Service | §10 |
| Env var | §2 |
| Payroll / office rule | §12 or §6 |
| Migration file | §11 |
| Module layout | §7 + §8 |

3. Add one row to **§16 Changelog**.
4. Bump **Last indexed** date at the top of this file.
5. In the final user message: state updated sections or "index unchanged."

### When index can stay unchanged

Typos, comments-only, or pure styling with no new files/routes/tables — note "index unchanged" explicitly; do not skip the check.

**Token tip:** Load this file + 1–3 targets from §0 — avoid reading whole `admin/page.tsx` or `redux/slice.ts` unless editing them.
