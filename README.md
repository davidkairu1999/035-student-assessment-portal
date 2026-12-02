# Meridian — Student Assessment Portal

Project 035 of Project 100, Level 4 — Full-Stack Engineering. A React/TypeScript and FastAPI gradebook for synthetic classes, fictional student identifiers, atomic score entry and reports backed by SQLite.

**Implemented — local verification and source release PASS.** The published application passed 90 backend tests, 44 frontend tests and eight real full-stack browser tests, with matching successful CI. See the [verified release checkpoint](docs/release.md). Personal documentation review, walkthrough and independent practice remain pending; the project is not Completed.

## Install and run

Use Python 3.12 and Node 24.22.3 (`.nvmrc`). Dependencies remain in project-local environments.

```sh
python3.12 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements-dev.txt
backend/.venv/bin/python -m pip install --no-build-isolation -e backend
cd frontend
npm ci
npm run build
cd ..
backend/.venv/bin/python -m assessment --db .data/assessment.sqlite --frontend frontend/dist --port 8035 --seed
```

Open `http://127.0.0.1:8035`. The production frontend and API share that loopback origin. The seed creates two synthetic classes, five fictional identifiers, class rosters, four assessments and synthetic scores once; restarting the same database preserves saved edits. For frontend development, keep the backend running and use `npm run dev` inside `frontend`; Vite listens on loopback port 5035 and proxies `/api`.

## Features and grading semantics

- Create synthetic classes and student identifiers, then enroll students in class rosters.
- Create/edit assessments with a calendar date and maximum whole-number points.
- Enter changed scores in an accessible gradebook and save them atomically.
- Inspect class totals and matching per-student/per-assessment reports.
- Preserve score drafts on failed saves and require an explicit decision before changing classes with unsaved edits.

Scores are whole integers between zero and the assessment maximum; maximum points are 1–1,000. **Blank means missing; zero means graded zero.** Saving a blank sends `null` and removes that score record. Overall percentage is `100 × earned points / possible points` using graded assessments only, rounded to two decimal places with decimal half-up rounding. Class totals pool graded points; they do not average student percentages. When no cells are graded, percentage is null and displayed as ungraded.

Maximum points naturally determine each graded assessment's contribution. Configurable category weights are deliberately unimplemented and reserved for independent practice. The displayed values describe synthetic fixtures and must not be used for educational decisions.

No actual student/school data, i-Ready, student-information-system, school-account or communication-service connection is used. Identifiers must follow `SYN-[A-Z0-9-]{1,24}`. The educational API has no authentication and must remain local; no paid service or public Python deployment is needed.

## Verify

```sh
cd backend
.venv/bin/ruff check --config pyproject.toml . ../scripts
.venv/bin/ruff format --config pyproject.toml --check . ../scripts
.venv/bin/pytest --cov=assessment --cov-branch --cov-report=term-missing --cov-report=json
.venv/bin/python -m pip check
.venv/bin/pip-audit --disable-pip --no-deps -r requirements-dev.txt
.venv/bin/python -m build --no-isolation
cd ..
backend/.venv/bin/python scripts/verify_wheel.py
cd frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
PLAYWRIGHT_BROWSERS_PATH=../.qa/browsers npx playwright install chromium
npm run test:e2e
npm audit
```

Playwright owns an isolated real backend and SQLite database at port 8035; leave that port free. Pristine seed screenshots run before creation/edit workflows. CI installs Chromium's required system dependencies. Installed-wheel verification uses a fresh environment and actual HTTP.

See [architecture](docs/architecture.md), [verification](docs/verification.md), [demonstration](docs/demo.md), [learning guide](docs/learning-guide.md) and [project report](docs/project-report.md). Local generated API references are `/docs` and `/openapi.json`.
