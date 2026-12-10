import os
import secrets
import hashlib

from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

from fastapi.responses import RedirectResponse
from dotenv import load_dotenv
from pathlib import Path

from fastapi import BackgroundTasks
from app.services.background_tasks import run_scan_task
from app.services.scan_orchestrator import execute_gitleaks_scan
from fastapi import Depends, status
from sqlalchemy.orm import Session

from app import models, schemas
from app.database import get_db
from app.security import hash_password
from fastapi import FastAPI, HTTPException
from app.database import check_database_connection
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from app.security import verify_password, create_access_token
from app.security import decode_access_token
from fastapi.middleware.cors import CORSMiddleware
from app.services.github_service import (
    exchange_github_code,
    get_github_user
)
from app.services.github_encryption import encrypt_token
from app.services.github_token_service import get_valid_github_access_token
from app.services.github_service import get_github_repositories
PROJECT_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = PROJECT_ROOT / "infrastructure" / ".env"

load_dotenv(ENV_FILE)
app = FastAPI(
    title="CI/CD Pipeline Exposure Management",
    description="Automated DevSecOps platform for vulnerability detection, risk assessment and security enforcement.",
    version="0.1.0"
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/token")
def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
):
    payload = decode_access_token(token)

    if payload is None:
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"}
        )

    user_id = payload.get("sub")

    if user_id is None:
        raise HTTPException(
            status_code=401,
            detail="Invalid token payload"
        )

    try:
        user_id = int(user_id)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=401,
            detail="Invalid token payload"
        )

    current_user = db.query(models.User).filter(
        models.User.id == user_id
    ).first()

    if current_user is None or not current_user.is_active:
        raise HTTPException(
            status_code=401,
            detail="User not found or inactive"
        )

    return current_user

@app.get("/github/connect")
def connect_github(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    client_id = os.getenv("GITHUB_CLIENT_ID")
    redirect_uri = os.getenv("GITHUB_REDIRECT_URI")

    if not client_id or not redirect_uri:
        raise HTTPException(
            status_code=500,
            detail="GitHub OAuth configuration is missing"
        )

    # Generate a cryptographically secure, random OAuth state.
    state = secrets.token_urlsafe(32)

    # Store only the SHA-256 hash of the state.
    state_hash = hashlib.sha256(state.encode()).hexdigest()

    oauth_state = models.GitHubOAuthState(
        user_id=current_user.id,
        state_hash=state_hash,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=10)
    )

    try:
        db.add(oauth_state)
        db.commit()
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Could not create GitHub authorization request"
        )

    # Request access to public and private repositories.
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "scope": "repo",
        "state": state,
        "allow_signup": "true"
    }

    github_url = (
        "https://github.com/login/oauth/authorize?"
        + urlencode(params)
    )

    return RedirectResponse(
        url=github_url,
        status_code=302
    )

@app.get("/github/callback")
async def github_callback(
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: Session = Depends(get_db)
):
    if not state:
        raise HTTPException(
            status_code=400,
            detail="Missing OAuth state"
        )

    # Hash the returned state and find its database record.
    state_hash = hashlib.sha256(state.encode()).hexdigest()

    oauth_state = (
        db.query(models.GitHubOAuthState)
        .filter(
            models.GitHubOAuthState.state_hash == state_hash,
            models.GitHubOAuthState.consumed_at.is_(None),
            models.GitHubOAuthState.expires_at > datetime.now(timezone.utc)
        )
        .with_for_update()
        .first()
    )

    if not oauth_state:
        raise HTTPException(
            status_code=400,
            detail="Invalid, expired, or already-used OAuth state"
        )

    # Consume the state before processing the authorization code.
    user_id = oauth_state.user_id
    oauth_state.consumed_at = datetime.now(timezone.utc)
    db.commit()

    if error:
        raise HTTPException(
            status_code=400,
            detail="GitHub authorization was denied or cancelled"
        )

    if not code:
        raise HTTPException(
            status_code=400,
            detail="Missing GitHub authorization code"
        )

    try:
        token_data = await exchange_github_code(code)

        access_token = token_data["access_token"]
        github_profile = await get_github_user(access_token)

        github_user_id = str(github_profile["id"])
        github_username = github_profile["login"]

        access_expires_at = None
        refresh_expires_at = None

        if token_data.get("expires_in"):
            access_expires_at = (
                datetime.now(timezone.utc)
                + timedelta(seconds=int(token_data["expires_in"]))
            )

        if token_data.get("refresh_token_expires_in"):
            refresh_expires_at = (
                datetime.now(timezone.utc)
                + timedelta(
                    seconds=int(token_data["refresh_token_expires_in"])
                )
            )

        encrypted_access_token = encrypt_token(access_token)

        encrypted_refresh_token = None
        if token_data.get("refresh_token"):
            encrypted_refresh_token = encrypt_token(
                token_data["refresh_token"]
            )

        connection = (
            db.query(models.GitHubConnection)
            .filter(
                models.GitHubConnection.user_id == user_id,
                models.GitHubConnection.github_user_id == github_user_id
            )
            .first()
        )

        if connection:
            connection.github_username = github_username
            connection.access_token_encrypted = encrypted_access_token
            connection.refresh_token_encrypted = encrypted_refresh_token
            connection.access_token_expires_at = access_expires_at
            connection.refresh_token_expires_at = refresh_expires_at
            connection.scopes = token_data.get("scope")
        else:
            connection = models.GitHubConnection(
                user_id=user_id,
                github_user_id=github_user_id,
                github_username=github_username,
                access_token_encrypted=encrypted_access_token,
                refresh_token_encrypted=encrypted_refresh_token,
                access_token_expires_at=access_expires_at,
                refresh_token_expires_at=refresh_expires_at,
                scopes=token_data.get("scope")
            )
            db.add(connection)

        db.commit()

        return {
            "message": "GitHub account connected successfully",
            "github_username": github_username
        }

    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=502,
            detail="GitHub connection failed. Please try again."
        )

@app.get("/github/connections")
def get_github_connections(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    connections = (
        db.query(models.GitHubConnection)
        .filter(
            models.GitHubConnection.user_id == current_user.id
        )
        .order_by(models.GitHubConnection.created_at.desc())
        .all()
    )

    return [
        {
            "id": connection.id,
            "github_username": connection.github_username,
            "github_user_id": connection.github_user_id,
            "scopes": connection.scopes,
            "created_at": connection.created_at
        }
        for connection in connections
    ]

@app.get("/github/connections/{connection_id}/repositories")
async def list_github_repositories(
    connection_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    connection = (
        db.query(models.GitHubConnection)
        .filter(
            models.GitHubConnection.id == connection_id,
            models.GitHubConnection.user_id == current_user.id
        )
        .first()
    )

    if not connection:
        raise HTTPException(
            status_code=404,
            detail="GitHub connection not found"
        )

    try:
        access_token = await get_valid_github_access_token(
            connection,
            db
        )

        repositories = await get_github_repositories(access_token)

        return [
            {
                "github_repo_id": repo["id"],
                "name": repo["name"],
                "full_name": repo["full_name"],
                "description": repo.get("description"),
                "private": repo["private"],
                "html_url": repo["html_url"],
                "clone_url": repo["clone_url"],
                "default_branch": repo["default_branch"],
                "updated_at": repo["updated_at"]
            }
            for repo in repositories
        ]

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=502,
            detail="Unable to retrieve GitHub repositories"
        )

@app.post(
    "/organizations/{organization_id}/github-repositories/{connection_id}/{github_repo_id}/import"
)
async def import_github_repository(
    organization_id: int,
    connection_id: int,
    github_repo_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # 1. Verify organization ownership.
    organization = (
        db.query(models.Organization)
        .filter(
            models.Organization.id == organization_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not organization:
        raise HTTPException(
            status_code=404,
            detail="Organization not found"
        )

    # 2. Verify GitHub connection ownership.
    connection = (
        db.query(models.GitHubConnection)
        .filter(
            models.GitHubConnection.id == connection_id,
            models.GitHubConnection.user_id == current_user.id
        )
        .first()
    )

    if not connection:
        raise HTTPException(
            status_code=404,
            detail="GitHub connection not found"
        )

    try:
        # 3. Get a valid GitHub access token.
        access_token = await get_valid_github_access_token(
            connection,
            db
        )

        # 4. Fetch the selected repository from GitHub.
        import httpx

        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.get(
                f"https://api.github.com/repositories/{github_repo_id}",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Accept": "application/vnd.github+json",
                    "X-GitHub-Api-Version": "2022-11-28"
                }
            )

            if response.status_code == 404:
                raise HTTPException(
                    status_code=404,
                    detail="GitHub repository not found or inaccessible"
                )

            response.raise_for_status()
            github_repo = response.json()

        # 5. Prevent duplicate imports.
        existing_repository = (
            db.query(models.Repository)
            .filter(
                models.Repository.organization_id == organization_id,
                models.Repository.full_name == github_repo["full_name"],
                models.Repository.provider == "github"
            )
            .first()
        )

        if existing_repository:
            raise HTTPException(
                status_code=409,
                detail="Repository already imported into this organization"
            )

        # 6. Save repository metadata.
        new_repository = models.Repository(
            organization_id=organization_id,
            github_connection_id=connection.id,
            name=github_repo["name"],
            full_name=github_repo["full_name"],
            provider="github",
            clone_url=github_repo["clone_url"],
            default_branch=github_repo["default_branch"]
        )

        db.add(new_repository)
        db.commit()
        db.refresh(new_repository)

        return {
            "message": "GitHub repository imported successfully",
            "repository_id": new_repository.id,
            "name": new_repository.name,
            "full_name": new_repository.full_name,
            "organization_id": organization_id
        }

    except HTTPException:
        raise

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=502,
            detail="Unable to import GitHub repository"
        )

@app.get("/")
def home():
    return {
        "message": "Welcome to CI/CD Pipeline Exposure Management API",
        "status": "running"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "application": "CI/CD Pipeline Exposure Management",
        "version": "0.1.0"
    }


@app.get("/health/db")
def database_health():
    try:
        check_database_connection()

        return {
            "status": "connected",
            "database": "PostgreSQL",
            "message": "Database connection successful"
        }

    except Exception:
        raise HTTPException(
            status_code=503,
            detail="Database connection failed"
        )
@app.post(
    "/auth/register",
    response_model=schemas.UserResponse,
    status_code=status.HTTP_201_CREATED
)
def register_user(
    user: schemas.UserCreate,
    db: Session = Depends(get_db)
):
    # Check whether the email already exists
    existing_user = db.query(models.User).filter(
        models.User.email == user.email
    ).first()

    if existing_user:
        raise HTTPException(
            status_code=409,
            detail="Email is already registered"
        )

    # Hash the password
    hashed_password = hash_password(user.password)

    # Create a new user
    new_user = models.User(
        full_name=user.full_name,
        email=user.email,
        hashed_password=hashed_password,
        is_active=True
    )

    # Save user in PostgreSQL
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return new_user
@app.post("/auth/login")
def login_user(
    user: schemas.UserLogin,
    db: Session = Depends(get_db)
):
    # Find user by email
    existing_user = db.query(models.User).filter(
        models.User.email == user.email
    ).first()

    # Check whether user exists
    if not existing_user:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Verify password
    if not verify_password(
        user.password,
        existing_user.hashed_password
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Check account status
    if not existing_user.is_active:
        raise HTTPException(
            status_code=403,
            detail="Account is inactive"
        )

    # Generate JWT token
    access_token = create_access_token(
        data={"sub": str(existing_user.id)}
    )

    return {
        "access_token": access_token,
        "token_type": "bearer"
    }

@app.post("/auth/token")
def swagger_login(
    form_data: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db)
):
    # Find user by email (username field accepts email)
    existing_user = db.query(models.User).filter(
        models.User.email == form_data.username
    ).first()

    if not existing_user:
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Verify password
    if not verify_password(
        form_data.password,
        existing_user.hashed_password
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password"
        )

    # Check account status
    if not existing_user.is_active:
        raise HTTPException(
            status_code=403,
            detail="Account is inactive"
        )

    # Generate JWT token
    access_token = create_access_token(
        data={"sub": str(existing_user.id)}
    )

    return {
        "access_token": access_token,
        "token_type": "bearer"
    }

@app.get("/auth/me", response_model=schemas.UserResponse)
def get_my_profile(
    current_user: models.User = Depends(get_current_user)
):
    return current_user



@app.post(
    "/organizations",
    response_model=schemas.OrganizationResponse,
    status_code=status.HTTP_201_CREATED
)
def create_organization(
    organization: schemas.OrganizationCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    new_organization = models.Organization(
        name=organization.name,
        owner_id=current_user.id
    )

    db.add(new_organization)
    db.commit()
    db.refresh(new_organization)

    return new_organization


@app.get(
    "/organizations",
    response_model=list[schemas.OrganizationResponse],
    status_code=status.HTTP_200_OK
)
def get_organizations(
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    organizations = (
        db.query(models.Organization)
        .filter(models.Organization.owner_id == current_user.id)
        .all()
    )

    return organizations


@app.post(
    "/organizations/{organization_id}/repositories",
    response_model=schemas.RepositoryResponse,
    status_code=status.HTTP_201_CREATED
)
def create_repository(
    organization_id: int,
    repository: schemas.RepositoryCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Check whether the organization belongs to the logged-in user
    organization = (
        db.query(models.Organization)
        .filter(
            models.Organization.id == organization_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found or access denied"
        )

    # Create repository with risk profile
    new_repository = models.Repository(
        organization_id=organization.id,
        name=repository.name,
        full_name=repository.full_name,
        provider=repository.provider,
        clone_url=repository.clone_url,
        default_branch=repository.default_branch,
        asset_criticality_score=repository.asset_criticality_score,
        exposure_score=repository.exposure_score
    )

    db.add(new_repository)
    db.commit()
    db.refresh(new_repository)

    return new_repository


@app.get(
    "/organizations/{organization_id}/repositories",
    response_model=list[schemas.RepositoryResponse],
    status_code=status.HTTP_200_OK
)
def get_repositories(
    organization_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify organization ownership
    organization = (
        db.query(models.Organization)
        .filter(
            models.Organization.id == organization_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found or access denied"
        )

    # Retrieve repositories belonging to this organization
    repositories = (
        db.query(models.Repository)
        .filter(
            models.Repository.organization_id == organization_id
        )
        .all()
    )

    return repositories


@app.post(
    "/repositories/{repository_id}/scans",
    response_model=schemas.ScanJobResponse,
    status_code=status.HTTP_201_CREATED
)
def create_scan_job(
    repository_id: int,
    scan: schemas.ScanJobCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify that the repository belongs to an organization
    # owned by the logged-in user
    repository = (
        db.query(models.Repository)
        .join(models.Organization)
        .filter(
            models.Repository.id == repository_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not repository:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found or access denied"
        )

    # Create a new scan job
    new_scan = models.ScanJob(
        repository_id=repository.id,
        triggered_by_user_id=current_user.id,
        scan_type=scan.scan_type,
        status="pending"
    )

    db.add(new_scan)
    db.commit()
    db.refresh(new_scan)

    return new_scan


@app.get(
    "/repositories/{repository_id}/scans",
    response_model=list[schemas.ScanJobResponse],
    status_code=status.HTTP_200_OK
)
def get_scan_history(
    repository_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify repository ownership
    repository = (
        db.query(models.Repository)
        .join(models.Organization)
        .filter(
            models.Repository.id == repository_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not repository:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found or access denied"
        )

    # Retrieve scan history
    scan_jobs = (
        db.query(models.ScanJob)
        .filter(models.ScanJob.repository_id == repository_id)
        .order_by(models.ScanJob.created_at.desc())
        .all()
    )

    return scan_jobs


from datetime import datetime, timezone


@app.patch(
    "/scans/{scan_id}/status",
    response_model=schemas.ScanJobResponse,
    status_code=status.HTTP_200_OK
)
def update_scan_status(
    scan_id: int,
    status_update: schemas.ScanJobStatusUpdate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Find scan job and verify repository ownership
    scan = (
        db.query(models.ScanJob)
        .join(models.Repository)
        .join(models.Organization)
        .filter(
            models.ScanJob.id == scan_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not scan:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scan job not found or access denied"
        )

    # Define valid status transitions
    allowed_transitions = {
        "pending": ["running"],
        "running": ["completed", "failed"],
        "completed": [],
        "failed": []
    }

    if status_update.status not in allowed_transitions.get(scan.status, []):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid status transition: {scan.status} to {status_update.status}"
        )

    # Update timestamps
    current_time = datetime.now(timezone.utc)

    if status_update.status == "running":
        scan.started_at = current_time

    if status_update.status in ["completed", "failed"]:
        scan.completed_at = current_time

    # Update status in database
    scan.status = status_update.status

    db.commit()
    db.refresh(scan)

    return scan

@app.get(
    "/scans/{scan_id}/vulnerabilities",
    response_model=list[schemas.VulnerabilityResponse]
)
def get_scan_vulnerabilities(
    scan_id: int,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    scan = (
        db.query(models.ScanJob)
        .join(models.Repository)
        .join(models.Organization)
        .filter(
            models.ScanJob.id == scan_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not scan:
        raise HTTPException(
            status_code=404,
            detail="Scan not found"
        )

    vulnerabilities = (
        db.query(models.Vulnerability)
        .filter(models.Vulnerability.scan_job_id == scan_id)
        .order_by(models.Vulnerability.id.desc())
        .all()
    )

    return vulnerabilities




@app.post("/repositories/{repository_id}/scans/{scan_id}/execute")
def execute_repository_scan(
    repository_id: int,
    scan_id: int,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user)
):
    # Verify repository ownership.
    repository = (
        db.query(models.Repository)
        .join(models.Organization)
        .filter(
            models.Repository.id == repository_id,
            models.Organization.owner_id == current_user.id
        )
        .first()
    )

    if not repository:
        raise HTTPException(
            status_code=404,
            detail="Repository not found"
        )

    if repository.provider != "github":
        raise HTTPException(
            status_code=400,
            detail="This endpoint supports GitHub repositories only"
        )

    if not repository.github_connection_id:
        raise HTTPException(
            status_code=400,
            detail="GitHub connection is not linked to this repository"
        )

    # Verify scan belongs to this repository.
    scan = (
        db.query(models.ScanJob)
        .filter(
            models.ScanJob.id == scan_id,
            models.ScanJob.repository_id == repository_id
        )
        .first()
    )

    if not scan:
        raise HTTPException(
            status_code=404,
            detail="Scan job not found"
        )

    if scan.status != "pending":
        raise HTTPException(
            status_code=400,
            detail="Only pending scans can be executed"
        )

    # Schedule GitHub cloning and scanning.
    background_tasks.add_task(
        run_scan_task,
        scan_job_id=scan_id,
        repository_id=repository_id
    )

    return {
        "scan_job_id": scan_id,
        "repository_id": repository_id,
        "status": "queued",
        "message": "GitHub repository scan has been scheduled"
    }
