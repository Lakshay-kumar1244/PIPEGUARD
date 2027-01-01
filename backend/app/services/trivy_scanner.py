
import json
import shutil
import subprocess
import tempfile
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[3]
TRIVY_CACHE = PROJECT_ROOT / "infrastructure" / "trivy-cache"

TRIVY_EXECUTION_TIMEOUT = 4200  # 70 minutes


def run_trivy_scan(source_path: str) -> list:
    """
    Run Trivy filesystem vulnerability scanning directly
    using the native binary and a persistent cache directory.

    Return validated vulnerability findings.
    """

    source = Path(source_path).resolve()

    if not source.exists() or not source.is_dir():
        raise ValueError("Invalid source directory")

    if shutil.which("trivy") is None:
        raise RuntimeError("Trivy executable is not installed")

    TRIVY_CACHE.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(
        prefix="pipeguard-trivy-"
    ) as temp_dir:

        report_path = Path(temp_dir) / "trivy-report.json"

        command = [
            "trivy",
            "fs",

            "--cache-dir",
            str(TRIVY_CACHE.resolve()),

            "--db-repository",
            "mirror.gcr.io/aquasec/trivy-db:2",

            "--db-repository",
            "ghcr.io/aquasecurity/trivy-db:2",

            "--scanners",
            "vuln",

            "--format",
            "json",

            "--output",
            str(report_path),

            "--no-progress",

            "--timeout",
            "60m",

            str(source),
        ]

        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                timeout=TRIVY_EXECUTION_TIMEOUT,
                check=False,
            )

        except subprocess.TimeoutExpired as error:
            raise RuntimeError(
                "Trivy scan exceeded the 70-minute execution limit."
            ) from error

        if result.returncode != 0:
            raise RuntimeError(
                f"Trivy execution failed: {result.stderr[-3000:]}"
            )

        if not report_path.exists():
            raise RuntimeError("Trivy did not generate a report")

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
