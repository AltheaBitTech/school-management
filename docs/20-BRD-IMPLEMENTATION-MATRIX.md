# BRD Implementation Matrix (As-Built vs MVP Target)

**Status:** Active  
**Last updated:** December 2026

This document tracks alignment with the School Operations Management SaaS BRD v1.0 **without** introducing Redis, BullMQ, or a separate notification microservice. CampusOps stays a modular monolith: **NestJS + Prisma + PostgreSQL + MUI**, with notifications via the existing `NotificationsService` and `EmailProvider`.

---

## 1. Infrastructure explicitly out of scope (for now)

| BRD / TRD mention | Purpose in a large SaaS | CampusOps approach |
|-------------------|-------------------------|-------------------|
| **Redis** | Session cache, rate limits, pub/sub, job broker | Not required for MVP; PostgreSQL + app memory suffice at demo/small-school scale |
| **BullMQ** (or similar) | Durable **background job queue**: bulk email, retries, scheduled notice publish, report generation | **Not only for notifications.** Jobs also cover reminders, exports, and fan-out. We deliver **in-request or fire-and-forget async** (`void notificationsService...`) with rows in `Notification` + sync `emailProvider.sendEmail`; failed sends mark `FAILED` in DB. Add a DB-backed outbox or queue later if volume requires it—still without Redis if desired |
| **Tailwind** | Frontend styling | **MUI v6** per `docs/19-DECISIONS-AND-PLAN.md` |

**Notifications without Redis/BullMQ:** In-app notifications are persisted in PostgreSQL. Email uses `ConsoleEmailProvider` (demo) or `ResendEmailProvider` (production). Push/SMS/WhatsApp remain provider slots in architecture docs; implement as optional channels when needed, not blocked on Redis.

---

## 2. Module alignment summary

| BRD area | Aligned today | Gaps to close (no Redis) |
|----------|---------------|---------------------------|
| Multi-tenant auth & RBAC | Yes (8 org roles, permission nav) | — (audit log UI at `/audit`) |
| Staff & departments | Yes + CSV import + invite | — |
| Complaints | CRUD, assign, history | **Photo/image attachments** (reuse `Files` module) |
| Leave | Requests, approval, balances | **Calendar view**; more notification events (submitted, approval required) |
| Notices | Publish, audiences, attachments, STUDENT + **PARENT**; scheduled publish via **Vercel Cron** | Dedicated parent login (future) |
| Visitors | Check-in/out, pass, QR, host notify, photo, repeat lookup | **Badge** polish beyond pass/QR (OP-VIS-1) |
| Assets | CRUD, staff/student assignment, warranty alert list filter | — |
| Events | CRUD | **Calendar UI** |
| Approvals | Leave wired | Purchase/budget/maintenance **types** (productize or document as post-MVP) |
| Documents | 5 PDF templates; student self **bonafide** request | ID cards, template editor (deferred in decisions) |
| Reports | Hub + metrics APIs | **Export** PDF/Excel/CSV from UI |
| Fees & students | Beyond original BRD; **student CSV import** | Keep; already in plan |
| Platform / billing | — | Subscription & Super Admin analytics (Track 4) |
| Notifications | Leave, visitor check-in, complaint assign/status, notice publish, document generated | Further events per `docs/10-NOTIFICATIONS-DOCUMENTS-AUDIT.md` |

---

## 3. Recommended implementation tracks (order)

### Track 1 — Demo credibility (BRD-visible) — **implemented**

1. Visitor **host notification** on check-in (in-app + email when configured) ✅
2. Complaint **image upload** (link `File` to complaint) ✅
3. Notice **attachments** + **STUDENT** audience ✅
4. Leave & events **calendar** (`/calendar`, `GET /calendar`) ✅
5. Dashboard **asset alerts** widget ✅
6. Reports **CSV export** (`export.csv` on all six report modules; complaints UI has Export button) ✅

**Before testing:** apply migration `20261004120000_track1_brd_attachments_student_audience` (`pnpm prisma:migrate:deploy` or `prisma db push` in dev). Re-run `pnpm --filter @campusops/api seed:org-roles` if Teacher should upload complaint photos (`file.create` added).

**Production / staging deploy (roles):** after API deploy and `prisma migrate deploy`, run `pnpm --filter @campusops/api seed:org-roles`. This upserts the nine org role templates from `ORGANIZATION_ROLE_DEFINITIONS` for every non-platform organization: role names refresh, permissions are **replaced** to match code (extras on those system roles are removed; permissions not in code are not added silently except via a code change). Custom roles outside the template list are untouched. Users must re-login (or refresh) to pick up permission changes in JWT-scoped sessions.

**Complaint completion photos:** maintenance staff use `GET /complaints/:id/attachments/:fileId` (requires `complaint.view` + complaint scope). They do **not** receive global `file.view`. School Admin and other org-wide complaint roles keep using the same endpoint or `GET /files/:id` when they hold `file.view`.

**Post-QA backlog & open points:** see `docs/21-OPEN-POINTS-AND-QA-BACKLOG.md` (session idle/refresh, visitors filters, teacher nav, form UX plan, product open points).

### Track 2 — Operations depth

7. Expand `NOTIFICATION_EVENT_KEYS` + handlers (complaint assigned/status, notice published, etc.)
8. School **audit log** read-only UI (`audit.view`)
9. Visitor photo on create/edit

### Track 3 — Documents & assets

10. Asset maintenance reminders in UI
11. Student self-service **certificate request** flow (if in BRD scope)

### Track 4 — SaaS platform (later)

12. Plans, billing, platform analytics

---

## 4. Definition of “100% BRD align” for this repo

- **Functional:** All BRD MVP modules behave as specified (workflows, attachments where required, notifications to the right users, exports, calendars, role-appropriate UX).
- **Technical:** Same security model (tenant isolation, RBAC, audit). Async work does not require Redis; reliability comes from DB state and idempotent handlers.
- **Explicit exclusions:** Redis, BullMQ, Tailwind rewrite, full push/SMS/WhatsApp unless a provider is configured, ID card designer, full billing—unless promoted from Track 4.

---

## 5. Verification plan (after each track or feature slice)

Use this as the **done checklist**. A BRD gap is not closed until the relevant rows below pass.

### 5.1 Automated gates (every PR / before demo)

| Step | Command | Expect |
|------|---------|--------|
| Lint | `pnpm lint` | No errors |
| Types | `pnpm typecheck` (or `cd apps/api && pnpm exec tsc --noEmit` if API is running and Prisma generate hits Windows EPERM) | Clean |
| Web unit tests | `pnpm --filter @campusops/web test` | All pass (Vitest) |
| API unit tests | `pnpm --filter @campusops/api test` | All pass; integration suites **skipped** unless DB flag set |
| API + DB integration | `RUN_DB_TESTS=true pnpm --filter @campusops/api test` | All pass (requires Postgres + migrated schema) |

**New code expectations (per `.cursor/rules/08-testing.mdc`):**

- **Unit:** business rules, permission decisions, notification recipient resolution, export column logic, audience targeting.
- **Integration:** tenant isolation (Org A cannot read Org B files/notifications), API contracts, file upload + download auth, migration applies cleanly.
- **Negative security:** missing permission → 403; wrong org resource ID → 404/403; student cannot access staff-only endpoints.

Run integration tests locally after Prisma schema changes:

```bash
pnpm db:up
pnpm prisma:migrate:deploy   # or prisma db push in dev if deploy blocked
RUN_DB_TESTS=true pnpm --filter @campusops/api test
```

### 5.2 Per-track verification (functional)

| # | Feature | Automated | Manual smoke |
|---|---------|-----------|--------------|
| 1 | Visitor host notify on check-in | Integration: create visitor with host staff → assert `Notification` row for host `userId`, correct `eventKey`; mock email called once | Receptionist checks in visitor; host (Teacher) sees bell notification; API logs show console email if no Resend |
| 2 | Complaint images | Integration: upload image → link to complaint → download only with `complaints.view` + same org; other org 404 | Staff creates complaint with photo; detail shows thumbnail; unauthorized role cannot download |
| 3 | Notice attachments + STUDENT audience | Integration: publish notice with STUDENT audience → student user in list feed; attachment download auth | Admin publishes to students; student portal home/notices shows it; staff-only notice hidden from student |
| 4 | Leave & events calendar | Web tests: calendar renders events/leave in range; API tests for list queries by date | Admin opens calendar; leave block matches approved leave; event appears on correct day |
| 5 | Dashboard asset alerts | Unit: alert rules (warranty/end date); integration: metrics endpoint includes alert count | Admin dashboard shows alert card; clicking drills to assets filter |
| 6 | Reports export | Integration: export endpoint returns CSV/PDF with correct headers and row count; permission `reports.export` | Accountant exports report; file opens in Excel; large school page does not OOM (reasonable limit) |
| 7 | More notification events | Spec per event key: only intended recipients; idempotent on retry | Trigger each workflow once; verify in-app list + email mock |
| 8 | Audit log UI | Integration: `audit.view` required; pagination | School admin sees own org entries only |
| 9 | Visitor photo | Same pattern as complaint files | Pass photo on new visitor; appears on pass page |

### 5.3 Role-based manual smoke (end of Track 1)

Use **one org**, three logins (re-seed roles if permissions changed: `pnpm --filter @campusops/api seed:org-roles` or project script).

| Persona | Login | Walkthrough |
|---------|-------|-------------|
| **School admin** | `SCHOOL_ADMIN` | Dashboard (alerts), reports export, publish notice with attachment, complaints with image |
| **Receptionist** | `RECEPTIONIST` | Visitor check-in → confirm host notified; visitor pass/QR |
| **Student** | `STUDENT` | Notices (student audience only), profile/fees unchanged, no staff routes in nav |

**Tenant isolation spot-check:** second org user must not see first org complaint file, notice, or notification by ID (browser or API client).

### 5.4 Regression bundle (quick)

After any Track 1 change, re-run:

1. `pnpm --filter @campusops/web test`
2. `RUN_DB_TESTS=true pnpm --filter @campusops/api test` (modules touched: `visitors`, `complaints`, `notices`, `notifications`, `files`, `reports`)
3. ~15 min manual smoke table above

Document failures in the PR / commit message with module name and test name.

### 5.5 What we do not require for “verified”

- Redis/BullMQ load tests
- A live Resend inbox check on every change (console provider is enough in dev; set `EMAIL_PROVIDER=resend` to deliver)
- Full E2E Playwright suite unless added later; manual smoke substitutes for demo readiness

---

## 6. Tester triage (December 2026)

Dark-mode alerts, accountant student-fee access, receptionist visitor photos, report mobile tables, document currency text, and duplicate document generation are implemented. See `docs/21-OPEN-POINTS-AND-QA-BACKLOG.md` section 0b for what stays as designed (transport overlap, explicit event completion, fee permission names, session refresh) and what still needs a product decision (payroll, library, marksheets, phone proctoring, staff reactivation, role removal, fee-structure edits).

Contract changes from that pass:

- `GET /fees/students` lists active students for fee assignment and requires `fee.view`.
- `document.regenerate` lets a School Admin generate another copy. Without it, the same owner and type returns `DOCUMENT_ALREADY_GENERATED`. Regeneration writes an audit row.
- `GET /student-self/documents` lists documents for the signed-in student.
- Approval responses include `submittedByName` and `submittedByDesignation`.
- Event participants include `displayName`, `participantCode`, and `detail`.
- PDF currency is `INR` plus grouped digits, because the PDF font has no rupee glyph.

## 7. References

- `docs/01-PRODUCT-SCOPE.md`
- `docs/10-NOTIFICATIONS-DOCUMENTS-AUDIT.md`
- `docs/19-DECISIONS-AND-PLAN.md`
- `.cursor/rules/08-testing.mdc`
- `.cursor/rules/00-project-overview.mdc` (active phase commands)
