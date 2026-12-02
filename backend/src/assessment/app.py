"""HTTP routes and loopback request boundary for the assessment application."""

import json
import re
from html import escape
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import Database
from .models import (
    Assessment,
    AssessmentInput,
    AssessmentReport,
    BulkResult,
    BulkScores,
    ClassInput,
    ClassRecord,
    EnrollmentInput,
    Gradebook,
    Health,
    ScoreInput,
    ScoreValue,
    Student,
    StudentInput,
    StudentReport,
)
from .service import AssessmentService, Conflict, MissingResource

DEFAULT_ORIGINS = ("http://127.0.0.1:8035", "http://127.0.0.1:5035")


def checked_origins(origins: tuple[str, ...]) -> tuple[str, ...]:
    for origin in origins:
        if not re.fullmatch(r"http://127\.0\.0\.1:[0-9]{1,5}", origin):
            raise ValueError("Only exact http://127.0.0.1:PORT origins are supported")
        port = urlsplit(origin).port
        if port is None or not 1 <= port <= 65535:
            raise ValueError("Origin port is outside the supported range")
    if not origins:
        raise ValueError("At least one allowed origin is required")
    return origins


def create_app(
    database_path: Path,
    frontend_dir: Path | None = None,
    *,
    allowed_origins: tuple[str, ...] = DEFAULT_ORIGINS,
) -> FastAPI:
    """Create an independently configured app; import never opens a database."""
    origins = checked_origins(allowed_origins)
    hosts = {urlsplit(origin).netloc for origin in origins}
    service = AssessmentService(Database(database_path))
    app = FastAPI(
        title="Project 035 · Student Assessment",
        version="1.0.0",
        docs_url=None,
        redoc_url=None,
    )
    app.state.assessment = service

    @app.middleware("http")
    async def local_boundary(request: Request, call_next):
        if (
            len(request.headers.getlist("host")) != 1
            or request.headers.get("host") not in hosts
        ):
            return JSONResponse({"detail": "Untrusted request host"}, status_code=400)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            if request.headers.getlist("origin") not in [
                [origin] for origin in origins
            ] or request.headers.getlist("x-requested-with") != ["Project100"]:
                return JSONResponse(
                    {"detail": "Mutation origin or request header rejected"},
                    status_code=403,
                )
            if (
                request.method in {"POST", "PUT", "PATCH"}
                and request.headers.get("content-type", "").split(";")[0]
                != "application/json"
            ):
                return JSONResponse({"detail": "Use application/json"}, status_code=415)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["Cache-Control"] = "no-store"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "connect-src 'self'; frame-ancestors 'none'"
        )
        return response

    @app.exception_handler(MissingResource)
    async def missing(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=404)

    @app.exception_handler(ValueError)
    async def invalid_value(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=422)

    @app.get("/api/health", response_model=Health)
    def health():
        with service.database.connect() as conn:
            conn.execute("SELECT 1").fetchone()
        return {
            "status": "ok",
            "application": "project100-assessment",
            "schema_version": 1,
        }

    @app.exception_handler(Conflict)
    async def conflict(_request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    @app.get("/api/classes", response_model=list[ClassRecord])
    def classes():
        return service.classes()

    @app.post("/api/classes", response_model=ClassRecord, status_code=201)
    def create_class(data: ClassInput):
        return service.create_class(data)

    @app.get("/api/students", response_model=list[Student])
    def students():
        return service.students()

    @app.post("/api/students", response_model=Student, status_code=201)
    def create_student(data: StudentInput):
        return service.create_student(data)

    @app.get("/api/classes/{class_id}/students", response_model=list[Student])
    def roster(class_id: str):
        return service.roster(class_id)

    @app.post("/api/classes/{class_id}/students", response_model=Student)
    def enroll(class_id: str, data: EnrollmentInput):
        return service.enroll(class_id, data.student_id)

    @app.get("/api/classes/{class_id}/assessments", response_model=list[Assessment])
    def assessments(class_id: str):
        return service.assessments(class_id)

    @app.post(
        "/api/classes/{class_id}/assessments",
        response_model=Assessment,
        status_code=201,
    )
    def create_assessment(class_id: str, data: AssessmentInput):
        return service.save_assessment(class_id, data)

    @app.put(
        "/api/classes/{class_id}/assessments/{identifier}", response_model=Assessment
    )
    def update_assessment(class_id: str, identifier: str, data: AssessmentInput):
        return service.save_assessment(class_id, data, identifier)

    @app.put(
        "/api/classes/{class_id}/assessments/{assessment_id}/scores/{student_id}",
        response_model=ScoreInput,
    )
    def write_score(
        class_id: str, assessment_id: str, student_id: str, data: ScoreValue
    ):
        return service.write_score(
            class_id,
            ScoreInput(
                student_id=student_id, assessment_id=assessment_id, points=data.points
            ),
        )

    @app.put("/api/classes/{class_id}/scores", response_model=BulkResult)
    def write_scores(class_id: str, data: BulkScores):
        return service.write_scores(class_id, data)

    @app.get("/api/classes/{class_id}/gradebook", response_model=Gradebook)
    def gradebook(class_id: str):
        return service.gradebook(class_id)

    @app.get(
        "/api/classes/{class_id}/students/{student_id}/report",
        response_model=StudentReport,
    )
    def student_report(class_id: str, student_id: str):
        return service.student_report(class_id, student_id)

    @app.get(
        "/api/classes/{class_id}/assessments/{assessment_id}/report",
        response_model=AssessmentReport,
    )
    def assessment_report(class_id: str, assessment_id: str):
        return service.assessment_report(class_id, assessment_id)

    @app.get("/docs", response_class=HTMLResponse, include_in_schema=False)
    def documentation():
        schema = app.openapi()
        operations = "".join(
            "<details><summary>"
            + escape(method.upper() + " " + path)
            + "</summary><pre>"
            + escape(json.dumps(operation, indent=2))
            + "</pre></details>"
            for path, methods in schema["paths"].items()
            for method, operation in methods.items()
        )
        return (
            "<!doctype html><html lang='en'><meta charset='utf-8'>"
            "<meta name='viewport' content='width=device-width,initial-scale=1'>"
            "<title>Assessment API reference</title><style>"
            "body{font:1rem system-ui;max-width:70rem;margin:2rem auto;padding:1rem}"
            "summary{cursor:pointer;padding:.8rem;background:#e9f1ef;margin-top:1rem}"
            "pre{white-space:pre-wrap;overflow-wrap:anywhere}"
            ":focus-visible{outline:3px solid #086b57}</style><main>"
            "<h1>Assessment API reference</h1><p>Generated from the OpenAPI contract. "
            "<a href='/openapi.json'>Download OpenAPI JSON</a>.</p>"
            "<p>Mutations require an allowed Origin and "
            "X-Requested-With: Project100 header. "
            "All identifiers and scores are fictional.</p>"
            + operations
            + "<h2>Models</h2><pre>"
            + escape(json.dumps(schema.get("components", {}), indent=2))
            + "</pre></main></html>"
        )

    if frontend_dir is not None:
        directory = frontend_dir.resolve(strict=True)
        if not directory.is_dir() or not (directory / "index.html").is_file():
            raise ValueError("Frontend directory must contain a production index.html")
        app.mount("/", StaticFiles(directory=directory, html=True), name="frontend")
    return app
