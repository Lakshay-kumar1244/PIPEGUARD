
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
    Run Semgrep SAST scanning using Docker,
    validate the JSON report and return findings.
    """

    source = Path(source_path).resolve()

    if not source.exists() or not source.is_dir():
        raise ValueError("Invalid source directory")

    rule_file = SEMGREP_RULES / "pipeguard.yml"

    if not rule_file.exists():
        raise FileNotFoundError(
            "Semgrep rules file not found"
        )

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

        except subprocess.TimeoutExpired as error:
            raise RuntimeError(
                "Semgrep scan exceeded the 3-minute limit."
            ) from error

        if result.returncode != 0:
            raise RuntimeError(
                f"Semgrep execution failed: {result.stderr[-3000:]}"
            )

        if not report_path.exists():
            raise RuntimeError(
                "Semgrep did not generate a report"
            )

        try:
            with report_path.open(
                "r", encoding="utf-8"
            ) as report_file:
                report = json.load(report_file)

        except json.JSONDecodeError as error:
            raise RuntimeError(
                "Semgrep generated invalid JSON"
            ) from error

        if not isinstance(report, dict):
            raise RuntimeError(
                "Invalid Semgrep report: expected a JSON object"
            )

        findings = report.get("results")

        if not isinstance(findings, list):
            raise RuntimeError(
                "Invalid Semgrep report: results must be a list"
            )

        for index, finding in enumerate(findings):

            if not isinstance(finding, dict):
                raise RuntimeError(
                    f"Invalid Semgrep finding at index {index}"
                )

            check_id = finding.get("check_id")
            file_path = finding.get("path")
            start = finding.get("start")
            extra = finding.get("extra")

            if not isinstance(check_id, str) or not check_id.strip():
                raise RuntimeError(
                    f"Invalid Semgrep check_id at index {index}"
                )

            if not isinstance(file_path, str) or not file_path.strip():
                raise RuntimeError(
                    f"Invalid Semgrep file path at index {index}"
                )

            if not isinstance(start, dict):
                raise RuntimeError(
                    f"Invalid Semgrep start location at index {index}"
                )

            line_number = start.get("line")

            if (
                not isinstance(line_number, int)
                or isinstance(line_number, bool)
                or line_number < 1
            ):
                raise RuntimeError(
                    f"Invalid Semgrep line number at index {index}"
                )

            if not isinstance(extra, dict):
                raise RuntimeError(
                    f"Invalid Semgrep extra data at index {index}"
                )

        return findings
