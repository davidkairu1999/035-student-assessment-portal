# Learning guide

Personal documentation review, walkthrough and independent practice remain pending. Passing implementation checks do not establish learner mastery or a Completed milestone.

## Read in order

1. `backend/src/assessment/models.py`: synthetic identifiers, bounded scores, dates and bulk pairs.
2. `backend/src/assessment/db.py`: class/roster relationships, score uniqueness and transaction lifecycle.
3. `backend/src/assessment/service.py`: atomic score writes, missing semantics, shared denominators and decimal rounding.
4. `backend/src/assessment/app.py`: routes, request-origin boundaries and generated contracts.
5. `frontend/src/api.ts` and gradebook/forms: runtime validation, changed-cell payloads and dirty-draft handling.
6. Backend tests and `frontend/e2e/assessment.spec.ts`: distinguish arithmetic/rollback checks from real browser/API/database evidence.

## Predict and debug

- Compare a blank score with a stored zero. Predict the graded count, missing count and denominator before saving either.
- Recalculate seeded SYN-002: zero out of 20, missing out of 40 and eight out of ten. Explain the 30-point denominator.
- Derive the seeded class's 102/140 percentage and explain why averaging student percentages is different.
- Clear a previously graded score. Trace `null` from the input through removal and all reports.
- Submit a valid score followed by an over-maximum score in one bulk request. Explain why neither change may persist.
- Attempt to score a student outside the selected roster or use an assessment from another class. Trace the relational boundary.
- Try reducing an assessment maximum below an existing score. Explain why this is rejected rather than silently clamping scores.
- Edit a cell, change class, then choose Keep editing. Verify the draft and class remain intact.

## Interview prompts

- Why is absence different from zero in both storage and report semantics?
- How can changing denominators alter an aggregate even if earned points stay fixed?
- Why use decimal half-up rounding at presentation boundaries?
- How do composite foreign keys complement application membership checks?
- What does a transaction guarantee that a sequence of independent upserts does not?
- What does a real browser persistence test prove that mocked component tests cannot?

## Reserved independent challenge — unimplemented

Implement **configurable assessment-category weights with an explicit missing-score policy and focused tests**. Define category membership, allowed weights, normalization and what happens when a category has no graded scores. Extend API/frontend controls and reports; verify zero/missing distinctions, category/class boundary validation, exact calculation and transaction rollback. Use synthetic data only.

Category weights are deliberately absent from the delivered implementation. Do not mark this exercise or the personal learning flags complete until the learner independently implements and explains it.
