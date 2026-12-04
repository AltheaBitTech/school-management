# 18 — Online Exams & Proctoring

Objective exams (single choice, multiple choice, true/false) that staff schedule for classes, sections/batches or
hand-picked students, with automatic marking and browser-based proctoring. Module: `apps/api/src/exams`.

## Permissions

| Code | Grants | Default roles |
| --- | --- | --- |
| `exam.view` | List exams, see questions **with answers**, targets | SCHOOL_ADMIN, PRINCIPAL |
| `exam.manage` | Create/edit/delete drafts, questions, assigned students | SCHOOL_ADMIN, PRINCIPAL |
| `exam.publish` | Publish, move back to draft, cancel, archive, release results | SCHOOL_ADMIN, PRINCIPAL |
| `exam.monitor` | Live roster, attempt timeline, end an attempt, misconduct review | SCHOOL_ADMIN, PRINCIPAL |
| `student.self.exam.take` | Take assigned exams, see own released results | STUDENT |

Teachers get nothing by default: an admin grants these to TEACHER or a custom role in Roles & permissions.
Migration `20261130151915_exams` registers the codes and grants them to existing organizations.

## Model

`Exam` → `ExamQuestion` → `ExamQuestionOption`; `ExamTarget` (CLASS | SECTION | STUDENT, CHECK constraint enforces
shape); `ExamAttempt` (one per student per exam) → `ExamAnswer`, `ExamProctorEvent`.

- **Eligibility is dynamic**: evaluated when the student acts, so students added to a targeted section later see the
  exam. A student with an attempt keeps access even if later un-targeted.
- **Lifecycle**: `DRAFT → PUBLISHED → ARCHIVED`, `DRAFT|PUBLISHED → CANCELLED → ARCHIVED`, `PUBLISHED → DRAFT` only
  while no attempt exists. Phase (`UPCOMING | LIVE | ENDED`) is derived from the window. Questions and settings are
  editable only in DRAFT; targets until the exam ends.
- **Timing**: a student may start in `[startAt, endAt)`; deadline = `min(start + duration, endAt)`. Writes are accepted
  until deadline + 15 s grace. Expired attempts are auto-submitted lazily on any read (no cron needed).
- **Grading**: exact-set match (multiple choice is all-or-nothing); wrong answers deduct `negativeMarks`; unanswered = 0.
  Finalization is guarded by `status = IN_PROGRESS`, so submit / auto-submit / termination grade exactly once.
  Answer rows are graded with one `updateMany` per distinct `(isCorrect, marks)` pair (constant round trips), and
  finalizing transactions use `EXAM_FINALIZE_TX_OPTIONS` (20 s) instead of Prisma's 5 s default. Every writer locks
  the attempt row before its answers (`saveAnswer` re-checks `IN_PROGRESS` under the lock), so a save racing a submit
  cannot deadlock or land after the attempt closed. Prisma tx timeouts / deadlocks / pool timeouts
  (`P2028`/`P2034`/`P2024`, and raw-query `P2010` with SQLSTATE `40P01`/`55P03`/`40001`) surface as 503
  `TRANSIENT_DB_ERROR` (retryable) rather than 500. When the timer expires, the client auto-submits and retries a
  failed submit with backoff (2 s, 4 s, 8 s, then 10 s). After deadline + grace the server closes the attempt itself
  and answers 409 `EXAM_ATTEMPT_CLOSED`, which ends the retries.
- **Results**: released by `exam.publish` only after the exam ends. A `MISCONDUCT` review withholds the student's score.

## Proctoring (free, in-browser)

| Signal | How | Counts as violation |
| --- | --- | --- |
| `TAB_HIDDEN` | `visibilitychange` → hidden | yes |
| `WINDOW_BLUR` | focus left while page still visible (another window/app on top) | yes |
| `FULLSCREEN_EXIT` | `fullscreenchange` (when required and supported) | yes |
| `COPY_ATTEMPT` / `PASTE_ATTEMPT` | copy/cut/paste events and Ctrl/⌘+C/X/V — also blocked | yes |
| `CONTEXT_MENU` / `KEYBOARD_SHORTCUT` | right-click, print/save/find/devtools/PrintScreen — blocked | no (context only) |
| `NO_FACE` (≥5 s) / `MULTIPLE_FACES` (≥2 s) | MediaPipe face detector (Apache-2.0) on the webcam, on-device | yes |
| `CAMERA_UNAVAILABLE` | camera track ended / missing | yes |
| `SESSION_REPLACED` | exam opened in another tab/device (server-side) | yes |

- **Single active tab**: `start` returns a session token (SHA-256 stored). The browser keeps it in `sessionStorage`, so a
  reload resumes silently; any other tab/device gets a new token, the old one receives `409 EXAM_SESSION_REPLACED`.
- **Violation limit**: optional `violationLimit`; reaching it ends the attempt (`TERMINATED`) under a row lock.
- **Privacy**: no video or images leave the device; only event types and timestamps are stored. Client timestamps are
  clamped to `[attempt start, server now]`; `details` is sanitised to ≤ 8 short scalar fields.
- **Limits**: browser proctoring deters and records — it cannot stop a second device or a person off-camera. Treat it
  as evidence for the invigilator's review, not an automatic verdict.
- MediaPipe WASM/model load from jsDelivr / Google Storage by default; set `NEXT_PUBLIC_MEDIAPIPE_WASM_URL` and
  `NEXT_PUBLIC_FACE_MODEL_URL` to self-host. If the detector fails to load, no face events are raised.

## API (`/api/v1`)

Staff (`exams`): `GET /exams`, `POST /exams`, `GET|PATCH|DELETE /exams/:id`, `POST /exams/:id/questions`,
`PUT|DELETE /exams/:id/questions/:questionId`, `PUT /exams/:id/questions/order`, `PUT /exams/:id/targets`,
`POST /exams/:id/{publish|unpublish|cancel|archive|release-results}`, `GET /exams/:id/roster`,
`GET /exams/:id/attempts/:attemptId`, `POST /exams/:id/attempts/:attemptId/{terminate|review}`.

Student (`student-self`): `GET /student-self/exams`, `GET /student-self/exams/:examId`,
`POST /student-self/exams/:examId/start`, `GET /student-self/exams/:examId/result`,
`PUT /student-self/exam-attempts/:attemptId/answers/:questionId`,
`POST /student-self/exam-attempts/:attemptId/{heartbeat|events|submit}`.

The answer/heartbeat/event/submit/start endpoints skip the per-IP throttle (a lab behind one NAT would trip it); they
are authenticated, session-token bound and size-limited.

Error codes: `EXAM_*` in `exams/constants/exam.constants.ts`.

## Web

- Staff: `/exams`, `/exams/new`, `/exams/:id` (Overview · Questions · Assigned · Live monitor), `/exams/:id/edit`,
  `/exams/:id/attempts/:attemptId`.
- Student: `/student/exams`, `/student/exams/:id/result`, and the distraction-free runner `/exam-session/:id`
  (route group `(exam)`, no app shell).
