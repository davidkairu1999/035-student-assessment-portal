# Verification record

Date: **2026-12-02**. **Implemented — local verification and source release PASS.** The published application commit has a matching successful CI run. All fixtures are synthetic; tests use isolated local databases and no actual student records.

| Check | Actual result |
| --- | --- |
| pytest | 90 tests passed in 2.24 seconds |
| Backend statement coverage | 471/490 statements, 96.12% |
| Backend branch coverage | 88/94 branches, 93.62% |
| Combined backend coverage | 95.72% |
| Backend lint/format/consistency/audit | Ruff lint/format passed for 14 files; `pip check` passed; all 52 pinned packages audited with zero known vulnerabilities |
| Source/wheel builds | Passed with `python -m build --no-isolation` |
| Clean installed-wheel verification | Passed: actual HTTP setup/enrollment, bulk scoring, missing/zero, rollback, report agreement, editing and process-restart persistence |
| Vitest | 44 tests passed in four files |
| Frontend statement coverage | 302/320 statements, 94.37% |
| Frontend branch coverage | 273/300 branches, 91.00% |
| Frontend function and line coverage | 110/119 functions, 92.43%; 167/169 lines, 98.81% |
| Frontend install/lint/typecheck/build/audit | `npm ci` installed 207 packages and audited 208; ESLint, strict TypeScript and production build passed; zero known npm vulnerabilities |
| Actual full-stack browser workflows | Eight tests passed in 8.0 seconds on the final production build |
| Three-width keyboard/axe/overflow checks | Passed at 375, 768 and 1440px; zero axe violations, document overflow or page errors |
| Actual screenshots and visual review | All three actual captures visually reviewed; passed |

The [README](../README.md#verify) provides reproducible commands. Backend checks used Python 3.12.14. Coverage includes the `assessment` package and its CLI, whose 19 statements and six branches were not executed by the unit suite. The app/database/models/service modules reached 100% within the measured scope. Separate installed-wheel subprocess checks do not change those unit-coverage counts. Raw backend coverage and audit results are `backend/coverage.json` and `backend/audit.json`.

Independent implementation review examined backend models/schema/service and frontend contracts, state, forms and reports. It verified explicit null handling, pooled graded denominators, Decimal/BigInt half-up agreement, shared report snapshots, class-scoped composite foreign keys and bulk write transactions. The UI guards current-class state, aborts obsolete requests and protects dirty class switches. This review is not a security certification.

Fresh installed-wheel verification imported `assessment` from an isolated environment's `site-packages` outside the source tree and ran `pip check`. Actual HTTP checks created classes, students, enrollments and assessments, bulk-saved scores, distinguished missing from zero, rejected a foreign-roster mutation atomically, compared reports, edited a score and verified records after restarting the process. Owned server and temporary resources were cleaned.

Frontend V8 coverage scope is configured in `frontend/vite.config.ts`. Unit/component tests exercise score parsing, half-up calculations, malformed response/relationship/total rejection, setup and gradebook controls, draft preservation and reports with controlled responses. Separate browser tests exercise real HTTP/SQLite. The final browser run followed the last runtime change, preserving the original validation error as its cause; all checks and refreshed screenshots therefore match the final production build.

## Browser execution

Playwright owns a disposable SQLite database and serves the production frontend through the actual FastAPI backend at loopback port 8035. Pristine seeded screenshots run before creation/edit workflows. Cases cover synthetic setup/enrollment, missing-versus-zero, atomic changed-cell saves and rollback, graded-only pooled totals, matching reports, persistence through reload, failed-save/load recovery and dirty-draft class switching. Successful workflows use real HTTP/database operations; deliberate request aborts exercise errors.

The final eight-test run passed after correcting roster report buttons whose accessible names did not include their visible labels. It compared exact student/assessment report cells with API values, verified Keep editing and Discard and switch, created a separate synthetic class/student/roster and two assessments, and inspected outgoing bulk payloads to prove that only changed cells were submitted. A zero plus 15 points produced 15/40 = 37.50%; clearing the zero produced one graded/one missing cell and 15/30 = 50.00%. Reload preserved saved inputs. Over-maximum scores and maximum reductions below existing grades were rejected; a valid maximum edit then recalculated reports. Failed saves retained drafts, and failed loads recovered through Retry.

Separate actual HTTP bulk tests placed a valid edit before an invalid score and verified the entire gradebook remained unchanged; duplicate pairs were likewise rejected without writes. Each screenshot check first asserted exact seeded classes `c1/c2`, identifiers `s1`–`s5` and the Math gradebook's 102/140 = 72.86%, six graded/three missing cells. Keyboard checks verified the skip link, create-class dialog focus and Escape dismissal. All three captures were visually reviewed; the gradebook intentionally scrolls within its region at narrower widths. Server shutdown left zero owned browser temporary directories.

| Actual capture | Dimensions |
| --- | --- |
| [Mobile](screenshots/assessment-375.png) | 375 × 2421 |
| [Tablet](screenshots/assessment-768.png) | 768 × 1746 |
| [Desktop](screenshots/assessment-1440.png) | 1440 × 1622 |

## Evidence boundaries

Coverage measures executed code, not correctness. Dependency audits concern known advisories at run time. Automated accessibility checks cover configured cases and do not establish complete conformance. There is no public backend or security certification.

| Release evidence | State |
| --- | --- |
| Public repository and ownership | [davidkairu1999/035-student-assessment-portal](https://github.com/davidkairu1999/035-student-assessment-portal), verified public owner and `main` |
| Verified application commit | [`7dd8c4651e6b5dfa759231a1000d82aa26e3d020`](https://github.com/davidkairu1999/035-student-assessment-portal/commit/7dd8c4651e6b5dfa759231a1000d82aa26e3d020); all 56 remote file blobs matched local source/screenshots, with a clean synchronized tree |
| Matching successful CI | [Full-stack verification — run 46960111371](https://github.com/davidkairu1999/035-student-assessment-portal/actions/runs/46960111371) |
| Portfolio/index integration | At this application-release checkpoint: pending; tracked separately in the consolidated batch report |

The matching CI logs confirm 90 pytest tests (4.89 seconds), 44 Vitest tests and eight Playwright tests (11.8 seconds), clean dependency audits, package builds and installed-wheel verification. The 2.24-second backend and 8.0-second browser timings above describe separate local runs. See [release evidence](release.md) for the distinction between the verified application revision and this subsequent documentation checkpoint.

CI used Python 3.12.16; local checks used 3.12.14. The pinned HTTPX TestClient stack emits a Starlette deprecation warning recommending httpx2; tests pass, and migration remains a maintenance limitation rather than a completed change.

Personal review, walkthrough and independent category weighting remain pending.
