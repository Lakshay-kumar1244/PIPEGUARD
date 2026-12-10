
import json
import subprocess
import tempfile
from pathlib import Path


def run_gitleaks_scan(source_path: str) -> list:
    """
    Run Gitleaks against a source directory using Docker
    and return the detected findings as Python dictionaries.
    """

    source = Path(source_path).resolve()

    if not source.exists() or not source.is_dir():
        raise ValueError("Invalid source directory")

    with tempfile.TemporaryDirectory(prefix="pipeguard-") as temp_dir:
        report_path = Path(temp_dir) / "gitleaks-report.json"

        command = [
            "docker",
            "run",
            "--rm",
            "--network=none",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "-v",
            f"{source}:/scan:ro",
            "-v",
            f"{report_path.parent}:/report",
            "ghcr.io/gitleaks/gitleaks:latest",
            "detect",
            "--source=/scan",
            "--no-git",
            "--report-format=json",
            "--report-path=/report/gitleaks-report.json",
            "--exit-code=0",
        ]

        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=120,
            check=False,
        )

        if result.returncode != 0:
            raise RuntimeError(
                f"Gitleaks execution failed: {result.stderr}"
            )

        if not report_path.exists():
            raise RuntimeError("Gitleaks did not generate a report")

        with report_path.open("r", encoding="utf-8") as report_file:
            findings = json.load(report_file)

        return findings
