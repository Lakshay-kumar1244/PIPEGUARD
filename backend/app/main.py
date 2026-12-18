import os
import secrets
import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode

from dotenv import load_dotenv

from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    Header,
    HTTPException,
    Request,
    status
)
from fastapi.responses import RedirectResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm

from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy.dialects.postgresql import insert as pg_insert

from app import models, schemas
from app.database import (
    get_db,
    check_database_connection,
    SessionLocal
)
from app.security import (
    hash_password,
    verify_password,
    create_access_token,
    generate_cicd_token,
    hash_cicd_token,
    decode_access_token
)

from app.services.background_tasks import run_scan_task
from app.services.scan_orchestrator import execute_gitleaks_scan
from app.services.github_service import (
    exchange_github_code,
    get_github_user,
    get_github_repositories
)
from app.services.github_encryption import encrypt_token
from app.services.github_token_service import get_valid_github_access_token

from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.util import get_remote_address
from slowapi.errors import RateLimitExceeded
from app.services.github_webhook_service import (
    verify_github_webhook_signature
)
from app.services.github_app_service import (
    get_installation_repositories
)

PROJECT_ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = PROJECT_ROOT / "infrastructure" / ".env"

load_dotenv(ENV_FILE)
app = FastAPI(
    title="CI/CD Pipeline Exposure Management",
    description="Automated DevSecOps platform for vulnerability detection, risk assessment and security enforcement.",
    version="0.1.0"
)


@app.on_event("startup")
def recover_interrupted_scans():
    db = SessionLocal()

    try:
        current_time = datetime.now(timezone.utc)

        interrupted_scans = (
            db.query(models.ScanJob)
            .filter(models.ScanJob.status == "running")
            .update(
                {
                    models.ScanJob.status: "failed",
                    models.ScanJob.pipeline_status: None,
                    models.ScanJob.error_message:
                        "Scan interrupted due to backend restart.",
                    models.ScanJob.completed_at: current_time
                },
                synchronize_session=False
            )
        )

        db.commit()

        if interrupted_scans:
            print(
                f"Recovered {interrupted_scans} interrupted scan(s)."
            )

    except Exception:
        db.rollback()
        raise

    finally:
        db.close()


limiter = Limiter(key_func=get_remote_address)

app.state.limiter = limiter
app.add_exception_handler(
    RateLimitExceeded,
    _rate_limit_exceeded_handler
)

# CORS configuration for local and production frontend
FRONTEND_URL = os.getenv("FRONTEND_URL", "").rstrip("/")

ALLOWED_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

if FRONTEND_URL:
    ALLOWED_ORIGINS.append(FRONTEND_URL)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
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


def get_current_cicd_token(
    authorization: str = Header(default=None, alias="Authorization"),
    db: Session = Depends(get_db)
):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid CI/CD authorization token"
        )

    plain_token = authorization.replace("Bearer ", "", 1).strip()

    token_hash = hash_cicd_token(plain_token)

    cicd_token = (
        db.query(models.CICDToken)
        .filter(
            models.CICDToken.token_hash == token_hash,
            models.CICDToken.is_active == True
        )
        .first()
    )

    if not cicd_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or revoked CI/CD token"
        )

    return cicd_token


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

    # Return the authorization URL to the authenticated frontend.
    return {
        "authorization_url": github_url
    }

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

        frontend_url = os.getenv(
            "FRONTEND_URL",
            "http://localhost:5173"
        ).rstrip("/")
        
        return RedirectResponse(
            url=f"{frontend_url}/integrations?github=connected"
        )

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
        try:
           db.commit()
           db.refresh(new_repository)

        except IntegrityError as error:
           db.rollback()

           constraint_name = getattr(
               getattr(error.orig, "diag", None),
               "constraint_name",
               None
           )

           if constraint_name == "uq_repository_org_provider_full_name":
               raise HTTPException(
                   status_code=409,
                   detail="Repository already imported into this organization"
               )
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
@limiter.limit("5/minute")
def login_user(
    request: Request,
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
    "/organizations/{organization_id}/policies",
    response_model=schemas.PolicyResponse,
    status_code=status.HTTP_201_CREATED
)
def create_policy(
    organization_id: int,
    policy: schemas.PolicyCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    organization = db.query(models.Organization).filter(
        models.Organization.id == organization_id,
        models.Organization.owner_id == current_user.id
    ).first()

    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found or access denied."
        )

    # Deactivate existing active policies if the new policy is active
    if policy.is_active:
        db.query(models.Policy).filter(
            models.Policy.organization_id == organization_id,
            models.Policy.is_active == True
        ).update(
            {models.Policy.is_active: False},
            synchronize_session=False
        )

    new_policy = models.Policy(
        organization_id=organization_id,
        name=policy.name,
        description=policy.description,
        rules=policy.rules,
        is_active=policy.is_active
    )

    db.add(new_policy)
    db.commit()
    db.refresh(new_policy)

    return new_policy

@app.get(
    "/organizations/{organization_id}/policies",
    response_model=list[schemas.PolicyResponse]
)
def get_organization_policies(
    organization_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    organization = db.query(models.Organization).filter(
        models.Organization.id == organization_id,
        models.Organization.owner_id == current_user.id
    ).first()

    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found or access denied."
        )

    policies = db.query(models.Policy).filter(
        models.Policy.organization_id == organization_id
    ).order_by(models.Policy.created_at.desc()).all()

    return policies


@app.post(
    "/organizations/{organization_id}/cicd-tokens",
    response_model=schemas.CICDTokenCreatedResponse,
    status_code=status.HTTP_201_CREATED
)
def create_cicd_token(
    organization_id: int,
    token_data: schemas.CICDTokenCreate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify organization ownership.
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

    # Generate the token and store only its hash.
    plain_token = generate_cicd_token()

    new_token = models.CICDToken(
        organization_id=organization_id,
        name=token_data.name,
        token_hash=hash_cicd_token(plain_token)
    )

    db.add(new_token)
    db.commit()
    db.refresh(new_token)

    # Return the plaintext token only once.
    return {
        "id": new_token.id,
        "organization_id": new_token.organization_id,
        "name": new_token.name,
        "is_active": new_token.is_active,
        "created_at": new_token.created_at,
        "token": plain_token
    }


@app.get(
    "/organizations/{organization_id}/cicd-tokens",
    response_model=list[schemas.CICDTokenResponse]
)
def get_cicd_tokens(
    organization_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify organization ownership.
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

    return (
        db.query(models.CICDToken)
        .filter(models.CICDToken.organization_id == organization_id)
        .order_by(models.CICDToken.created_at.desc())
        .all()
    )


@app.delete(
    "/organizations/{organization_id}/cicd-tokens/{token_id}",
    status_code=status.HTTP_200_OK
)
def revoke_cicd_token(
    organization_id: int,
    token_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Verify organization ownership.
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

    # Find the token belonging to this organization.
    cicd_token = (
        db.query(models.CICDToken)
        .filter(
            models.CICDToken.id == token_id,
            models.CICDToken.organization_id == organization_id
        )
        .first()
    )

    if not cicd_token:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="CI/CD token not found"
        )

    if not cicd_token.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="CI/CD token is already revoked"
        )

    cicd_token.is_active = False

    db.commit()

    return {
        "message": "CI/CD token revoked successfully",
        "token_id": token_id
    }


@app.patch(
    "/policies/{policy_id}",
    response_model=schemas.PolicyResponse
)
def update_policy(
    policy_id: int,
    policy_update: schemas.PolicyUpdate,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    existing_policy = db.query(models.Policy).join(
        models.Organization,
        models.Policy.organization_id == models.Organization.id
    ).filter(
        models.Policy.id == policy_id,
        models.Organization.owner_id == current_user.id
    ).first()

    if not existing_policy:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Policy not found or access denied."
        )

    update_data = policy_update.model_dump(exclude_unset=True)

    # Deactivate other policies when this policy is activated
    if update_data.get("is_active") is True:
        db.query(models.Policy).filter(
            models.Policy.organization_id == existing_policy.organization_id,
            models.Policy.id != existing_policy.id,
            models.Policy.is_active == True
        ).update(
            {models.Policy.is_active: False},
            synchronize_session=False
        )

    for field, value in update_data.items():
        setattr(existing_policy, field, value)

    db.commit()
    db.refresh(existing_policy)

    return existing_policy

@app.delete(
    "/policies/{policy_id}",
    status_code=status.HTTP_204_NO_CONTENT
)
def delete_policy(
    policy_id: int,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    existing_policy = db.query(models.Policy).join(
        models.Organization,
        models.Policy.organization_id == models.Organization.id
    ).filter(
        models.Policy.id == policy_id,
        models.Organization.owner_id == current_user.id
    ).first()

    if not existing_policy:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Policy not found or access denied."
        )

    db.delete(existing_policy)
    db.commit()

    return None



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
    background_tasks: BackgroundTasks,
    current_user: models.User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    # Step 1: Verify repository ownership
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

    # Step 2: Create scan job
    new_scan = models.ScanJob(
        repository_id=repository.id,
        triggered_by_user_id=current_user.id,
        scan_type=scan.scan_type,
        status="pending"
    )

    db.add(new_scan)
    db.commit()
    db.refresh(new_scan)

    # Step 3: Schedule background execution
    background_tasks.add_task(
        run_scan_task,
        new_scan.id,
        repository.id
    )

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


@app.post(
    "/cicd/repositories/{repository_id}/scans",
    response_model=schemas.ScanJobResponse,
    status_code=status.HTTP_201_CREATED
)
def trigger_cicd_scan(
    repository_id: int,
    scan_data: schemas.ScanJobCreate,
    background_tasks: BackgroundTasks,
    cicd_token: models.CICDToken = Depends(get_current_cicd_token),
    db: Session = Depends(get_db)
):
    # Verify that the repository belongs to the token's organization.
    repository = (
        db.query(models.Repository)
        .filter(
            models.Repository.id == repository_id,
            models.Repository.organization_id == cicd_token.organization_id
        )
        .first()
    )

    if not repository:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found or access denied"
        )

    if repository.provider != "github":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only GitHub repositories are supported"
        )

    if not repository.github_connection_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="GitHub connection is not linked to this repository"
        )

    # Create the scan job.
    new_scan = models.ScanJob(
        repository_id=repository.id,
        triggered_by_user_id=None,
        scan_type=scan_data.scan_type,
        status="pending"
    )

    db.add(new_scan)
    db.commit()
    db.refresh(new_scan)

    # Schedule the existing background scanning workflow.
    background_tasks.add_task(
        run_scan_task,
        new_scan.id,
        repository.id
    )

    return new_scan


@app.get(
    "/cicd/scans/{scan_id}",
    response_model=schemas.ScanJobResponse
)
def get_cicd_scan_status(
    scan_id: int,
    cicd_token: models.CICDToken = Depends(get_current_cicd_token),
    db: Session = Depends(get_db)
):
    scan = (
        db.query(models.ScanJob)
        .join(models.Repository)
        .filter(
            models.ScanJob.id == scan_id,
            models.Repository.organization_id == cicd_token.organization_id
        )
        .first()
    )

    if not scan:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scan not found or access denied"
        )

    return scan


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


async def process_github_installation_created(payload: dict, db: Session):
    """Save a GitHub App installation and synchronize its repositories."""

    installation = payload.get("installation", {})
    account = installation.get("account", {})

    installation_id = installation.get("id")
    account_id = account.get("id")
    account_login = account.get("login")
    account_type = account.get("type")

    if not all([installation_id, account_id, account_login, account_type]):
        raise ValueError("Incomplete GitHub installation information")

    # This initial mapping handles the confirmed personal-account installation.
    if account_type != "User":
        raise ValueError(
            "Organization-account installation mapping is not configured yet"
        )

    # Match the GitHub account to an existing authenticated PIPEGUARD user.
    github_connection = (
        db.query(models.GitHubConnection)
        .filter(
            models.GitHubConnection.github_user_id == str(account_id)
        )
        .first()
    )

    if not github_connection:
        raise ValueError(
            "No PIPEGUARD GitHub connection matches this GitHub account"
        )

    # Resolve the explicitly configured PIPEGUARD organization.
    organization_id = os.getenv("GITHUB_APP_DEFAULT_ORGANIZATION_ID")

    if not organization_id or not organization_id.isdigit():
        raise ValueError(
            "GITHUB_APP_DEFAULT_ORGANIZATION_ID is not configured correctly"
        )

    organization = (
        db.query(models.Organization)
        .filter(
            models.Organization.id == int(organization_id),
            models.Organization.owner_id == github_connection.user_id
        )
        .first()
    )

    if not organization:
        raise ValueError(
            "Configured PIPEGUARD organization does not belong to this user"
        )

    # Create or update the installation record.
    app_installation = (
        db.query(models.GitHubAppInstallation)
        .filter(
            models.GitHubAppInstallation.installation_id == installation_id
        )
        .first()
    )

    if app_installation:
        app_installation.account_id = account_id
        app_installation.account_login = account_login
        app_installation.account_type = account_type
        app_installation.organization_id = organization.id
        app_installation.status = "active"
        app_installation.suspended_at = None
    else:
        app_installation = models.GitHubAppInstallation(
            installation_id=installation_id,
            account_id=account_id,
            account_login=account_login,
            account_type=account_type,
            organization_id=organization.id,
            status="active"
        )
        db.add(app_installation)
        db.flush()

    # Retrieve repositories accessible to this installation.
    repositories = await get_installation_repositories(installation_id)

    imported_count = 0
    updated_count = 0

    for repo_data in repositories:
        full_name = repo_data.get("full_name")
        repo_name = repo_data.get("name")

        if not full_name or not repo_name:
            continue

        repository = (
            db.query(models.Repository)
            .filter(
                models.Repository.organization_id == organization.id,
                models.Repository.provider == "github",
                models.Repository.full_name == full_name
            )
            .first()
        )

        if repository:
            repository.name = repo_name
            repository.clone_url = repo_data.get("clone_url")
            repository.default_branch = (
                repo_data.get("default_branch") or "main"
            )
            repository.github_app_installation_id = app_installation.id
            updated_count += 1
        else:
            repository = models.Repository(
                organization_id=organization.id,
                github_app_installation_id=app_installation.id,
                name=repo_name,
                full_name=full_name,
                provider="github",
                clone_url=repo_data.get("clone_url"),
                default_branch=repo_data.get("default_branch") or "main"
            )
            db.add(repository)
            imported_count += 1

    db.commit()

    return {
        "installation_id": installation_id,
        "account": account_login,
        "organization_id": organization.id,
        "repositories_found": len(repositories),
        "repositories_imported": imported_count,
        "repositories_updated": updated_count
    }



def process_github_repository_event(
    payload: dict,
    action: str,
    db: Session
):
    """Synchronize repository changes received from GitHub."""

    repository_data = payload.get("repository", {})
    installation_data = payload.get("installation", {})

    installation_id = installation_data.get("id")
    full_name = repository_data.get("full_name")
    repo_name = repository_data.get("name")

    if not installation_id:
        raise ValueError("Missing GitHub installation ID")

    if not full_name or not repo_name:
        raise ValueError("Incomplete GitHub repository information")

    app_installation = (
        db.query(models.GitHubAppInstallation)
        .filter(
            models.GitHubAppInstallation.installation_id == installation_id,
            models.GitHubAppInstallation.status == "active"
        )
        .first()
    )

    if not app_installation:
        raise ValueError("Active GitHub App installation not found")

    # Find the repository within the mapped PIPEGUARD organization.
    repository = (
        db.query(models.Repository)
        .filter(
            models.Repository.organization_id == app_installation.organization_id,
            models.Repository.provider == "github",
            models.Repository.full_name == full_name
        )
        .first()
    )

    if action == "deleted":

        if repository:
            repository.status = "deleted"

    elif action in [
        "created",
        "renamed",
        "edited",
        "archived",
        "unarchived"
    ]:

        # Find the previous record when a repository is renamed.
        if action == "renamed":

            previous_name = (
                payload.get("changes", {})
                .get("repository", {})
                .get("name", {})
                .get("from")
            )

            if previous_name:
                owner_login = repository_data.get(
                    "owner", {}
                ).get("login")

                if owner_login:
                    old_full_name = f"{owner_login}/{previous_name}"

                    old_repository = (
                        db.query(models.Repository)
                        .filter(
                            models.Repository.organization_id == app_installation.organization_id,
                            models.Repository.provider == "github",
                            models.Repository.full_name == old_full_name
                        )
                        .first()
                    )

                    if old_repository:
                        repository = old_repository

        if repository:

            repository.name = repo_name
            repository.full_name = full_name
            repository.clone_url = repository_data.get("clone_url")
            repository.default_branch = (
                repository_data.get("default_branch") or "main"
            )
            repository.github_app_installation_id = app_installation.id

            repository.status = (
                "archived"
                if repository_data.get("archived", False)
                else "active"
            )

        elif action in ["created", "unarchived"]:

            repository = models.Repository(
                organization_id=app_installation.organization_id,
                github_app_installation_id=app_installation.id,
                name=repo_name,
                full_name=full_name,
                provider="github",
                clone_url=repository_data.get("clone_url"),
                default_branch=repository_data.get("default_branch") or "main",
                status=(
                    "archived"
                    if repository_data.get("archived", False)
                    else "active"
                )
            )

            db.add(repository)

    else:
        raise ValueError(
            f"Unsupported repository event action: {action}"
        )

    db.commit()

    return {
        "action": action,
        "repository": full_name,
        "status": repository.status if repository else None,
        "synchronized": True
    }


def process_github_scan_event(
    payload: dict,
    event_type: str,
    db: Session,
    background_tasks: BackgroundTasks
):
    """Create and schedule a scan for GitHub push or pull request events."""

    repository_data = payload.get("repository", {})
    installation_data = payload.get("installation", {})

    installation_id = installation_data.get("id")
    full_name = repository_data.get("full_name")

    if not installation_id:
        raise ValueError("Missing GitHub installation ID")

    if not full_name:
        raise ValueError("Missing GitHub repository information")

    # Only process supported GitHub event types.
    if event_type == "push":

        # Ignore deleted branches and empty push events.
        if payload.get("deleted", False):
            return {
                "event": event_type,
                "repository": full_name,
                "message": "Deleted branch push ignored"
            }

        commit_sha = payload.get("after")

        if not commit_sha or set(commit_sha) == {"0"}:
            return {
                "event": event_type,
                "repository": full_name,
                "message": "No valid commit to scan"
            }

    elif event_type == "pull_request":

        action = payload.get("action")

        if action not in ["opened", "synchronize", "reopened"]:
            return {
                "event": event_type,
                "action": action,
                "repository": full_name,
                "message": "Pull request action does not require a scan"
            }

        commit_sha = (
            payload.get("pull_request", {})
            .get("head", {})
            .get("sha")
        )

        if not commit_sha:
            raise ValueError("Missing pull request head commit SHA")

    else:
        raise ValueError(
            f"Unsupported GitHub scan event: {event_type}"
        )

    # Find the active GitHub App installation.
    app_installation = (
        db.query(models.GitHubAppInstallation)
        .filter(
            models.GitHubAppInstallation.installation_id == installation_id,
            models.GitHubAppInstallation.status == "active"
        )
        .first()
    )

    if not app_installation:
        raise ValueError("Active GitHub App installation not found")

    # Find the repository linked to this installation.
    repository = (
        db.query(models.Repository)
        .filter(
            models.Repository.organization_id == app_installation.organization_id,
            models.Repository.provider == "github",
            models.Repository.full_name == full_name,
            models.Repository.github_app_installation_id == app_installation.id
        )
        .first()
    )

    if not repository:
        raise ValueError(
            f"Repository {full_name} is not linked to this installation"
        )

    if repository.status != "active":
        return {
            "event": event_type,
            "repository": full_name,
            "message": "Inactive repository scan ignored"
        }

    # Create the scan job.
    new_scan = models.ScanJob(
        repository_id=repository.id,
        triggered_by_user_id=None,
        scan_type="full",
        status="pending",
        commit_sha=commit_sha,
        trigger_event=event_type
    )

    db.add(new_scan)
    db.commit()
    db.refresh(new_scan)

    # Schedule the existing dual-authentication scan workflow.
    background_tasks.add_task(
        run_scan_task,
        new_scan.id,
        repository.id
    )

    return {
        "event": event_type,
        "repository": full_name,
        "scan_job_id": new_scan.id,
        "commit_sha": commit_sha,
        "status": "pending",
        "message": "GitHub App scan scheduled successfully"
    }

def process_github_installation_lifecycle(
    payload: dict,
    action: str,
    db: Session
):
    """Update the status of an existing GitHub App installation."""

    installation = payload.get("installation", {})
    installation_id = installation.get("id")

    if not installation_id:
        raise ValueError("Missing GitHub installation ID")

    app_installation = (
        db.query(models.GitHubAppInstallation)
        .filter(
            models.GitHubAppInstallation.installation_id == installation_id
        )
        .first()
    )

    if not app_installation:
        raise ValueError(
            "GitHub App installation was not found in PIPEGUARD"
        )

    if action == "suspend":
        app_installation.status = "suspended"
        app_installation.suspended_at = datetime.now(timezone.utc)

    elif action == "unsuspend":
        app_installation.status = "active"
        app_installation.suspended_at = None

    elif action == "deleted":
        app_installation.status = "deleted"
        app_installation.suspended_at = None

    else:
        raise ValueError(
            f"Unsupported installation lifecycle action: {action}"
        )

    db.commit()

    return {
        "installation_id": installation_id,
        "action": action,
        "status": app_installation.status
    }


@app.post("/github/webhook", status_code=202, tags=["GitHub Webhooks"])
async def github_webhook(
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    x_github_delivery: str | None = Header(
        default=None,
        alias="X-GitHub-Delivery"
    ),
    x_github_event: str | None = Header(
        default=None,
        alias="X-GitHub-Event"
    ),
    x_hub_signature_256: str | None = Header(
        default=None,
        alias="X-Hub-Signature-256"
    )
):
    """
    Receive GitHub webhook events, verify their signatures,
    and record deliveries without processing duplicates.
    """

    # 1. Validate required GitHub headers.
    if not x_github_delivery or not x_github_event:
        raise HTTPException(
            status_code=400,
            detail="Missing GitHub delivery headers"
        )

    if not x_hub_signature_256:
        raise HTTPException(
            status_code=401,
            detail="Missing GitHub webhook signature"
        )

    # 2. Read the raw request body.
    payload = await request.body()

    # 3. Verify the HMAC signature.
    try:
        signature_valid = verify_github_webhook_signature(
            payload,
            x_hub_signature_256
        )
    except RuntimeError:
        raise HTTPException(
            status_code=503,
            detail="GitHub webhook secret is not configured"
        )

    if not signature_valid:
        raise HTTPException(
            status_code=401,
            detail="Invalid GitHub webhook signature"
        )

    # 4. Parse the authenticated JSON payload.
    try:
        webhook_data = json.loads(payload)
    except (ValueError, UnicodeDecodeError):
        raise HTTPException(
            status_code=400,
            detail="Invalid webhook JSON payload"
        )

    if not isinstance(webhook_data, dict):
        raise HTTPException(
            status_code=400,
            detail="Webhook payload must be a JSON object"
        )

    action = webhook_data.get("action")


    # 5. Insert the delivery or retrieve an existing delivery.
    statement = (
        pg_insert(models.GitHubWebhookDelivery)
        .values(
            delivery_id=x_github_delivery,
            event_name=x_github_event,
            action=action,
            status="received"
        )
        .on_conflict_do_nothing(
            index_elements=["delivery_id"]
        )
        .returning(models.GitHubWebhookDelivery.id)
    )

    try:
        result = db.execute(statement)
        inserted_id = result.scalar_one_or_none()
        db.commit()

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to record GitHub webhook delivery"
        )

    # 6. Retrieve the delivery, including previously received deliveries.
    delivery = (
        db.query(models.GitHubWebhookDelivery)
        .filter(
            models.GitHubWebhookDelivery.delivery_id == x_github_delivery
        )
        .first()
    )

    if not delivery:
        raise HTTPException(
            status_code=500,
            detail="Unable to retrieve GitHub webhook delivery"
        )

    # 7. Skip deliveries that have already completed.
    if delivery.status == "processed":
        return {
            "message": "Webhook delivery already processed",
            "delivery_id": x_github_delivery,
            "duplicate": True
        }

    # Avoid processing the same delivery concurrently.
    if delivery.status == "processing":
        return {
            "message": "Webhook delivery is already being processed",
            "delivery_id": x_github_delivery,
            "duplicate": True
        }

    # 8. Mark the delivery as processing.
    delivery.status = "processing"

    try:
        db.commit()

    except Exception:
        db.rollback()
        raise HTTPException(
            status_code=500,
            detail="Unable to update webhook delivery status"
        )

    # 9. Process the supported GitHub event.
    try:
        processing_result = None

        if x_github_event == "installation":

            if action == "created":
                processing_result = await process_github_installation_created(
                    webhook_data,
                    db
                )

            elif action in ["suspend", "unsuspend", "deleted"]:
                processing_result = process_github_installation_lifecycle(
                    webhook_data,
                    action,
                    db
                )
        elif x_github_event == "repository":
            processing_result = process_github_repository_event(
                webhook_data,
                action,
                db
            )

        elif x_github_event in ["push", "pull_request"]:
            processing_result = process_github_scan_event(
                webhook_data,
                x_github_event,
                db,
                background_tasks
            )
        # Other events are currently recorded but not processed.
        delivery = (
            db.query(models.GitHubWebhookDelivery)
            .filter(
                models.GitHubWebhookDelivery.delivery_id
                == x_github_delivery
            )
            .first()
        )

        delivery.status = "processed"
        delivery.processed_at = datetime.now(timezone.utc)
        delivery.error_message = None

        db.commit()

    except Exception as exc:
        db.rollback()

        # Mark the delivery as failed so a GitHub redelivery can retry it.
        delivery = (
            db.query(models.GitHubWebhookDelivery)
            .filter(
                models.GitHubWebhookDelivery.delivery_id
                == x_github_delivery
            )
            .first()
        )

        if delivery:
            delivery.status = "failed"
            delivery.error_message = str(exc)[:1000]

            try:
                db.commit()
            except Exception:
                db.rollback()

        raise HTTPException(
            status_code=500,
            detail="GitHub webhook event processing failed"
        )

    # 10. Return the processing result.
    return {
        "message": "GitHub webhook processed successfully",
        "delivery_id": x_github_delivery,
        "event": x_github_event,
        "action": action,
        "duplicate": inserted_id is None,
        "processing_result": processing_result
    }
