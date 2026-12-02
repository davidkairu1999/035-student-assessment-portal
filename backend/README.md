# Synthetic Assessment API

Python 3.12 and FastAPI serve an owned SQLite gradebook of fictional identifiers.
Scores use whole points; missing is distinct from zero. No actual student data.

```sh
python3.12 -m venv .venv
.venv/bin/python -m pip install -e . -r requirements-dev.txt
.venv/bin/python -m assessment --db .data/assessment.sqlite3 --port 8035 --seed --frontend ../frontend/dist
```

Open http://127.0.0.1:8035. Generated API reference: `/docs`; OpenAPI: `/openapi.json`.
Mutations require an allowed `Origin` plus `X-Requested-With: Project100`.
See the repository README/docs for setup, reports, exact rounding and verification.
