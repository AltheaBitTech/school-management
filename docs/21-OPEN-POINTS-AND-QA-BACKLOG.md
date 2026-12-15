# Open Points, QA Backlog & Planning (Post–Track 1)

**Status:** Living backlog — QA fixes from §11 implemented Oct 2026  
**Last updated:** December 2026  
**Related:** `docs/20-BRD-IMPLEMENTATION-MATRIX.md`, `.cursor/rules/11-forms-validation.mdc`, `.cursor/commands/ui-design-elevation.md`

This document captures findings from manual QA (Receptionist, Teacher, School Admin), proposed fixes, and **open product questions** to resolve before or during the next implementation pass.

---

## 0b. Tester findings triage (15 Dec 2026)

Verdicts against the current code. Implemented items are in the application. The rest stay as written here.

### Fixed in this pass

- Dark-mode alerts use solid text and background tokens, because severity `.light` colors are 14% tints and were being used as alert text.
- Accountants open Student Fees through `GET /fees/students` (`fee.view`). The page no longer treats a student-directory 403 as a full-page denial. `student.view` stays off the Accountant role.
- Receptionists have `file.create`. Register & check in stays disabled while a visitor photo upload is in progress or has failed. Re-seed organization roles so existing receptionists pick this up (`pnpm --filter @campusops/api seed:org-roles`).
- Payment dates cannot be in the future (organization timezone). Fee date fields ask for `YYYY-MM-DD` instead of a raw ISO 8601 validator message.
- Audit timestamps use a readable date and time. Password setup and reset can show or hide the password. Profile navigation uses the institution label (School, College, or Institute).
- Approval detail shows the requester name and designation. Notice lists include the current user's read state.
- Parent invites still store a unique code on the staff record. When the selected role is Parent, the field is labelled Parent code.
- Report breakdown tables for attendance by department and visitors by purpose and host stay as compact tables on phones. Report filters collapse on narrow screens. Complaints and leave breakdowns use grouped queries instead of one query per department. A complaints failure no longer also says the report is unavailable.
- Event participants come from the API with name, code, and class or department, including for roles that cannot list the student directory.
- PDF amounts print as `INR 45,000` because Helvetica has no rupee glyph. Salary certificates include the joining date when it exists, and the amount in words is taken from the numeric salary. Experience letters are blocked until a joining date is saved. Generating the same document again returns a conflict unless the caller has `document.regenerate` (School Admin), which writes an audit row. Students can list their own documents.
- Visitor badge printing uses the shared print frame. The pass page link to the badge is outside the printed area.
- Staff attendance has Mark all present and Save all. My Attendance is paginated. Student attendance cannot be saved on Sunday. The attendance report has Daily, Weekly, and Monthly presets and a week grid for the loaded page. Opening student attendance from a profile keeps the selected date.

### Kept as designed

- Recent fee assignments already show the student name. A missing name was the Accountant access failure above.
- Accountant leave self-service is not part of that role. Teachers and Staff have `staff.self.leave.*`. Adding it is a product choice, not a defect.
- There is no separate Student Fees permission. `fee.view` already covers structures and student fees.
- Department codes stay immutable because other records refer to them.
- Transport refuses stop removal while students are assigned, and refuses a second assignment that overlaps dates. Both guards are intentional.
- Event completion is an explicit action. The calendar shows scheduled events only, not drafts.
- Teachers do not get `event.manage_participants`. Names on the participant list no longer depend on `student.view`.
- Per-question exam marks already exist. "Not saved yet — retrying" is the save-retry state.
- Session expiry already refreshes once, then sends the user to sign in. Super Admin "invalid credentials" means the platform admin was not bootstrapped (`PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD`, `pnpm bootstrap:platform-admin`).
- Fee structures are created rather than freely edited, so issued assignments keep their amount.
- ID card settings stay photo, code, and footer until student photos exist in the schema.
- Transfer certificates and payroll salary slips are not feasible: there is no transfer-certificate model and no payroll tables.
- Phone-use detection during exams needs object detection and is rejected for now.

### Still needs a product decision

- Shared staff search that shows designation and department (complaints, assets, visitor host, events).
- Reactivating an offboarded staff record, and removing or replacing a role after invite.
- Limited fee-structure edit (name, due date, status) with the amount locked after students are assigned.
- Letting teachers manage participants only on events assigned to them.
- Accountant or student home dashboards, fee export, payroll, library, activities as a separate module, and marksheet publishing. These sit outside the locked phases in `docs/23-REMAINING-WORK-PLAN.md`.

## 0a. Vercel tester findings (24 Nov 2026)

The deployed probe and the code follow-up are in `docs/24-VERCEL-SUPABASE-TRIAGE.md`. Library management, marksheet approval, and online admissions stay out of scope (academic ERP). Activities are event types (`WORKSHOP`, `COMPETITION`, `EXHIBITION`). School profile contact details live on `OrganizationSettings.documentSettings` and show on PDF headers.

## 0. Immediate environment fix (blocks several features)

Several failures are **not application logic bugs** — the database is missing Track 1 tables:

| Error | Cause |
|-------|--------|
| `public.ComplaintAttachment does not exist` | Migration not applied |
| `public.NoticeAttachment does not exist` | Migration not applied |
| `NoticeAudienceType` value `STUDENT` missing | Same migration / `db push` |

**Action before retesting complaints/notices:**

```bash
pnpm db:up
pnpm prisma:migrate:deploy
# dev fallback: cd apps/api && pnpm exec prisma db push
```

Until this runs, complaint/notice submit with attachments will always fail.

---

## 1. Session & refresh (Receptionist still “logged in” after ~2 hours)

### What you observed

After ~2 hours, refresh still shows an active session; you expected idle timeout and forced re-login.

### How it works today

| Layer | Behavior |
|-------|----------|
| **Access JWT** | Default **15 minutes** (`JWT_ACCESS_EXPIRES_IN`, e.g. `15m`) |
| **Refresh cookie** | Default **7 days** (`JWT_REFRESH_EXPIRES_IN`, e.g. `7d`) |
| **Web `AuthSessionProvider`** | Calls `refresh` **once on first load** if in-memory access token is empty |
| **API calls (`apiClient`)** | Send Bearer token; **no automatic refresh on 401** |
| **Idle timeout** | **Not implemented** (no client idle timer, no server “last activity” policy) |

So after 2 hours:

- A **full page reload** can still succeed via the **refresh cookie** (valid up to 7 days) → feels “still logged in” (by design for refresh-token SaaS, not idle logout).
- If the tab stayed open and access token expired **without** reload, API calls can return **401 Unauthorized** (e.g. Visitors list showing “Unauthorized”) while the UI may still show the user as logged in.

### Proposed solution (for discussion)

**Track A — Industry baseline (recommended)**

1. **401 interceptor:** On any API 401, try `POST /auth/refresh` once; retry request; else clear session → redirect `/login?reason=session_expired`.
2. **Proactive refresh:** Refresh access token before expiry (e.g. at `expiresIn - 60s`) while tab is visible.
3. **Idle logout (product policy):** e.g. **30–60 minutes** no pointer/keyboard activity → call `logout`, clear tokens, redirect to login with message. Configurable per org later.
4. **Absolute session cap (optional):** Shorter `JWT_REFRESH_EXPIRES_IN` for school kiosks (e.g. reception desk: 8h refresh max).

**Track B — Stricter kiosk mode (Receptionist)**

- Shorter refresh TTL + mandatory idle logout on shared reception PC.

**Open product question**

- What idle timeout do schools expect? (15m / 30m / 1h / end of day)

---

## 2. Visitors module — bugs & open points

### 2.1 Bugs (fix in next sprint)

| # | Issue | Root cause (code) | Proposed fix |
|---|--------|-------------------|--------------|
| V1 | **Mobile accepts arbitrary strings** | `CreateVisitorDto.mobile` is `@IsString()` only | Add phone validation (India: 10-digit mobile, optional `+91`), mirror on web with `react-hook-form` + zod or MUI `inputMode="numeric"` + pattern |
| V2 | **“All statuses” still shows only checked-in** | `VisitorsService.list` defaults `status: CHECKED_IN` when query omits status | When client sends “all”, omit status filter entirely (API + web contract: empty = all) |
| V3 | **Visitors list “Unauthorized”** | Expired access token + no refresh on API client (see §1) | 401 refresh interceptor + optional re-fetch after login |
| V4 | **Host filter empty for Receptionist** | List page still uses `listStaff` (`staff.view`) | Use `GET /visitors/host-staff` (already added for register form); apply same on list filters |
| V5 | **Register form permission** | Was `listStaff` 403 | Fixed via `host-staff` endpoint — ensure API deployed |

### 2.2 Open points (product — park)

| ID | Topic | Notes |
|----|--------|--------|
| OP-VIS-1 | **Temporary visitor ID / badge** | Real offices issue a physical or printable badge (number, QR, valid today). Today: `visitorCode` + pass page exists; clarify BRD: badge print template, re-use same visitor on repeat visits, photo on badge? |
| OP-VIS-2 | **Repeat visitor** | Pre-fill by mobile lookup vs new record each visit |
| OP-VIS-3 | **Checkout UX** | Prominent checkout on list/detail; history report by date |

---

## 3. Teacher cannot see Complaints

### What you observed

Teacher (John Smith) only sees **My workspace** (dashboard, attendance, leave) — no Complaints in sidebar.

### Root cause

- **TEACHER** role in `system-roles.ts` **includes** `complaint.view` and `complaint.create`.
- **Navigation:** `isStaffSelfServiceUser()` is true when user has `staff.self.view` and is **not** an “operational dashboard” user → AppShell shows **only** `STAFF_SELF_NAV_GROUP`, which **does not** include Complaints.

So this is a **UX / nav design gap**, not missing RBAC on the API.

### Proposed fix (discussion)

| Option | Description |
|--------|-------------|
| **A (recommended)** | Add **“Complaints”** (and optionally **Notices**) to staff self nav when `complaint.view` / `notice.view` present |
| **B** | Merge teacher into “light ops” nav: staff self + permitted workflow modules |
| **C** | Keep nav minimal; add **Quick actions** on staff dashboard for “Log complaint” |

Also verify DB role permissions after `seed:org-roles` if API 403 on submit.

---

## 4. Complaints — photo upload & submit

### Symptoms

- Admin/teacher: photo attaches (“1 file attached”) but **no preview thumbnail**
- Submit fails with **ComplaintAttachment table missing** (§0)

### Proposed fix (after migration)

| Item | Approach |
|------|----------|
| Preview | Show chip/thumbnail + remove; use authenticated file URL or blob preview for images |
| Validation | Client: file type/size; server: already validates image MIME |
| Teacher path | Nav fix (§3) + `file.create` on TEACHER (already in role seed) |

---

## 5. Notices — admin schedule/publish failure

Same as §0: **NoticeAttachment** table + **STUDENT** enum. After migration, retest schedule/publish with attachment.

**UX backlog:** attachment list with filename + remove before publish (same pattern as complaints).

---

## 6. Calendar & leave alignment

### What you observed

- **Calendar** (`/calendar`) empty
- Leave creation UX feels misaligned with BRD; weak validation and form feel

### Root causes

| Item | Explanation |
|------|-------------|
| Empty calendar | `GET /calendar` requires `dashboard.view` — **Teacher/Receptionist don’t have it**; only ops roles see data. Calendar only shows **approved/pending leave** + **events** in range — no items if none exist |
| BRD vs code | BRD Track 1 added **read-only ops calendar**; full leave module already exists under **Leave** (admin) and **My leave** (staff). Product need: **one calendar** that respects role (staff sees own leave; admin sees school) |
| Leave forms | Not yet through **Form UX elevation** pass (single schema validation, consistent `FormPageShell`, date rules) |

### Proposed plan (discussion)

1. **Role-aware calendar API:** `leave.view` / `staff.self.leave.view` → scoped events
2. **Link calendar → leave detail** and **“Submit leave”** for staff
3. **Leave form pass:** shared validation (start ≤ end, balance check messages, attachment if any)
4. Reconcile with BRD: confirm attendance module removal vs reports-only attendance

---

## 7. Assets — categories & student assignment

### What you observed

- Want **Mobiles** and **Tablets** in category dropdown
- Question: should **students** receive assignable assets (school phones)?

### Open points (park)

| ID | Topic |
|----|--------|
| OP-AST-1 | **Student asset assignment** — custody, return on exit, link to student record, permissions (`asset.assign` vs student role), liability/reporting |
| OP-AST-2 | **Category seed** — add Mobiles, Tablets (migration/seed vs org-admin configurable categories) |

### Form UX

Asset register form called out as **basic** — include in **Form & validation elevation** (§9).

---

## 8. Reports — empty CSV & clumsy filters

### What you observed

- Export CSV available with **zero rows**
- Filter layout feels cluttered

### Proposed fixes

| Item | Approach |
|------|----------|
| Empty export | Disable **Export CSV** when `report.data.length === 0` or `total === 0`; tooltip “No rows to export” |
| Empty state | Clearer copy + suggest widening filters |
| Filters | `ReportFilterBar` pattern: row 1 date range, row 2 dimensions, collapsible “Advanced”; align with `ListPageShell` |
| All report pages | Reuse component; add Export only where API exists (6 modules) |

---

## 9. Form validation & UI/UX — cross-cutting plan (discussion)

**Goal:** Industry-standard forms (clear errors, disabled submit until valid, consistent layout) per `07-ui-ux.mdc` (filled inputs, shells already exist).

### Proposed phases (no code until approved)

| Phase | Scope | Deliverables |
|-------|--------|----------------|
| **F1 — Standards doc** | `docs/22-FORM-VALIDATION-STANDARDS.md` | Phone, email, dates, money, required arrays; when to validate client vs server; error copy |
| **F2 — High-traffic forms** | Visitors, Complaints, Notices, Leave (staff + admin), Assets, Students new | `react-hook-form` + zod (or existing pattern if repo adds one); inline errors; submit guard |
| **F3 — File uploads** | Complaints, Notices, Leave attachments | Preview, remove, progress, max size messaging |
| **F4 — Reports UX** | All report pages | Filter bar component, export rules |
| **F5 — Visual polish** | Density, section titles, helper text | Extend `ui-design-elevation.md` Phase G (forms) |

### Modules explicitly mentioned in QA

- Visitors (mobile validation, status filter)
- Complaints (photo preview, teacher access)
- Notices (attachments, audiences)
- Leave (staff + admin flows, calendar integration)
- Assets (categories, validation)
- Reports (filters + export)

---

## 10. Bulk student CSV import (open point)

| ID | Topic |
|----|--------|
| OP-STU-1 | **Bulk student import** analogous to staff CSV (`roleCode` N/A; class/section/roll/guardian columns) |

**Discussion points:** student login provisioning (invite?), duplicate `studentCode`, update vs create-only, photos optional.

---

## 11. Suggested implementation order (after plan approval)

1. **Ops:** DB migration + `seed:org-roles` + user re-login  
2. **Session:** 401 refresh + idle logout policy (config)  
3. **Visitors:** V2 status filter, V1 phone validation, V4 host filter on list  
4. **Teacher complaints:** Nav + file preview  
5. **Calendar:** Role-scoped calendar + staff visibility  
6. **Reports:** Export guard + filter layout  
7. **Forms F2–F3** module by module  
8. **Open points** OP-VIS-1, OP-AST-1, OP-STU-1 as separate BRD decisions  

---

## 12. Traceability to `20-BRD-IMPLEMENTATION-MATRIX.md`

Track 1 features are **implemented in code** but QA shows **environment + auth UX + nav + validation** gaps. Track 1 verification checklist should not be signed off until §0 is done and §1–§3 critical bugs are addressed.

---

## 13. QA fix batch (implemented)

| Area | Done |
|------|------|
| Session | 401 → refresh → retry; idle logout **60m**; login messages for `idle` / `session_expired` |
| Visitors | All-status API filter; host-staff on list; India mobile validation (API + register form) |
| Teacher nav | Complaints, Notices, Calendar in staff self nav when permitted |
| Calendar | API scoped by `leave.view` / `staff.self.leave.view` / `event.view` (no `dashboard.view` gate) |
| Leave (staff) | `FormPageShell`, date range validation, submit guard |
| Complaints | `FormPageShell`, image preview + remove |
| Reports | Complaints export disabled when empty; `ReportFilterPanel` |
| Assets seed | **Mobiles** and **Tablets** categories in default seed definitions |

## 14. Track 2 batch (implemented)

| Area | Done |
|------|------|
| Audit | `/audit` UI (`audit.view`), filters + pagination |
| Notifications | `complaint.assigned`, `complaint.status_changed`, `notice.published`, `document.generated` (+ existing leave/visitor) |
| Visitors | Optional `photoFileId`; `GET /visitors/lookup?mobile=` repeat prefill; pass shows **visitor code** |
| Notices | `FileAttachmentUploadField` on create (preview/chips); STUDENT audience |
| Reports | All six report pages: `ReportFilterPanel` + `ReportExportCsvButton` (empty export disabled) |

## 15. BRD completion batch (no Redis / no new notification work)

| Area | Done |
|------|------|
| Notices | **PARENT** audience (student-portal users); edit page audiences + attachments; **Vercel Cron** `GET /cron/publish-scheduled-notices` + `publishDueScheduledNotices()` |
| Students | Bulk CSV import API + **Import CSV** UI |
| Assets | Assign to **student** (API + detail/list UI); `warrantyAlert` list filter + dashboard link |
| Student self | `POST /student-self/certificates/bonafide` + profile UI |
| Docs | `docs/22-FORM-VALIDATION-STANDARDS.md` |

**Explicit exclusions (unchanged):** more notification events beyond the current set, Redis, BullMQ, billing (Track 4), ID card designer, template editor, full parent portal, OP-VIS-1 badge polish. Resend delivery is available when `EMAIL_PROVIDER=resend`.

**Still open (lower priority):** Form elevation F1–F5, proactive token refresh, push/SMS.

---

## Changelog

| Date | Note |
|------|------|
| Oct 2026 | Initial backlog from multi-role QA session |
| Oct 2026 | §13 QA fix batch shipped (session, visitors, nav, calendar, forms partial, reports complaints) |
| Oct 2026 | §14 Track 2 batch (audit UI, notifications, visitor photo/lookup, notices attachments UX, all report exports) |
| Oct 2026 | §15 BRD batch (PARENT notices, cron publish, student CSV, asset→student, student bonafide, warranty filter) |
| Oct 2026 | Phases 1–7: logo, visitor badge, ID cards, proactive refresh, report PDF, operational approvals, parent portal |
