# Project 035 report — Student Assessment Portal

Date: **2026-12-02**. Level 4 — Full-Stack Engineering. Product label: **Meridian**.

## Delivery status

**Implemented — PASS for implementation, local verification and source publication with matching CI.** Personal learning remains pending. The project is not Completed.

| Release evidence | State |
| --- | --- |
| Public repository | [davidkairu1999/035-student-assessment-portal](https://github.com/davidkairu1999/035-student-assessment-portal) |
| Verified application commit | [`7dd8c4651e6b5dfa759231a1000d82aa26e3d020`](https://github.com/davidkairu1999/035-student-assessment-portal/commit/7dd8c4651e6b5dfa759231a1000d82aa26e3d020) |
| Matching successful workflow | [Full-stack verification — run 46960111371](https://github.com/davidkairu1999/035-student-assessment-portal/actions/runs/46960111371) |
| Portfolio/index integration | At this application-release checkpoint: pending; tracked separately in the consolidated batch report |
| Documentation review / walkthrough / independent change | Pending |

## Implementation and architecture

React/strict TypeScript provides synthetic setup, class rosters, assessment forms, an accessible editable gradebook and per-student/per-assessment reports. A typed client validates response payloads at runtime. FastAPI/Pydantic and SQLite enforce bounded points, roster membership and unique score relationships.

Only changed cells are bulk-saved in one transaction. Missing values are separate from genuine zero, and all reports share graded-only earned/possible denominators with decimal half-up rounding. Class totals pool graded points. Draft recovery and explicit discard-before-class-switch protect unsaved input.

## Verification evidence

| Area | Actual result |
| --- | --- |
| Backend tests and coverage | 90 passed; 471/490 statements (96.12%), 88/94 branches (93.62%), combined 95.72% |
| Backend quality/audit/packaging | Ruff lint/format and `pip check` passed; all 52 pins audited with zero known vulnerabilities; no-isolation source/wheel builds passed |
| Clean installed-wheel verification | Passed from isolated site-packages: real HTTP setup/enrollment/scoring, missing-versus-zero, atomic rollback, report agreement, editing and process-restart persistence |
| Frontend tests and coverage | 44 passed in four files; 302/320 statements (94.37%), 273/300 branches (91.00%), 110/119 functions (92.43%), 167/169 lines (98.81%) |
| Frontend quality/build/audit | `npm ci`, ESLint, strict TypeScript and production build passed; zero known npm vulnerabilities |
| Actual browser workflows | Eight passed in 8.0 seconds on the final production build against actual HTTP/SQLite: synthetic setup/enrollment, score persistence, zero/missing denominators, exact report tables, changed-only bulk writes, rollback, dirty switches and recovery |
| Responsive/accessibility/screenshots | 375/768/1440px passed keyboard, zero axe violations, no document overflow or page errors; all three actual screenshots visually reviewed |
| Published source and matching CI | Passed at the verified application commit; all 56 remote file blobs matched, clean synchronized tree, successful CI logs confirm 90 backend / 44 frontend / eight browser tests and audits/package checks |

No unexecuted check is claimed as passing. See [verification](verification.md) for evidence and [demonstration](demo.md) for reproducible workflows and actual screenshots. Captures show pristine seeded records before browser mutations. Independent implementation review covered explicit null semantics, shared pooled denominators, Decimal/BigInt rounding, class/roster relationships, bulk transactions and dirty/stale UI state; it is not a security certification.

## Decisions and limitations

[README](../README.md) covers setup; [architecture](architecture.md) records relationships, transactions, denominator and rounding decisions; [learning guide](learning-guide.md) provides source-reading order, debugging exercises and interview prompts.

- Score records distinguish zero from absent/missing; each graded cell contributes its assessment maximum.
- Shared calculations keep gradebook, student reports, assessment reports and class totals consistent.
- Bulk changes are atomic, with strict roster/class boundaries and unique score pairs.
- Local synthetic data only, with no authentication, public backend, real educational decisions or school/communication connections.
- Same-cell concurrent edits use last-writer-wins; configurable category weights remain outside the delivered scope.
- Automated checks do not establish personal mastery, security certification or full accessibility conformance.

## Pending learning and résumé evidence

The reserved challenge is **configurable assessment-category weights with an explicit missing-score policy and focused tests**. It remains unimplemented. Personal documentation review, walkthrough and independent change remain pending.

Résumé evidence, supported by verified implementation and publication: **Built and published a React/TypeScript and FastAPI synthetic assessment portal with SQLite roster boundaries, atomic bulk score entry, explicit missing-versus-zero semantics and consistent graded-point reports; verified it with 90 backend, 44 frontend and eight full-stack browser tests across three responsive widths and successful CI.** Do not infer independently completed learning from the delivered implementation.

The [release checkpoint](release.md) records the immutable application revision. The final documentation-checkpoint SHA and subsequent shared integration evidence belong in the consolidated batch report after their own verification.
