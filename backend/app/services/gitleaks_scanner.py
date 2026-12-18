
import json
import subprocess
import tempfile
from pathlib import Path



import json
import subprocess
import tempfile
from pathlib import Path


REQUIRED_FIELDS = ("Fingerprint", "File", "StartLine")


def run_gitleaks_scan(source_path: str) -> list:
    """
    Run Gitleaks using Docker and return validated findings.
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
            raise RuntimeError(
                "Gitleaks did not generate a report"
            )

        try:
            with report_path.open("r", encoding="utf-8") as file:
                findings = json.load(file)
        except json.JSONDecodeError as error:
            raise RuntimeError(
                "Gitleaks generated invalid JSON"
            ) from error

        if not isinstance(findings, list):
            raise RuntimeError(
                "Invalid Gitleaks report: expected a list"
            )

        for index, finding in enumerate(findings):
            if not isinstance(finding, dict):
                raise RuntimeError(
                    f"Invalid Gitleaks finding at index {index}"
                )

            for field in REQUIRED_FIELDS:
                if field not in finding:
                    raise RuntimeError(
                        f"Gitleaks finding {index} missing field: {field}"
                    )

            if not isinstance(finding["Fingerprint"], str) or not finding["Fingerprint"].strip():
                raise RuntimeError(
                    f"Invalid Gitleaks fingerprint at index {index}"
                )

            if not isinstance(finding["File"], str):
                raise RuntimeError(
                    f"Invalid Gitleaks file path at index {index}"
                )

            if (
                not isinstance(finding["StartLine"], int)
                or isinstance(finding["StartLine"], bool)
                or finding["StartLine"] < 1
            ):
                raise RuntimeError(
                    f"Invalid Gitleaks line number at index {index}"
                )

        return findings
