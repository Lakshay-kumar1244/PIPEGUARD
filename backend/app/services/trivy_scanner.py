
import json
import subprocess
import tempfile
import uuid
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[3]
TRIVY_CACHE = PROJECT_ROOT / "infrastructure" / "trivy-cache"

TRIVY_EXECUTION_TIMEOUT = 1800  # 30 minutes
TRIVY_CONTAINER_STOP_TIMEOUT = 30


def run_trivy_scan(source_path: str) -> list:
    """
    Run Trivy filesystem vulnerability scanning using Docker
    and a persistent vulnerability database cache.
    """

    source = Path(source_path).resolve()

    if not source.exists() or not source.is_dir():
        raise ValueError("Invalid source directory")

    TRIVY_CACHE.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(
        prefix="pipeguard-trivy-"
    ) as temp_dir:

        report_path = Path(temp_dir) / "trivy-report.json"

        # Generate a unique container name for this scan.
        container_name = (
            f"pipeguard-trivy-{uuid.uuid4().hex[:12]}"
        )

        command = [
            "docker",
            "run",
            "--rm",
            "--network=bridge",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "--name",
            container_name,

            # Mount source repository as read-only.
            "-v",
            f"{source}:/scan:ro",

            # Mount temporary report directory.
            "-v",
            f"{report_path.parent}:/report",

            # Persist Trivy vulnerability database.
            "-v",
            f"{TRIVY_CACHE.resolve()}:/root/.cache/trivy",

            "aquasec/trivy:latest",
            "fs",

            "--cache-dir",
            "/root/.cache/trivy",

            "--scanners",
            "vuln",

            "--format",
            "json",

            "--output",
            "/report/trivy-report.json",

            "--no-progress",

            "--timeout",
            "60m",

            "/scan",
        ]

        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=TRIVY_EXECUTION_TIMEOUT,
                check=False,
            )

        except subprocess.TimeoutExpired:
            # Stop the specific Docker container if Python times out.
            try:
                subprocess.run(
                    [
                        "docker",
                        "stop",
                        "--time",
                        "10",
                        container_name,
                    ],
                    capture_output=True,
                    text=True,
                    timeout=TRIVY_CONTAINER_STOP_TIMEOUT,
                    check=False,
                )

            except subprocess.TimeoutExpired:
                pass

            raise RuntimeError(
                "Trivy scan exceeded the 30-minute execution limit."
            )

        if result.returncode != 0:
            raise RuntimeError(
                f"Trivy execution failed: {result.stderr[-3000:]}"
            )

        if not report_path.exists():
            raise RuntimeError(
                "Trivy did not generate a report"
            )

        # Parse Trivy JSON report.
        with report_path.open(
            "r",
            encoding="utf-8"
        ) as report_file:

            report = json.load(report_file)

        findings = []

        for result_item in report.get("Results") or []:

            for vulnerability in (
                result_item.get("Vulnerabilities") or []
            ):
                vulnerability["Target"] = result_item.get("Target")
                findings.append(vulnerability)

        return findings
