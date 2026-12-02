"""Verify the installed wheel over real HTTP, including a persisted restart."""

import json
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request
import venv
from pathlib import Path


def main():
    root = Path(__file__).resolve().parents[1]
    qa = root / ".qa"
    qa.mkdir(exist_ok=True)
    wheels = list((root / "backend" / "dist").glob("*.whl"))
    assert len(wheels) == 1, "Expected one wheel"
    with tempfile.TemporaryDirectory(prefix="wheel-", dir=qa) as folder:
        temporary = Path(folder)
        environment = temporary / "environment"
        venv.EnvBuilder(with_pip=True).create(environment)
        python = environment / "bin" / "python"
        subprocess.run(
            [
                str(python),
                "-m",
                "pip",
                "--disable-pip-version-check",
                "install",
                "--constraint",
                str(root / "backend/requirements-dev.txt"),
                str(wheels[0]),
            ],
            check=True,
            cwd=temporary,
        )
        subprocess.run(
            [
                str(python),
                "-I",
                "-c",
                "import assessment,pathlib,sys; "
                "p=pathlib.Path(assessment.__file__).resolve(); "
                "assert 'site-packages' in p.parts; "
                "assert p.is_relative_to(pathlib.Path(sys.prefix)); "
                "print('PASS: installed import outside source tree')",
            ],
            check=True,
            cwd=temporary,
        )
        subprocess.run([str(python), "-m", "pip", "check"], check=True, cwd=temporary)
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        base = f"http://127.0.0.1:{port}"

        def request(path, payload=None, method=None):
            headers = {"Origin": base, "X-Requested-With": "Project100"}
            if payload is not None:
                headers["Content-Type"] = "application/json"
            req = urllib.request.Request(
                base + path,
                data=json.dumps(payload).encode() if payload else None,
                headers=headers,
                method=method,
            )
            with urllib.request.urlopen(req, timeout=5) as response:
                return None if response.status == 204 else json.load(response)

        def start():
            process = subprocess.Popen(
                [
                    str(python),
                    "-I",
                    "-m",
                    "assessment",
                    "--db",
                    str(temporary / "probe.sqlite"),
                    "--port",
                    str(port),
                ],
                cwd=temporary,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            for _ in range(100):
                if process.poll() is not None:
                    raise RuntimeError("Installed server failed to start")
                try:
                    request("/api/health")
                    return process
                except (urllib.error.URLError, TimeoutError):
                    time.sleep(0.05)
            process.terminate()
            process.wait(timeout=10)
            raise RuntimeError("Installed server not ready")

        process = start()
        try:
            class_info = request(
                "/api/classes",
                {"name": "Installed Synthetic Class", "description": "Package fixture"},
            )
            student = request("/api/students", {"identifier": "SYN-WHEEL"})
            base_class = "/api/classes/" + class_info["id"]
            request(base_class + "/students", {"student_id": student["id"]})
            assessments = [
                request(
                    base_class + "/assessments",
                    {
                        "title": title,
                        "max_points": points,
                        "assessed_on": "2026-11-20",
                    },
                )
                for title, points in [
                    ("Small Assessment", 20),
                    ("Large Assessment", 40),
                ]
            ]
            result = request(
                base_class + "/scores",
                {
                    "scores": [
                        {
                            "student_id": student["id"],
                            "assessment_id": assessments[0]["id"],
                            "points": 0,
                        },
                        {
                            "student_id": student["id"],
                            "assessment_id": assessments[1]["id"],
                            "points": 30,
                        },
                    ]
                },
                method="PUT",
            )
            assert result["gradebook"]["summary"]["percentage"] == 50
            first_score = (
                base_class
                + "/assessments/"
                + assessments[0]["id"]
                + "/scores/"
                + student["id"]
            )
            request(first_score, {"points": None}, method="PUT")
            book = request(base_class + "/gradebook")
            assert book["summary"]["percentage"] == 75
            assert book["summary"]["missing_count"] == 1
            try:
                request(
                    base_class + "/scores",
                    {
                        "scores": [
                            {
                                "student_id": student["id"],
                                "assessment_id": assessments[1]["id"],
                                "points": 20,
                            },
                            {
                                "student_id": "missing",
                                "assessment_id": assessments[0]["id"],
                                "points": 1,
                            },
                        ]
                    },
                    method="PUT",
                )
            except urllib.error.HTTPError as error:
                assert error.code == 404
            else:
                raise AssertionError("Foreign roster member was accepted")
            assert request(base_class + "/gradebook") == book
        finally:
            process.terminate()
            process.wait(timeout=10)
        process = start()
        try:
            assert request(base_class + "/gradebook") == book
            report = request(base_class + "/students/" + student["id"] + "/report")
            assert report["earned_points"] == 30 and report["possible_points"] == 40
            request(first_score, {"points": 10}, method="PUT")
            assert request(base_class + "/gradebook")["summary"]["percentage"] == 66.67
            report = request(
                base_class + "/assessments/" + assessments[0]["id"] + "/report"
            )
            assert report["percentage"] == 50
        finally:
            process.terminate()
            process.wait(timeout=10)
    print(
        "PASS: installed wheel, real class/roster/assessment scoring, "
        "missing versus zero, "
        "atomic rollback, graded-only reports and restart persistence"
    )


if __name__ == "__main__":
    main()
