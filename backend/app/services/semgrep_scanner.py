
import json
import subprocess
import tempfile
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[3]
SEMGREP_RULES = (
    PROJECT_ROOT / "infrastructure" / "semgrep-rules"
)


def run_semgrep_scan(source_path: str) -> list:
    """
    Run Semgrep SAST scanning using Docker
    and return findings as Python dictionaries.
    """

    source = Path(source_path).resolve()

    if not source.exists() or not source.is_dir():
        raise ValueError("Invalid source directory")

    rule_file = SEMGREP_RULES / "pipeguard.yml"

    if not rule_file.exists():
        raise FileNotFoundError("Semgrep rules file not found")

    with tempfile.TemporaryDirectory(
        prefix="pipeguard-semgrep-"
    ) as temp_dir:

        report_path = Path(temp_dir) / "semgrep-report.json"

        command = [
            "docker",
            "run",
            "--rm",
            "--network=none",
            "--cap-drop=ALL",
            "--security-opt=no-new-privileges",
            "-v",
            f"{source}:/src:ro",
            "-v",
            f"{SEMGREP_RULES.resolve()}:/rules:ro",
            "-v",
            f"{report_path.parent}:/report",
            "semgrep/semgrep:latest",
            "semgrep",
            "scan",
            "--config",
            "/rules/pipeguard.yml",
            "--json",
            "--output",
            "/report/semgrep-report.json",
            "/src",
        ]

        try:
            result = subprocess.run(
                command,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=180,
                check=False,
            )

        except subprocess.TimeoutExpired:
            raise RuntimeError(
                "Semgrep scan exceeded the 3-minute limit."
            )

        if result.returncode != 0:
            raise RuntimeError(
                f"Semgrep execution failed: {result.stderr}"
            )

        if not report_path.exists():
            raise RuntimeError(
                "Semgrep did not generate a report"
            )

        with report_path.open(
            "r", encoding="utf-8"
        ) as report_file:
            report = json.load(report_file)

        return report.get("results", [])
