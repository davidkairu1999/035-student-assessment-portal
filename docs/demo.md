# Local demonstration

Meridian uses a real local FastAPI API and SQLite database. Every class, identifier and score is synthetic. No actual student or school information is accessed, and the application must not support real educational decisions.

## Start and inspect

Follow the [README installation](../README.md#install-and-run), then run:

```sh
backend/.venv/bin/python -m assessment --db .data/assessment.sqlite --frontend frontend/dist --port 8035 --seed
```

Open `http://127.0.0.1:8035`. Synthetic Math Lab has three roster members and three assessments: Fraction Check (20 points), Ratio Project (40) and Algebra Exit (10). Its six graded and three missing cells pool **102 earned / 140 possible = 72.86%**. Student percentages are SYN-001 80%, SYN-002 26.67% and SYN-003 92%. Synthetic Science Lab has two roster members and one assessment; one graded score yields 80%. Five fictional identifiers exist overall, including one not yet enrolled.

## Reproducible walkthrough

1. Inspect the Math gradebook. SYN-002's zero in Fraction Check is graded; the blank Ratio Project score is missing.
2. Open SYN-001's report to verify 48/60 = 80%, then Fraction Check's report to verify 18/40 = 45% with one missing student.
3. Change a score without saving and switch classes. Choose Keep editing to retain it, or Discard and switch to abandon only that draft.
4. Create a separate synthetic practice class, create a `SYN-...` identifier, enroll it and add assessments with different maximum points.
5. Save a zero alongside a nonzero score, reload, and compare the graded-only denominator. Clear one score and verify that it becomes missing throughout reports.
6. Try a score above its assessment maximum or lower a maximum below an existing score. Inspect the validation error and unchanged persisted record.
7. Use synthetic data only. Configurable category weighting remains the independent unimplemented challenge.

The eight-test browser suite passed these workflows against the production frontend and actual API/database, including exact report-cell agreement, changed-cell bulk payloads, atomic rollback, dirty class switching, missing/zero semantics and recovery. The separate installed-wheel check verified persistence after a process restart. See [verification](verification.md) for measured scope. The application is **Implemented**, with source publication and matching CI verified in the [release checkpoint](release.md). At that application-release checkpoint, portfolio/index integration was pending and tracked separately in the consolidated batch report; personal learning remains pending.

## Screenshots

All three actual captures were visually reviewed and passed. They were captured before creation/edit workflows, after asserting the exact two seeded classes, five synthetic identifiers and untouched Math gradebook. The displayed Math roster has three students, three assessments, six graded/three missing cells and pooled 102/140 = 72.86%. The gradebook deliberately scrolls inside its region on narrower screens without document overflow.

- [Mobile, 375px](screenshots/assessment-375.png)
- [Tablet, 768px](screenshots/assessment-768.png)
- [Desktop, 1440px](screenshots/assessment-1440.png)

![Meridian desktop with synthetic Math gradebook, explicit zero and missing cells, pooled totals, roster and assessment library](screenshots/assessment-1440.png)

## Limits

Percentages use pooled graded points, not category weights or average student percentages. Missing scores do not invent zeros. There is no authentication, public deployment, school-system integration or communication service.
