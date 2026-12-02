"""Connection ownership, schema validation, and transactional SQLite access."""

import os
import sqlite3
import stat
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path

APPLICATION_ID = 0x50313035
SCHEMA_VERSION = 1
OWNER = "project100-assessment"
SCHEMA = [
    "CREATE TABLE metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL)",
    """CREATE TABLE classes (id TEXT PRIMARY KEY,
        name TEXT NOT NULL CHECK(length(trim(name)) BETWEEN 1 AND 120),
        description TEXT NOT NULL CHECK(length(description)<=500),
        created_at TEXT NOT NULL)""",
    """CREATE TABLE students (id TEXT PRIMARY KEY,identifier TEXT NOT NULL UNIQUE
        CHECK(length(identifier) BETWEEN 5 AND 28),created_at TEXT NOT NULL)""",
    """CREATE TABLE memberships (class_id TEXT NOT NULL REFERENCES classes(id),
        student_id TEXT NOT NULL REFERENCES students(id),enrolled_at TEXT NOT NULL,
        PRIMARY KEY(class_id,student_id))""",
    """CREATE TABLE assessments (id TEXT PRIMARY KEY,
        class_id TEXT NOT NULL REFERENCES classes(id),
        title TEXT NOT NULL CHECK(length(trim(title)) BETWEEN 1 AND 120),
        max_points INTEGER NOT NULL CHECK(typeof(max_points)='integer'
            AND max_points BETWEEN 1 AND 1000),
        assessed_on TEXT NOT NULL CHECK(length(assessed_on)=10),
        created_at TEXT NOT NULL,
        UNIQUE(class_id,id))""",
    """CREATE TABLE scores (class_id TEXT NOT NULL,assessment_id TEXT NOT NULL,
        student_id TEXT NOT NULL,points INTEGER NOT NULL CHECK(typeof(points)='integer'
            AND points BETWEEN 0 AND 1000),updated_at TEXT NOT NULL,
        PRIMARY KEY(assessment_id,student_id),
        FOREIGN KEY(class_id,assessment_id) REFERENCES assessments(class_id,id),
        FOREIGN KEY(class_id,student_id)
            REFERENCES memberships(class_id,student_id))""",
    "CREATE INDEX scores_class ON scores(class_id,student_id,assessment_id)",
    """CREATE TRIGGER score_max_insert BEFORE INSERT ON scores
        WHEN NEW.points>(SELECT max_points FROM assessments
        WHERE class_id=NEW.class_id AND id=NEW.assessment_id)
        BEGIN SELECT RAISE(ABORT,'Score exceeds assessment maximum'); END""",
    """CREATE TRIGGER score_max_update BEFORE UPDATE ON scores
        WHEN NEW.points>(SELECT max_points FROM assessments
        WHERE class_id=NEW.class_id AND id=NEW.assessment_id)
        BEGIN SELECT RAISE(ABORT,'Score exceeds assessment maximum'); END""",
    """CREATE TRIGGER assessment_max_update BEFORE UPDATE OF max_points ON assessments
        WHEN EXISTS(SELECT 1 FROM scores WHERE assessment_id=OLD.id
        AND class_id=OLD.class_id AND points>NEW.max_points)
        BEGIN SELECT RAISE(ABORT,'Existing score exceeds proposed maximum'); END""",
]


class DatabaseError(ValueError):
    """An unsafe path, foreign database, or unsupported schema was rejected."""


def safe_path(path: Path) -> Path:
    path = path.absolute()
    if path.suffix not in {".db", ".sqlite", ".sqlite3"}:
        raise DatabaseError("Database path must end in .db, .sqlite, or .sqlite3")
    for part in [path, *path.parents]:
        if part.is_symlink():
            raise DatabaseError("Database path cannot contain symbolic links")
    if path.exists():
        info = path.stat()
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise DatabaseError("Database must be a regular file with one link")
    for ending in ["-wal", "-shm", "-journal"]:
        sidecar = path.with_name(path.name + ending)
        if sidecar.is_symlink() or (
            sidecar.exists() and (not sidecar.is_file() or sidecar.stat().st_nlink != 1)
        ):
            raise DatabaseError("Unsafe database sidecar rejected")
    return path


class Database:
    def __init__(self, path: Path):
        self.path = safe_path(path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if self.path.exists():
            self._validate_existing()
        else:
            for ending in ["-wal", "-shm", "-journal"]:
                if self.path.with_name(self.path.name + ending).exists():
                    raise DatabaseError("Orphaned database sidecar rejected")
            fd = os.open(self.path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.close(fd)
            with self._connection() as conn:
                conn.execute("BEGIN IMMEDIATE")
                for statement in SCHEMA:
                    conn.execute(statement)
                conn.execute(f"PRAGMA application_id={APPLICATION_ID}")
                conn.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
                conn.execute("INSERT INTO metadata VALUES (?, ?)", ("owner", OWNER))
                conn.commit()
        info = self.path.stat()
        self.identity = (info.st_dev, info.st_ino)

    def _validate_existing(self) -> None:
        try:
            with closing(
                sqlite3.connect(self.path.as_uri() + "?mode=ro&immutable=1", uri=True)
            ) as conn:
                app_id = conn.execute("PRAGMA application_id").fetchone()[0]
                version = conn.execute("PRAGMA user_version").fetchone()[0]
                if app_id != APPLICATION_ID or version != SCHEMA_VERSION:
                    raise DatabaseError("Existing database is unrelated or unsupported")
                owner = conn.execute(
                    "SELECT value FROM metadata WHERE key=?", ("owner",)
                ).fetchone()
                if owner != (OWNER,):
                    raise DatabaseError("Database ownership marker does not match")
                expected = {
                    "metadata",
                    "classes",
                    "students",
                    "memberships",
                    "assessments",
                    "scores",
                }
                actual = {
                    row[0]
                    for row in conn.execute(
                        "SELECT name FROM sqlite_master WHERE type='table'"
                    )
                }
                if actual != expected:
                    raise DatabaseError(
                        "Database schema does not match the application"
                    )
                required = {
                    "classes": "id,name,description,created_at",
                    "students": "id,identifier,created_at",
                    "memberships": "class_id,student_id,enrolled_at",
                    "assessments": (
                        "id,class_id,title,max_points,assessed_on,created_at"
                    ),
                    "scores": "class_id,assessment_id,student_id,points,updated_at",
                }
                for table, columns in required.items():
                    conn.execute(f"SELECT {columns} FROM {table} LIMIT 0")
        except sqlite3.DatabaseError as exc:
            raise DatabaseError("Existing file is not a valid owned database") from exc

    @contextmanager
    def _connection(self) -> Iterator[sqlite3.Connection]:
        conn = sqlite3.connect(
            self.path.as_uri() + "?mode=rw", uri=True, timeout=10, isolation_level=None
        )
        try:
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys=ON")
            yield conn
        finally:
            conn.close()

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        safe_path(self.path)
        info = self.path.stat()
        if (info.st_dev, info.st_ino) != self.identity:
            raise DatabaseError("Database file was replaced; restart after inspection")
        with self._connection() as conn:
            conn.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            try:
                yield conn
                conn.commit()
            except BaseException:
                conn.rollback()
                raise
