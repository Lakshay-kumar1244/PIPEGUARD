
import json
import subprocess
import tempfile
import uuid
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[3]
TRIVY_CACHE = PROJECT_ROOT / "infrastructure" / "trivy-cache"

TRIVY_EXECUTION_TIMEOUT = 4200  # 70 minutes
TRIVY_CONTAINER_STOP_TIMEOUT = 30


def run_trivy_scan(source_path: str) -> list:
    """
    Run Trivy filesystem vulnerability scanning using Docker
    and a persistent vulnerability database cache.
    Return validated vulnerability findings.
    """

    source = Path(source_path).resolve()

    if not source.exists() or not source.is_dir():
        raise ValueError("Invalid source directory")

    TRIVY_CACHE.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(
        prefix="pipeguard-trivy-"
    ) as temp_dir:

        report_path = Path(temp_dir) / "trivy-report.json"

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

            "-v",
            f"{source}:/scan:ro",

            "-v",
            f"{report_path.parent}:/report",

            "-v",
            f"{TRIVY_CACHE.resolve()}:/root/.cache/trivy",

            "aquasec/trivy:latest",
            "fs",

            "--cache-dir",
            "/root/.cache/trivy",

            "--db-repository",
            "mirror.gcr.io/aquasec/trivy-db:2",

            "--db-repository",
            "ghcr.io/aquasecurity/trivy-db:2",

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
                "Trivy scan exceeded the 70-minute execution limit."
            )

        if result.returncode != 0:
            raise RuntimeError(
                f"Trivy execution failed: {result.stderr[-3000:]}"
            )

        if not report_path.exists():
            raise RuntimeError(
                "Trivy did not generate a report"
            )

        # Parse and validate Trivy JSON report.
        try:
            with report_path.open(
                "r",
                encoding="utf-8"
            ) as report_file:
                report = json.load(report_file)

        except json.JSONDecodeError as error:
            raise RuntimeError(
                "Trivy generated invalid JSON"
            ) from error

        if not isinstance(report, dict):
            raise RuntimeError(
                "Invalid Trivy report: expected a JSON object"
            )

        results = report.get("Results")

        if results is not None and not isinstance(results, list):
            raise RuntimeError(
                "Invalid Trivy report: Results must be a list"
            )

        findings = []

        for index, result_item in enumerate(results or []):

            if not isinstance(result_item, dict):
                raise RuntimeError(
                    f"Invalid Trivy result at index {index}"
                )

            vulnerabilities = result_item.get("Vulnerabilities")

            if vulnerabilities is None:
                continue

            if not isinstance(vulnerabilities, list):
                raise RuntimeError(
                    f"Invalid vulnerabilities list at result {index}"
                )

            for vulnerability in vulnerabilities:

                if not isinstance(vulnerability, dict):
                    raise RuntimeError(
                        "Invalid Trivy vulnerability record"
                    )

                vulnerability_id = vulnerability.get(
                    "VulnerabilityID"
                )

                package_name = vulnerability.get("PkgName")

                if (
                    not isinstance(vulnerability_id, str)
                    or not vulnerability_id.strip()
                ):
                    raise RuntimeError(
                        "Trivy finding has an invalid VulnerabilityID"
                    )

                if (
                    not isinstance(package_name, str)
                    or not package_name.strip()
                ):
                    raise RuntimeError(
                        "Trivy finding has an invalid PkgName"
                    )

                vulnerability["Target"] = result_item.get("Target")

                findings.append(vulnerability)

        return findings
