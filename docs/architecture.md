# Architecture

The production React frontend and FastAPI backend share a loopback origin. A typed API client validates unknown response JSON at runtime; Pydantic validates server contracts. An explicit application factory configures an owned, independently versioned SQLite database. There are no runtime dependencies on other Project 100 repositories.

```mermaid
flowchart LR
  UI[Gradebook and synthetic setup forms] --> Client[Typed client and runtime validation]
  Client --> API[FastAPI and Pydantic]
  API --> Service[Atomic score edits and shared grading calculations]
  Service --> DB[SQLite classes, rosters, assessments and scores]
```

## Relationships and transactions

The backend separates models, schema/connection ownership, domain operations, HTTP routes and the loopback CLI. Relational records represent classes, fictional students, class memberships, assessments and scores. Metadata records ownership and one-time seed state.

Composite relationships bind a score to both an assessment in the selected class and a student on that class roster. Unique student/assessment pairs prevent duplicate score records; idempotent enrollment cannot duplicate membership. Constraints/triggers complement bounded request validation, including maximum-point limits. Updating an assessment cannot lower its maximum below an existing score.

A bulk request contains 1–500 distinct student/assessment pairs. Validation and all upserts/removals occur inside one explicit write transaction; any invalid membership, assessment or score rolls back every change. Setting points to null removes a score, while zero persists a graded record. Parameterized SQL and reliable connection closure protect database operations. Read transactions provide consistent report snapshots.

Startup checks database ownership/version/schema and rejects unsafe symlink/hardlink/sidecar paths or foreign files before write-capable access. These safeguards assume a local single-operator environment, not a hostile filesystem owner.

## Denominators and rounding

Assessment maxima are whole integers from 1 to 1,000; scores are whole integers from zero through that assessment's maximum. A missing score is the absence of a stored grade, represented by JSON null and an empty input. A stored zero is graded and includes its assessment maximum in the denominator.

Per-student totals sum earned points and maximum points only for that student's graded assessments. Per-assessment totals sum graded students' scores and include that assessment maximum once per graded student. Class totals pool all graded cells. Percentage is `100 × earned / possible`, rounded to two decimal places with decimal `ROUND_HALF_UP`; no graded cells produce null. Missing counts are reported separately, rather than assigning an invented zero.

For example, seeded SYN-002 has zero out of 20, a missing 40-point assessment and eight out of ten: `8 / 30 = 26.67%`. The missing 40-point assessment contributes neither earned nor possible points. The seeded class pools `102 / 140 = 72.86%`; averaging individual percentages would produce a different, unsupported result.

Gradebook, student reports, assessment reports and class summaries derive from shared grading rules. Roster order is identifier then ID, and assessment order is calendar date then ID. Maximum-point contributions are distinct from configurable assessment-category weights, which remain unimplemented.

## HTTP contract

| Method and route | Purpose |
| --- | --- |
| `GET /api/health` | Application/schema health |
| `GET /api/classes` / `POST /api/classes` | List/create synthetic classes |
| `GET /api/students` / `POST /api/students` | List/create fictional identifiers |
| `GET /api/classes/{class}/students` / `POST` | Read roster / idempotent enrollment |
| `GET /api/classes/{class}/assessments` / `POST` | List/create assessments |
| `PUT /api/classes/{class}/assessments/{assessment}` | Edit assessment without invalidating existing scores |
| `PUT /api/classes/{class}/assessments/{assessment}/scores/{student}` | Save or remove a single score |
| `PUT /api/classes/{class}/scores` | Atomically save changed score pairs |
| `GET /api/classes/{class}/gradebook` | Roster, assessment cells and shared totals |
| `GET /api/classes/{class}/students/{student}/report` | Per-student graded/missing report |
| `GET /api/classes/{class}/assessments/{assessment}/report` | Per-assessment graded/missing report |

Generated `/openapi.json` is the precise contract; `/docs` renders a local reference without external scripts. Mutations require an exact allowed Origin and `X-Requested-With: Project100`, with JSON bodies. Host checks reject rebinding destinations; unrestricted CORS is not enabled.

## Frontend and limitations

Grade cells have explicit student/assessment labels, and reports use semantic tables. Only changed cells enter a bulk submission. Drafts survive validation/network errors. Switching class while dirty requires choosing to keep editing or discard and switch; structural controls are disabled until score drafts are resolved. Runtime validators reject malformed quantities and inconsistent response totals.

This is a small local educational application using synthetic identifiers and fixtures. There is no authentication, public backend, real educational decision support or connection to school systems. Same-cell concurrent edits use last-writer-wins semantics; bulk atomicity is not optimistic conflict detection. No configurable category weights or individualized educational claims are included. Automated checks do not establish personal mastery, security certification or complete accessibility conformance.
