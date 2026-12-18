
import asyncio
import shutil
from datetime import datetime, timezone

from sqlalchemy import update

from app.database import SessionLocal
from app import models

from app.services.scan_orchestrator import execute_gitleaks_scan
from app.services.github_clone_service import clone_github_repository
from app.services.github_encryption import encrypt_token
from app.services.github_token_service import get_valid_github_access_token

from app.services.github_app_service import (
    get_installation_access_token,
    create_github_check_run,
    update_github_check_run
)
def run_scan_task(scan_job_id: int, repository_id: int):
    """
    Clone the connected GitHub repository using OAuth or GitHub App
    authentication, execute security scanners, and clean up.
    """

    db = SessionLocal()
    workspace = None
    scan_claimed = False
    check_run_id = None
    check_installation_id = None
    try:
        # Step 1: Retrieve the scan job.
        scan = (
            db.query(models.ScanJob)
            .filter(models.ScanJob.id == scan_job_id)
            .first()
        )

        if not scan or scan.repository_id != repository_id:
            raise ValueError("Invalid scan job or repository")

        # Step 2: Atomically claim the pending scan.
        claim_result = db.execute(
            update(models.ScanJob)
            .where(
                models.ScanJob.id == scan_job_id,
                models.ScanJob.repository_id == repository_id,
                models.ScanJob.status == "pending"
            )
            .values(
                status="running",
                started_at=datetime.now(timezone.utc)
            )
        )

        db.commit()

        if claim_result.rowcount != 1:
            print(
                f"Background scan {scan_job_id} skipped: "
                "another task has already claimed it "
                "or it is no longer pending."
            )
            return

        scan_claimed = True

        # Step 3: Retrieve the repository.
        repository = (
            db.query(models.Repository)
            .filter(
                models.Repository.id == repository_id
            )
            .first()
        )

        if not repository:
            raise ValueError("Repository not found")

        if repository.status != "active":
            raise ValueError(
                f"Cannot scan a repository with status: {repository.status}"
            )

        # Step 4: Select GitHub authentication method.
        encrypted_token = None
        installation_token = None

        if repository.github_app_installation_id:

            # GitHub App authentication.
            app_installation = (
                db.query(models.GitHubAppInstallation)
                .filter(
                    models.GitHubAppInstallation.id
                    == repository.github_app_installation_id,
                    models.GitHubAppInstallation.status == "active"
                )
                .first()
            )

            if not app_installation:
                raise ValueError(
                    "Active GitHub App installation not found"
                )

            installation_token_response = asyncio.run(
                get_installation_access_token(
                    app_installation.installation_id
                )
            )

            installation_token = installation_token_response.get("token")

            if not installation_token:
                raise ValueError(
                    "Unable to obtain GitHub App installation token"
                )
            # Create GitHub Check Run for this commit.
            if scan.commit_sha:
                try:
                    check_installation_id = app_installation.installation_id

                    check_run = asyncio.run(
                        create_github_check_run(
                            installation_id=check_installation_id,
                            repository_full_name=repository.full_name,
                            commit_sha=scan.commit_sha
                        )
                    )

                    check_run_id = check_run.get("id")

                    print(
                        f"GitHub Check Run created: {check_run_id}"
                    )

                except Exception as check_error:
                    print(
                        "GitHub Check Run creation failed:",
                        str(check_error)
                    )



            print(
                     f"GitHub App authentication selected for repository "
                     f"{repository.id} using installation {app_installation.installation_id}"
                 )
        elif repository.github_connection_id:

            # Existing GitHub OAuth authentication.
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

            access_token = asyncio.run(
                get_valid_github_access_token(connection, db)
            )

            encrypted_token = encrypt_token(access_token)

        else:
            raise ValueError(
                "No valid GitHub authentication connection found"
            )

        # Step 5: Clone the repository.
        workspace = clone_github_repository(
            clone_url=repository.clone_url,
            encrypted_access_token=encrypted_token,
            installation_access_token=installation_token,
            commit_sha=scan.commit_sha
        )

        # Step 6: Execute existing security scanning orchestrator.
        result = execute_gitleaks_scan(
            db=db,
            scan_job_id=scan_job_id,
            source_path=workspace
        )

        print("Background scan completed:", result)

        # Complete GitHub Check Run with scan results.
        if check_run_id and check_installation_id:
            try:
                pipeline_status = result.get("pipeline_status", "failed")
                conclusion = (
                    "success" if pipeline_status == "passed"
                    else "failure"
                )

                total_findings = result.get("total_findings", 0)
                saved_findings = result.get("saved_findings", 0)

                summary = (
                    f"**Pipeline Status:** {pipeline_status}\n\n"
                    f"**Total Findings:** {total_findings}\n\n"
                    f"**Saved Findings:** {saved_findings}"
                )

                asyncio.run(
                    update_github_check_run(
                        installation_id=check_installation_id,
                        repository_full_name=repository.full_name,
                        check_run_id=check_run_id,
                        conclusion=conclusion,
                        title=f"PIPEGUARD Scan: {pipeline_status.upper()}",
                        summary=summary
                    )
                )

                print("GitHub Check Run updated successfully.")

            except Exception as check_error:
                print(
                    "GitHub Check Run update failed:",
                    str(check_error)
                )



    except Exception as error:
        db.rollback()

        # Only the task that successfully claimed the scan
        # is allowed to mark it as failed.
        if scan_claimed:
            scan = (
                db.query(models.ScanJob)
                .filter(
                    models.ScanJob.id == scan_job_id
                )
                .first()
            )

            if scan and scan.status not in ("completed", "failed"):
                scan.status = "failed"
                scan.pipeline_status = None
                scan.error_message = str(error)[:1000]
                scan.completed_at = datetime.now(timezone.utc)
                db.commit()

        # Mark GitHub Check Run as failed.
        if check_run_id and check_installation_id:
            try:
                asyncio.run(
                    update_github_check_run(
                        installation_id=check_installation_id,
                        repository_full_name=repository.full_name,
                        check_run_id=check_run_id,
                        conclusion="failure",
                        title="PIPEGUARD Scan: FAILED",
                        summary=f"Security scan failed.\n\nError: {str(error)[:500]}"
                    )
                )

                print("GitHub Check Run marked as failed.")

            except Exception as check_error:
                print(
                    "GitHub Check Run failure update failed:",
                    str(check_error)
                )


        print(
            f"Background scan {scan_job_id} failed:",
            str(error)
        )

    finally:
        # Step 7: Always clean up the temporary workspace.
        if workspace:
            shutil.rmtree(workspace, ignore_errors=True)

        db.close()
