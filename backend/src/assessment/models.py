"""Synthetic roster and whole-point assessment request/response contracts."""

import re
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Identifier = Annotated[str, Field(strict=True, min_length=1, max_length=64)]
Points = Annotated[int, Field(strict=True, ge=0, le=1000)]


def valid_date(value: str) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        raise ValueError("Use a calendar date in YYYY-MM-DD format")
    date.fromisoformat(value)
    return value


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClassInput(Contract):
    name: Annotated[str, Field(strict=True, min_length=1, max_length=120)]
    description: Annotated[str, Field(strict=True, max_length=500)] = ""

    @field_validator("name")
    @classmethod
    def trim_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Class name cannot be blank")
        return value


class ClassRecord(ClassInput):
    id: str
    created_at: str


class StudentInput(Contract):
    identifier: Annotated[
        str, Field(strict=True, max_length=28, pattern=r"^SYN-[A-Z0-9-]{1,24}$")
    ]


class Student(StudentInput):
    id: str
    created_at: str


class EnrollmentInput(Contract):
    student_id: Identifier


class AssessmentInput(Contract):
    title: Annotated[str, Field(strict=True, min_length=1, max_length=120)]
    max_points: Annotated[int, Field(strict=True, ge=1, le=1000)]
    assessed_on: str

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Assessment title cannot be blank")
        return value

    @field_validator("assessed_on")
    @classmethod
    def calendar_date(cls, value: str) -> str:
        return valid_date(value)


class Assessment(AssessmentInput):
    id: str
    class_id: str
    created_at: str


class ScoreValue(Contract):
    points: Points | None


class ScoreInput(ScoreValue):
    student_id: Identifier
    assessment_id: Identifier


class BulkScores(Contract):
    scores: Annotated[list[ScoreInput], Field(min_length=1, max_length=500)]

    @model_validator(mode="after")
    def unique_pairs(self):
        pairs = {(score.student_id, score.assessment_id) for score in self.scores}
        if len(pairs) != len(self.scores):
            raise ValueError("Bulk input contains a duplicate student-assessment pair")
        return self


class ScoreCell(ScoreValue):
    assessment_id: str
    max_points: int


class PointTotals(Contract):
    earned_points: int
    possible_points: int
    graded_count: int
    missing_count: int
    percentage: float | None


class GradebookRow(PointTotals):
    student_id: str
    identifier: str
    scores: list[ScoreCell]


class ClassSummary(PointTotals):
    student_count: int
    assessment_count: int


class Gradebook(Contract):
    class_info: ClassRecord = Field(alias="class")
    students: list[Student]
    assessments: list[Assessment]
    rows: list[GradebookRow]
    summary: ClassSummary


class BulkResult(Contract):
    updated_count: int
    gradebook: Gradebook


class StudentAssessmentResult(Contract):
    assessment_id: str
    title: str
    max_points: int
    points: Points | None
    percentage: float | None


class StudentReport(PointTotals):
    class_info: ClassRecord = Field(alias="class")
    student: Student
    assessments: list[StudentAssessmentResult]


class AssessmentStudentResult(Contract):
    student_id: str
    identifier: str
    points: Points | None
    percentage: float | None


class AssessmentReport(PointTotals):
    class_info: ClassRecord = Field(alias="class")
    assessment: Assessment
    students: list[AssessmentStudentResult]


class Health(Contract):
    status: Literal["ok"]
    application: Literal["project100-assessment"]
    schema_version: Literal[1]
