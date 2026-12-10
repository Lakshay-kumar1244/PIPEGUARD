
import asyncio
import shutil
from datetime import datetime, timezone

from app.database import SessionLocal
from app import models

from app.services.scan_orchestrator import execute_gitleaks_scan
from app.services.github_clone_service import clone_github_repository
from app.services.github_encryption import encrypt_token
from app.services.github_token_service import get_valid_github_access_token


def run_scan_task(scan_job_id: int, repository_id: int):
    """
    Clone the connected GitHub repository, execute security scanners,
    and remove the temporary workspace.
    """

    db = SessionLocal()
    workspace = None

    try:
        # Step 1: Retrieve the scan job.
        scan = (
            db.query(models.ScanJob)
            .filter(models.ScanJob.id == scan_job_id)
            .first()
        )

        if not scan or scan.repository_id != repository_id:
            raise ValueError("Invalid scan job or repository")

        if scan.status != "pending":
            raise ValueError("Only pending scans can be executed")

        # Step 2: Retrieve the repository.
        repository = (
            db.query(models.Repository)
            .filter(models.Repository.id == repository_id)
            .first()
        )

        if not repository or not repository.github_connection_id:
            raise ValueError("GitHub repository connection not found")

        # Step 3: Retrieve the associated GitHub connection.
        connection = (
            db.query(models.GitHubConnection)
            .filter(
                models.GitHubConnection.id
                == repository.github_connection_id,
                models.GitHubConnection.user_id
                == repository.organization.owner_id
            )
            .first()
        )

        if not connection:
            raise ValueError("GitHub connection not found")

        # Step 4: Obtain a valid GitHub access token.
        access_token = asyncio.run(
            get_valid_github_access_token(connection, db)
        )

        encrypted_token = encrypt_token(access_token)

        # Step 5: Clone the repository.
        workspace = clone_github_repository(
            clone_url=repository.clone_url,
            encrypted_access_token=encrypted_token
        )

        # Step 6: Execute the existing scanning orchestrator.
        result = execute_gitleaks_scan(
            db=db,
            scan_job_id=scan_job_id,
            source_path=workspace
        )

        print("Background scan completed:", result)

    except Exception as error:
        db.rollback()

        # Mark the scan as failed if the orchestrator
        # did not already update its status.
        scan = (
            db.query(models.ScanJob)
            .filter(models.ScanJob.id == scan_job_id)
            .first()
        )

        if scan and scan.status not in ("completed", "failed"):
            scan.status = "failed"
            scan.pipeline_status = None
            scan.error_message = str(error)[:1000]
            scan.completed_at = datetime.now(timezone.utc)
            db.commit()

        print(
            f"Background scan {scan_job_id} failed:",
            str(error)
        )

    finally:
        # Step 7: Always delete the temporary workspace.
        if workspace:
            shutil.rmtree(workspace, ignore_errors=True)

        db.close()
