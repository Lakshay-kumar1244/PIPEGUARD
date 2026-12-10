
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from app import models

from app.services.gitleaks_scanner import run_gitleaks_scan
from app.services.trivy_scanner import run_trivy_scan
from app.services.semgrep_scanner import run_semgrep_scan

from app.services.vulnerability_service import (
    save_gitleaks_findings,
    save_trivy_findings,
    save_semgrep_findings
)

from app.services.policy_engine import evaluate_scan


def execute_gitleaks_scan(
    db: Session,
    scan_job_id: int,
    source_path: str
):
    """
    Coordinate Gitleaks, Trivy and Semgrep scanning,
    save findings in PostgreSQL and evaluate security policy.
    """

    scan = (
        db.query(models.ScanJob)
        .filter(models.ScanJob.id == scan_job_id)
        .first()
    )

    if not scan:
        raise ValueError("Scan job not found")

    if scan.status != "pending":
        raise ValueError("Only pending scans can be executed")

    try:
        # Step 1: Mark scan as running
        scan.status = "running"
        scan.started_at = datetime.now(timezone.utc)
        db.commit()

        # Step 2: Run Gitleaks
        gitleaks_findings = run_gitleaks_scan(source_path)

        gitleaks_saved = save_gitleaks_findings(
            db=db,
            scan_job_id=scan_job_id,
            findings=gitleaks_findings
        )

        # Step 3: Run Trivy
        trivy_findings = run_trivy_scan(source_path)

        trivy_saved = save_trivy_findings(
            db=db,
            scan_job_id=scan_job_id,
            findings=trivy_findings
        )

        # Step 4: Run Semgrep
        semgrep_findings = run_semgrep_scan(source_path)

        semgrep_saved = save_semgrep_findings(
            db=db,
            scan_job_id=scan_job_id,
            findings=semgrep_findings
        )

        # Step 5: Retrieve all saved findings
        saved_findings = (
            db.query(models.Vulnerability)
            .filter(
                models.Vulnerability.scan_job_id == scan_job_id
            )
            .all()
        )

        # Step 6: Evaluate security policy
        policy_result = evaluate_scan(saved_findings)

        # Save pipeline decision separately from scan execution status
        scan = (
            db.query(models.ScanJob)
            .filter(models.ScanJob.id == scan_job_id)
            .first()
        )

        scan.pipeline_status = policy_result["pipeline_status"]

        # Step 7: Mark scan execution as completed
        scan.status = "completed"
        scan.completed_at = datetime.now(timezone.utc)

        db.commit()

        return {
            "scan_job_id": scan_job_id,
            "status": "completed",
            "pipeline_status": policy_result["pipeline_status"],
            "policy_evaluation": policy_result,
            "scanners": {
                "gitleaks": {
                    "total_findings": len(gitleaks_findings),
                    "saved_findings": gitleaks_saved
                },
                "trivy": {
                    "total_findings": len(trivy_findings),
                    "saved_findings": trivy_saved
                },
                "semgrep": {
                    "total_findings": len(semgrep_findings),
                    "saved_findings": semgrep_saved
                }
            },
            "total_findings": (
                len(gitleaks_findings)
                + len(trivy_findings)
                + len(semgrep_findings)
            ),
            "saved_findings": (
                gitleaks_saved
                + trivy_saved
                + semgrep_saved
            )
        }

    except Exception as error:
        db.rollback()

        scan = (
            db.query(models.ScanJob)
            .filter(models.ScanJob.id == scan_job_id)
            .first()
        )

        if scan:
            scan.status = "failed"
            scan.pipeline_status = None
            scan.error_message = str(error)[:1000]
            scan.completed_at = datetime.now(timezone.utc)
            db.commit()

        raise
