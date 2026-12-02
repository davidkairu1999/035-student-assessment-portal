"""Atomic score entry and one shared, graded-only reporting calculation."""

import sqlite3
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from uuid import uuid4

from .db import Database
from .models import AssessmentInput, BulkScores, ClassInput, ScoreInput, StudentInput


class MissingResource(ValueError):
    pass


class Conflict(ValueError):
    pass


def now() -> str:
    return datetime.now(UTC).isoformat()


def percentage(earned: int, possible: int) -> float | None:
    if not possible:
        return None
    return float(
        (Decimal(earned) * 100 / Decimal(possible)).quantize(
            Decimal("0.01"), rounding=ROUND_HALF_UP
        )
    )


def point_totals(cells: list[dict]) -> dict:
    graded = [cell for cell in cells if cell["points"] is not None]
    earned = sum(cell["points"] for cell in graded)
    possible = sum(cell["max_points"] for cell in graded)
    return {
        "earned_points": earned,
        "possible_points": possible,
        "graded_count": len(graded),
        "missing_count": len(cells) - len(graded),
        "percentage": percentage(earned, possible),
    }


class AssessmentService:
    def __init__(self, database: Database):
        self.database = database

    @staticmethod
    def _class(conn: sqlite3.Connection, identifier: str) -> dict:
        row = conn.execute("SELECT * FROM classes WHERE id=?", (identifier,)).fetchone()
        if row is None:
            raise MissingResource("Class does not exist")
        return dict(row)

    @staticmethod
    def _student(conn: sqlite3.Connection, identifier: str) -> dict:
        row = conn.execute(
            "SELECT * FROM students WHERE id=?", (identifier,)
        ).fetchone()
        if row is None:
            raise MissingResource("Synthetic student does not exist")
        return dict(row)

    @staticmethod
    def _membership(conn: sqlite3.Connection, class_id: str, student_id: str) -> None:
        if (
            conn.execute(
                "SELECT 1 FROM memberships WHERE class_id=? AND student_id=?",
                (class_id, student_id),
            ).fetchone()
            is None
        ):
            raise MissingResource("Synthetic student is not enrolled in this class")

    @staticmethod
    def _assessment(conn: sqlite3.Connection, class_id: str, identifier: str) -> dict:
        row = conn.execute(
            "SELECT * FROM assessments WHERE class_id=? AND id=?",
            (class_id, identifier),
        ).fetchone()
        if row is None:
            raise MissingResource("Assessment does not exist in this class")
        return dict(row)

    def classes(self) -> list[dict]:
        with self.database.connect() as conn:
            return [
                dict(row)
                for row in conn.execute("SELECT * FROM classes ORDER BY name,id")
            ]

    def create_class(self, data: ClassInput) -> dict:
        with self.database.connect(write=True) as conn:
            identifier = str(uuid4())
            conn.execute(
                "INSERT INTO classes VALUES (?,?,?,?)",
                (identifier, data.name, data.description, now()),
            )
            return self._class(conn, identifier)

    def students(self) -> list[dict]:
        with self.database.connect() as conn:
            return [
                dict(row)
                for row in conn.execute("SELECT * FROM students ORDER BY identifier,id")
            ]

    def create_student(self, data: StudentInput) -> dict:
        with self.database.connect(write=True) as conn:
            if conn.execute(
                "SELECT 1 FROM students WHERE identifier=?", (data.identifier,)
            ).fetchone():
                raise Conflict("Synthetic identifier already exists")
            identifier = str(uuid4())
            conn.execute(
                "INSERT INTO students VALUES (?,?,?)",
                (identifier, data.identifier, now()),
            )
            return self._student(conn, identifier)

    @staticmethod
    def _roster(conn: sqlite3.Connection, class_id: str) -> list[dict]:
        return [
            dict(row)
            for row in conn.execute(
                """SELECT s.* FROM students s
            JOIN memberships m ON m.student_id=s.id
            WHERE m.class_id=? ORDER BY s.identifier,s.id""",
                (class_id,),
            )
        ]

    def roster(self, class_id: str) -> list[dict]:
        with self.database.connect() as conn:
            self._class(conn, class_id)
            return self._roster(conn, class_id)

    def enroll(self, class_id: str, student_id: str) -> dict:
        with self.database.connect(write=True) as conn:
            self._class(conn, class_id)
            student = self._student(conn, student_id)
            conn.execute(
                "INSERT INTO memberships VALUES (?,?,?) "
                "ON CONFLICT(class_id,student_id) DO NOTHING",
                (class_id, student_id, now()),
            )
            return student

    @staticmethod
    def _assessments(conn: sqlite3.Connection, class_id: str) -> list[dict]:
        return [
            dict(row)
            for row in conn.execute(
                "SELECT * FROM assessments WHERE class_id=? ORDER BY assessed_on,id",
                (class_id,),
            )
        ]

    def assessments(self, class_id: str) -> list[dict]:
        with self.database.connect() as conn:
            self._class(conn, class_id)
            return self._assessments(conn, class_id)

    def save_assessment(
        self, class_id: str, data: AssessmentInput, identifier: str | None = None
    ) -> dict:
        with self.database.connect(write=True) as conn:
            self._class(conn, class_id)
            if identifier is None:
                identifier = str(uuid4())
                conn.execute(
                    "INSERT INTO assessments VALUES (?,?,?,?,?,?)",
                    (
                        identifier,
                        class_id,
                        data.title,
                        data.max_points,
                        data.assessed_on,
                        now(),
                    ),
                )
            else:
                self._assessment(conn, class_id, identifier)
                if conn.execute(
                    "SELECT 1 FROM scores WHERE class_id=? AND assessment_id=? "
                    "AND points>? LIMIT 1",
                    (class_id, identifier, data.max_points),
                ).fetchone():
                    raise Conflict(
                        "Existing score exceeds the proposed assessment maximum"
                    )
                conn.execute(
                    "UPDATE assessments SET title=?,max_points=?,assessed_on=? "
                    "WHERE class_id=? AND id=?",
                    (
                        data.title,
                        data.max_points,
                        data.assessed_on,
                        class_id,
                        identifier,
                    ),
                )
            return self._assessment(conn, class_id, identifier)

    def _gradebook(self, conn: sqlite3.Connection, class_id: str) -> dict:
        class_info = self._class(conn, class_id)
        students = self._roster(conn, class_id)
        assessments = self._assessments(conn, class_id)
        values = {
            (row["student_id"], row["assessment_id"]): row["points"]
            for row in conn.execute(
                "SELECT student_id,assessment_id,points FROM scores WHERE class_id=?",
                (class_id,),
            )
        }
        rows = []
        all_cells = []
        for student in students:
            cells = [
                {
                    "assessment_id": assessment["id"],
                    "max_points": assessment["max_points"],
                    "points": values.get((student["id"], assessment["id"])),
                }
                for assessment in assessments
            ]
            rows.append(
                {
                    "student_id": student["id"],
                    "identifier": student["identifier"],
                    "scores": cells,
                    **point_totals(cells),
                }
            )
            all_cells.extend(cells)
        return {
            "class": class_info,
            "students": students,
            "assessments": assessments,
            "rows": rows,
            "summary": {
                "student_count": len(students),
                "assessment_count": len(assessments),
                **point_totals(all_cells),
            },
        }

    def gradebook(self, class_id: str) -> dict:
        with self.database.connect() as conn:
            return self._gradebook(conn, class_id)

    def write_scores(self, class_id: str, data: BulkScores) -> dict:
        with self.database.connect(write=True) as conn:
            self._class(conn, class_id)
            timestamp = now()
            for cell in data.scores:
                self._membership(conn, class_id, cell.student_id)
                assessment = self._assessment(conn, class_id, cell.assessment_id)
                if cell.points is None:
                    conn.execute(
                        "DELETE FROM scores WHERE class_id=? AND assessment_id=? "
                        "AND student_id=?",
                        (class_id, cell.assessment_id, cell.student_id),
                    )
                else:
                    if cell.points > assessment["max_points"]:
                        raise ValueError("Score exceeds the assessment maximum")
                    conn.execute(
                        """INSERT INTO scores VALUES (?,?,?,?,?)
                        ON CONFLICT(assessment_id,student_id) DO UPDATE SET
                        points=excluded.points,updated_at=excluded.updated_at""",
                        (
                            class_id,
                            cell.assessment_id,
                            cell.student_id,
                            cell.points,
                            timestamp,
                        ),
                    )
            return {
                "updated_count": len(data.scores),
                "gradebook": self._gradebook(conn, class_id),
            }

    def write_score(self, class_id: str, cell: ScoreInput) -> dict:
        self.write_scores(class_id, BulkScores(scores=[cell]))
        return cell.model_dump()

    def student_report(self, class_id: str, student_id: str) -> dict:
        with self.database.connect() as conn:
            self._class(conn, class_id)
            self._membership(conn, class_id, student_id)
            book = self._gradebook(conn, class_id)
        row = next(row for row in book["rows"] if row["student_id"] == student_id)
        student = next(
            student for student in book["students"] if student["id"] == student_id
        )
        assessments = [
            {
                "assessment_id": assessment["id"],
                "title": assessment["title"],
                "max_points": assessment["max_points"],
                "points": cell["points"],
                "percentage": percentage(cell["points"], assessment["max_points"])
                if cell["points"] is not None
                else None,
            }
            for assessment, cell in zip(book["assessments"], row["scores"], strict=True)
        ]
        return {
            "class": book["class"],
            "student": student,
            "assessments": assessments,
            **point_totals(row["scores"]),
        }

    def assessment_report(self, class_id: str, assessment_id: str) -> dict:
        with self.database.connect() as conn:
            self._class(conn, class_id)
            assessment = self._assessment(conn, class_id, assessment_id)
            book = self._gradebook(conn, class_id)
        index = next(
            i
            for i, item in enumerate(book["assessments"])
            if item["id"] == assessment_id
        )
        cells = [row["scores"][index] for row in book["rows"]]
        students = [
            {
                "student_id": row["student_id"],
                "identifier": row["identifier"],
                "points": cell["points"],
                "percentage": percentage(cell["points"], assessment["max_points"])
                if cell["points"] is not None
                else None,
            }
            for row, cell in zip(book["rows"], cells, strict=True)
        ]
        return {
            "class": book["class"],
            "assessment": assessment,
            "students": students,
            **point_totals(cells),
        }

    def seed(self) -> None:
        with self.database.connect(write=True) as conn:
            if conn.execute("SELECT 1 FROM metadata WHERE key='seeded'").fetchone():
                return
            if (
                conn.execute("SELECT 1 FROM classes LIMIT 1").fetchone()
                or conn.execute("SELECT 1 FROM students LIMIT 1").fetchone()
            ):
                raise ValueError("Seed requires an empty assessment database")
            timestamp = "2026-12-01T12:00:00+00:00"
            conn.executemany(
                "INSERT INTO classes VALUES (?,?,?,?)",
                [
                    (
                        "c1",
                        "Synthetic Math Lab",
                        "Fictional gradebook demonstration only.",
                        timestamp,
                    ),
                    (
                        "c2",
                        "Synthetic Science Lab",
                        "Fictional gradebook demonstration only.",
                        timestamp,
                    ),
                ],
            )
            conn.executemany(
                "INSERT INTO students VALUES (?,?,?)",
                [(f"s{i}", f"SYN-{i:03}", timestamp) for i in range(1, 6)],
            )
            conn.executemany(
                "INSERT INTO memberships VALUES (?,?,?)",
                [
                    (class_id, student_id, timestamp)
                    for class_id, student_id in [
                        ("c1", "s1"),
                        ("c1", "s2"),
                        ("c1", "s3"),
                        ("c2", "s3"),
                        ("c2", "s4"),
                    ]
                ],
            )
            conn.executemany(
                "INSERT INTO assessments VALUES (?,?,?,?,?,?)",
                [
                    ("a1", "c1", "Fraction Check", 20, "2026-11-10", timestamp),
                    ("a2", "c1", "Ratio Project", 40, "2026-11-17", timestamp),
                    ("a3", "c1", "Algebra Exit", 10, "2026-11-24", timestamp),
                    ("a4", "c2", "Model Investigation", 30, "2026-11-12", timestamp),
                ],
            )
            conn.executemany(
                "INSERT INTO scores VALUES (?,?,?,?,?)",
                [
                    (class_id, assessment_id, student_id, points, timestamp)
                    for class_id, assessment_id, student_id, points in [
                        ("c1", "a1", "s1", 18),
                        ("c1", "a2", "s1", 30),
                        ("c1", "a1", "s2", 0),
                        ("c1", "a3", "s2", 8),
                        ("c1", "a2", "s3", 36),
                        ("c1", "a3", "s3", 10),
                        ("c2", "a4", "s3", 24),
                    ]
                ],
            )
            conn.execute("INSERT INTO metadata VALUES ('seeded','1')")
