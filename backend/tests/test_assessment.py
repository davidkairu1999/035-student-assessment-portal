import sqlite3
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from fastapi.testclient import TestClient

from assessment import create_app
from assessment.models import BulkScores

from .conftest import HEADERS, ORIGIN


def setup_class(client, max_points=20):
    class_info = client.post(
        "/api/classes", json={"name": "Synthetic Lab", "description": "Fixture"}
    ).json()
    student = client.post("/api/students", json={"identifier": "SYN-TEST"}).json()
    assert (
        client.post(
            f"/api/classes/{class_info['id']}/students",
            json={"student_id": student["id"]},
        ).status_code
        == 200
    )
    assessment = client.post(
        f"/api/classes/{class_info['id']}/assessments",
        json={
            "title": "Synthetic Assessment",
            "max_points": max_points,
            "assessed_on": "2026-11-20",
        },
    ).json()
    return class_info, student, assessment


def test_empty_class_roster_and_missing_zero_distinction(client):
    assert client.get("/api/health").json() == {
        "status": "ok",
        "application": "project100-assessment",
        "schema_version": 1,
    }
    assert client.get("/api/classes").json() == client.get("/api/students").json() == []
    class_info, student, assessment = setup_class(client)
    class_id = class_info["id"]
    book = client.get(f"/api/classes/{class_id}/gradebook").json()
    assert book["rows"][0]["scores"][0]["points"] is None
    assert book["rows"][0]["percentage"] is None
    assert book["summary"]["possible_points"] == 0
    assert book["summary"]["missing_count"] == 1
    path = (
        f"/api/classes/{class_id}/assessments/{assessment['id']}/scores/{student['id']}"
    )
    assert client.put(path, json={"points": 0}).json() == {
        "student_id": student["id"],
        "assessment_id": assessment["id"],
        "points": 0,
    }
    zero = client.get(f"/api/classes/{class_id}/gradebook").json()
    assert zero["summary"]["possible_points"] == 20
    assert zero["summary"]["graded_count"] == 1
    assert zero["summary"]["percentage"] == 0
    assert client.put(path, json={"points": None}).status_code == 200
    assert client.get(f"/api/classes/{class_id}/gradebook").json() == book
    assert (
        "/api/classes/{class_id}/gradebook"
        in client.get("/openapi.json").json()["paths"]
    )
    assert "OpenAPI JSON" in client.get("/docs").text


def test_roster_idempotence_and_no_assessments(client, app):
    class_info = client.post(
        "/api/classes", json={"name": "  Synthetic Empty Lab  "}
    ).json()
    assert class_info["name"] == "Synthetic Empty Lab"
    student = client.post("/api/students", json={"identifier": "SYN-001"}).json()
    assert (
        client.post("/api/students", json={"identifier": "SYN-001"}).status_code == 409
    )
    path = f"/api/classes/{class_info['id']}/students"
    assert client.post(path, json={"student_id": student["id"]}).json() == student
    assert client.post(path, json={"student_id": student["id"]}).json() == student
    assert client.get(path).json() == [student]
    book = client.get(f"/api/classes/{class_info['id']}/gradebook").json()
    assert book["rows"][0]["scores"] == []
    assert book["summary"]["percentage"] is None
    with app.state.assessment.database.connect() as conn:
        assert conn.execute("SELECT COUNT(*) FROM memberships").fetchone()[0] == 1


@pytest.mark.parametrize(
    "payload",
    [
        {"name": ""},
        {"name": "  "},
        {"name": "x" * 121},
        {"name": True},
        {"name": "Synthetic", "description": "x" * 501},
        {"name": "Synthetic", "description": 12},
    ],
)
def test_invalid_class_fields(client, payload):
    assert client.post("/api/classes", json=payload).status_code == 422
    assert client.get("/api/classes").json() == []


@pytest.mark.parametrize(
    "identifier",
    [
        "",
        "Student Name",
        "syn-001",
        "SYN-",
        "SYN-hello",
        "SYN-" + "A" * 25,
        True,
        12,
        None,
    ],
)
def test_synthetic_identifier_contract(client, identifier):
    assert (
        client.post("/api/students", json={"identifier": identifier}).status_code == 422
    )
    assert client.get("/api/students").json() == []


@pytest.mark.parametrize(
    "field,value",
    [
        ("title", "  "),
        ("title", "x" * 121),
        ("title", 12),
        ("max_points", True),
        ("max_points", 20.0),
        ("max_points", "20"),
        ("max_points", 0),
        ("max_points", 1001),
        ("assessed_on", "2026-02-29"),
        ("assessed_on", "20261120"),
        ("assessed_on", "2026-1-01"),
        ("assessed_on", True),
    ],
)
def test_invalid_assessment_fields(client, field, value):
    class_info = client.post("/api/classes", json={"name": "Synthetic Lab"}).json()
    payload = {
        "title": "Synthetic Test",
        "max_points": 20,
        "assessed_on": "2026-11-20",
        field: value,
    }
    path = f"/api/classes/{class_info['id']}/assessments"
    assert client.post(path, json=payload).status_code == 422
    assert client.get(path).json() == []


@pytest.mark.parametrize("points", [True, False, 1.0, 1.5, "1", -1, 1001, 21])
def test_invalid_scores_preserve_missing(client, points):
    class_info, student, assessment = setup_class(client)
    path = (
        f"/api/classes/{class_info['id']}/assessments/{assessment['id']}"
        f"/scores/{student['id']}"
    )
    assert client.put(path, json={"points": points}).status_code == 422
    book = client.get(f"/api/classes/{class_info['id']}/gradebook").json()
    assert book["summary"]["graded_count"] == 0


def test_half_up_tie_is_not_binary_or_bankers_rounding(client):
    class_info, student, assessment = setup_class(client, 32)
    path = (
        f"/api/classes/{class_info['id']}/assessments/{assessment['id']}"
        f"/scores/{student['id']}"
    )
    assert client.put(path, json={"points": 1}).status_code == 200
    report = client.get(
        f"/api/classes/{class_info['id']}/students/{student['id']}/report"
    ).json()
    assert report["percentage"] == 3.13
    assert report["assessments"][0]["percentage"] == 3.13


def test_seed_pooled_points_and_report_consistency(client, app):
    app.state.assessment.seed()
    book = client.get("/api/classes/c1/gradebook").json()
    assert [row["identifier"] for row in book["rows"]] == [
        "SYN-001",
        "SYN-002",
        "SYN-003",
    ]
    assert [row["id"] for row in book["assessments"]] == ["a1", "a2", "a3"]
    summary = book["summary"]
    assert (
        summary["earned_points"],
        summary["possible_points"],
        summary["graded_count"],
        summary["missing_count"],
        summary["percentage"],
    ) == (102, 140, 6, 3, 72.86)
    assert [row["percentage"] for row in book["rows"]] == [80, 26.67, 92]
    assert summary["percentage"] != sum(row["percentage"] for row in book["rows"]) / 3
    for row in book["rows"]:
        report = client.get(
            f"/api/classes/c1/students/{row['student_id']}/report"
        ).json()
        for field in [
            "earned_points",
            "possible_points",
            "graded_count",
            "missing_count",
            "percentage",
        ]:
            assert report[field] == row[field]
        assert [a["points"] for a in report["assessments"]] == [
            a["points"] for a in row["scores"]
        ]
    report = client.get("/api/classes/c1/assessments/a1/report").json()
    assert (
        report["earned_points"],
        report["possible_points"],
        report["graded_count"],
        report["missing_count"],
        report["percentage"],
    ) == (18, 40, 2, 1, 45)
    assert [row["points"] for row in report["students"]] == [18, 0, None]
    assert client.get("/api/classes/c2/gradebook").json()["summary"]["percentage"] == 80


def test_bulk_update_single_edit_and_restart(client, app, db_path):
    app.state.assessment.seed()
    data = {
        "scores": [
            {"student_id": "s1", "assessment_id": "a1", "points": 10},
            {"student_id": "s1", "assessment_id": "a3", "points": 5},
            {"student_id": "s2", "assessment_id": "a1", "points": None},
        ]
    }
    response = client.put("/api/classes/c1/scores", json=data)
    assert response.status_code == 200
    assert response.json()["updated_count"] == 3
    book = response.json()["gradebook"]
    assert client.get("/api/classes/c1/gradebook").json() == book
    with TestClient(create_app(db_path), base_url=ORIGIN, headers=HEADERS) as reopened:
        assert reopened.get("/api/classes/c1/gradebook").json() == book
        assert (
            reopened.put(
                "/api/classes/c1/assessments/a1/scores/s1", json={"points": 12}
            ).status_code
            == 200
        )
    report = client.get("/api/classes/c1/students/s1/report").json()
    assert report["earned_points"] == 47 and report["possible_points"] == 70
    assert report["percentage"] == 67.14


@pytest.mark.parametrize(
    "second",
    [
        {"student_id": "s2", "assessment_id": "a2", "points": 41},
        {"student_id": "s5", "assessment_id": "a1", "points": 1},
        {"student_id": "s1", "assessment_id": "a4", "points": 1},
    ],
)
def test_bulk_invalid_later_row_rolls_back_prior_delete(client, app, second):
    app.state.assessment.seed()
    original = client.get("/api/classes/c1/gradebook").json()
    response = client.put(
        "/api/classes/c1/scores",
        json={
            "scores": [
                {"student_id": "s1", "assessment_id": "a1", "points": None},
                second,
            ]
        },
    )
    assert response.status_code in {404, 422}
    assert client.get("/api/classes/c1/gradebook").json() == original


def test_bulk_invalid_later_row_rolls_back_prior_update(client, app):
    app.state.assessment.seed()
    original = client.get("/api/classes/c1/gradebook").json()
    assert (
        client.put(
            "/api/classes/c1/scores",
            json={
                "scores": [
                    {"student_id": "s1", "assessment_id": "a1", "points": 1},
                    {"student_id": "s2", "assessment_id": "a2", "points": 41},
                ]
            },
        ).status_code
        == 422
    )
    assert client.get("/api/classes/c1/gradebook").json() == original


def test_bulk_duplicates_bounds_and_repeat_safe_uniqueness(client, app):
    app.state.assessment.seed()
    cell = {"student_id": "s1", "assessment_id": "a3", "points": 2}
    for scores in [[], [cell, cell], [cell] * 501]:
        assert (
            client.put("/api/classes/c1/scores", json={"scores": scores}).status_code
            == 422
        )
    for _ in range(2):
        assert (
            client.put("/api/classes/c1/scores", json={"scores": [cell]}).status_code
            == 200
        )
    with app.state.assessment.database.connect() as conn:
        assert (
            conn.execute(
                "SELECT COUNT(*) FROM scores "
                "WHERE assessment_id='a3' AND student_id='s1'"
            ).fetchone()[0]
            == 1
        )


def test_assessment_max_reduction_rejected_without_metadata_changes(client, app):
    app.state.assessment.seed()
    original = client.get("/api/classes/c1/assessments").json()[0]
    payload = {
        "title": "Must Not Persist",
        "max_points": 17,
        "assessed_on": "2026-11-01",
    }
    assert client.put("/api/classes/c1/assessments/a1", json=payload).status_code == 409
    assert client.get("/api/classes/c1/assessments").json()[0] == original
    payload["max_points"] = 30
    response = client.put("/api/classes/c1/assessments/a1", json=payload)
    assert response.status_code == 200
    assert response.json()["created_at"] == original["created_at"]
    report = client.get("/api/classes/c1/assessments/a1/report").json()
    assert report["possible_points"] == 60 and report["percentage"] == 30


def test_unknown_or_foreign_relationships(client, app):
    app.state.assessment.seed()
    for path in [
        "/api/classes/missing/gradebook",
        "/api/classes/missing/students",
        "/api/classes/missing/assessments",
        "/api/classes/c1/students/s4/report",
        "/api/classes/c1/assessments/a4/report",
    ]:
        assert client.get(path).status_code == 404
    assert (
        client.post(
            "/api/classes/c1/students", json={"student_id": "unknown"}
        ).status_code
        == 404
    )
    assert (
        client.post(
            "/api/classes/unknown/students", json={"student_id": "s1"}
        ).status_code
        == 404
    )
    assessment = {
        "title": "Synthetic Foreign",
        "max_points": 20,
        "assessed_on": "2026-11-20",
    }
    assert (
        client.put("/api/classes/c1/assessments/a4", json=assessment).status_code == 404
    )
    assert (
        client.post("/api/classes/missing/assessments", json=assessment).status_code
        == 404
    )
    assert (
        client.put(
            "/api/classes/c1/assessments/a1/scores/s5", json={"points": None}
        ).status_code
        == 404
    )


def test_database_membership_assessment_and_max_constraints(client, app):
    app.state.assessment.seed()
    original = client.get("/api/classes/c1/gradebook").json()
    statements = [
        "INSERT INTO scores VALUES ('c1','a4','s1',1,'synthetic')",
        "INSERT INTO scores VALUES ('c1','a1','s4',1,'synthetic')",
        "INSERT INTO scores VALUES ('c1','a1','s3',21,'synthetic')",
        "UPDATE scores SET points=21 WHERE assessment_id='a1' AND student_id='s1'",
        "UPDATE assessments SET max_points=17 WHERE id='a1'",
        "UPDATE scores SET points=0.5 WHERE assessment_id='a1' AND student_id='s1'",
        "INSERT INTO scores VALUES ('c1','a1','s1',1,'synthetic')",
    ]
    for statement in statements:
        with (
            pytest.raises(sqlite3.IntegrityError),
            app.state.assessment.database.connect(write=True) as conn,
        ):
            conn.execute(statement)
        assert client.get("/api/classes/c1/gradebook").json() == original


def test_injected_later_insert_failure_rolls_back_all_scores(client, app):
    app.state.assessment.seed()
    original = client.get("/api/classes/c1/gradebook").json()
    with app.state.assessment.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER fail_score BEFORE INSERT ON scores "
            "WHEN NEW.student_id='s2' AND NEW.assessment_id='a2' "
            "BEGIN SELECT RAISE(ABORT,'injected failure'); END"
        )
    payload = BulkScores(
        scores=[
            {"student_id": "s1", "assessment_id": "a1", "points": 1},
            {"student_id": "s2", "assessment_id": "a2", "points": 20},
        ]
    )
    with pytest.raises(sqlite3.IntegrityError):
        app.state.assessment.write_scores("c1", payload)
    assert client.get("/api/classes/c1/gradebook").json() == original


def test_competing_score_upserts_preserve_one_record(client, app):
    app.state.assessment.seed()
    ready = Barrier(2)

    def update(points):
        with TestClient(app, base_url=ORIGIN, headers=HEADERS) as connection:
            ready.wait(timeout=5)
            return connection.put(
                "/api/classes/c1/assessments/a3/scores/s1", json={"points": points}
            ).status_code

    with ThreadPoolExecutor(max_workers=2) as executor:
        assert list(executor.map(update, [4, 5])) == [200, 200]
    with app.state.assessment.database.connect() as conn:
        rows = conn.execute(
            "SELECT points FROM scores WHERE assessment_id='a3' AND student_id='s1'"
        ).fetchall()
        assert len(rows) == 1 and rows[0]["points"] in {4, 5}


def test_seed_idempotence_and_existing_data_refusal(client, app):
    app.state.assessment.seed()
    assert len(client.get("/api/classes").json()) == 2
    assert len(client.get("/api/students").json()) == 5
    assert (
        client.put(
            "/api/classes/c1/assessments/a1/scores/s1", json={"points": 0}
        ).status_code
        == 200
    )
    app.state.assessment.seed()
    assert (
        client.get("/api/classes/c1/gradebook").json()["rows"][0]["scores"][0]["points"]
        == 0
    )


@pytest.mark.parametrize("kind", ["classes", "students"])
def test_seed_refuses_existing_records(client, app, kind):
    body = (
        {"name": "Synthetic Class"} if kind == "classes" else {"identifier": "SYN-NEW"}
    )
    assert client.post("/api/" + kind, json=body).status_code == 201
    with pytest.raises(ValueError, match="empty"):
        app.state.assessment.seed()


def test_seed_failure_rolls_back_all_tables(client, app):
    with app.state.assessment.database.connect(write=True) as conn:
        conn.execute(
            "CREATE TRIGGER fail_score BEFORE INSERT ON scores "
            "BEGIN SELECT RAISE(ABORT,'injected failure'); END"
        )
    with pytest.raises(sqlite3.IntegrityError):
        app.state.assessment.seed()
    assert client.get("/api/classes").json() == client.get("/api/students").json() == []
