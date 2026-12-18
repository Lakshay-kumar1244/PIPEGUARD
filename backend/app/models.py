
from sqlalchemy import (
    Column,
    Integer,
    BigInteger,
    String,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Text,
    JSON,
    UniqueConstraint
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from app.database import Base


# ==========================================
# 1. USERS TABLE
# ==========================================

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String(100), nullable=False)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    owned_organizations = relationship(
        "Organization",
        back_populates="owner",
        foreign_keys="Organization.owner_id"
    )

    scan_jobs = relationship(
        "ScanJob",
        back_populates="triggered_by"
    )

    github_connections = relationship(
        "GitHubConnection",
        back_populates="user"
    )


# ==========================================
# 2. GITHUB OAUTH CONNECTIONS
# ==========================================

class GitHubConnection(Base):
    __tablename__ = "github_connections"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False
    )

    github_user_id = Column(String(50), nullable=False)
    github_username = Column(String(100), nullable=False)

    # Tokens must be encrypted before being stored.
    access_token_encrypted = Column(Text, nullable=False)
    refresh_token_encrypted = Column(Text, nullable=True)

    access_token_expires_at = Column(
        DateTime(timezone=True),
        nullable=True
    )

    refresh_token_expires_at = Column(
        DateTime(timezone=True),
        nullable=True
    )

    scopes = Column(String(500), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    updated_at = Column(
        DateTime(timezone=True),
        onupdate=func.now()
    )

    user = relationship(
        "User",
        back_populates="github_connections"
    )


# ==========================================
# 3. GITHUB OAUTH STATES
# ==========================================

class GitHubOAuthState(Base):
    __tablename__ = "github_oauth_states"

    id = Column(Integer, primary_key=True, index=True)

    user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=False
    )

    state_hash = Column(
        String(64),
        nullable=False,
        unique=True,
        index=True
    )

    expires_at = Column(DateTime(timezone=True), nullable=False)
    consumed_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )


# ==========================================
# 4. ORGANIZATIONS TABLE
# ==========================================

class Organization(Base):
    __tablename__ = "organizations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(150), nullable=False)
    owner_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    owner = relationship(
        "User",
        back_populates="owned_organizations",
        foreign_keys=[owner_id]
    )

    repositories = relationship(
        "Repository",
        back_populates="organization"
    )

    github_app_installations = relationship(
        "GitHubAppInstallation",
        back_populates="organization"
    )


# ==========================================
# 5. GITHUB APP INSTALLATIONS
# ==========================================

class GitHubAppInstallation(Base):
    __tablename__ = "github_app_installations"

    id = Column(Integer, primary_key=True, index=True)

    installation_id = Column(
        BigInteger,
        unique=True,
        nullable=False,
        index=True
    )

    account_id = Column(BigInteger, nullable=False)
    account_login = Column(String(255), nullable=False)
    account_type = Column(String(50), nullable=False)

    organization_id = Column(
        Integer,
        ForeignKey("organizations.id"),
        nullable=True,
        index=True
    )

    status = Column(
        String(30),
        default="active",
        nullable=False
    )

    suspended_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    updated_at = Column(
        DateTime(timezone=True),
        onupdate=func.now()
    )

    organization = relationship(
        "Organization",
        back_populates="github_app_installations"
    )

    repositories = relationship(
        "Repository",
        back_populates="github_app_installation"
    )


# ==========================================
# 6. REPOSITORIES TABLE
# ==========================================

class Repository(Base):
    __tablename__ = "repositories"

    __table_args__ = (
        UniqueConstraint(
            "organization_id",
            "provider",
            "full_name",
            name="uq_repository_org_provider_full_name"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)

    organization_id = Column(
        Integer,
        ForeignKey("organizations.id"),
        nullable=False
    )

    # Existing OAuth connection.
    github_connection_id = Column(
        Integer,
        ForeignKey("github_connections.id"),
        nullable=True,
        index=True
    )

    # New GitHub App installation connection.
    github_app_installation_id = Column(
        Integer,
        ForeignKey("github_app_installations.id"),
        nullable=True,
        index=True
    )

    name = Column(String(150), nullable=False)
    full_name = Column(String(255), nullable=False)
    provider = Column(String(50), default="github")
    clone_url = Column(String(500), nullable=True)
    default_branch = Column(String(100), default="main")
    status = Column(
    String(30),
    nullable=False,
    default="active",
    server_default="active"
    )
    # Repository risk profile.
    asset_criticality_score = Column(
        Float,
        nullable=False,
        default=50.0
    )

    exposure_score = Column(
        Float,
        nullable=False,
        default=50.0
    )

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    organization = relationship(
        "Organization",
        back_populates="repositories"
    )

    github_app_installation = relationship(
        "GitHubAppInstallation",
        back_populates="repositories"
    )

    scan_jobs = relationship(
        "ScanJob",
        back_populates="repository"
    )


# ==========================================
# 7. SCAN JOBS TABLE
# ==========================================

class ScanJob(Base):
    __tablename__ = "scan_jobs"

    id = Column(Integer, primary_key=True, index=True)

    repository_id = Column(
        Integer,
        ForeignKey("repositories.id"),
        nullable=False
    )

    triggered_by_user_id = Column(
        Integer,
        ForeignKey("users.id"),
        nullable=True
    )

    scan_type = Column(String(50), default="full")
    status = Column(String(50), default="pending")

    # Security policy decision: passed or blocked.
    pipeline_status = Column(String(20), nullable=True)

    # GitHub App scan metadata.
    commit_sha = Column(String(64), nullable=True)
    trigger_event = Column(String(50), nullable=True)
    github_check_run_id = Column(BigInteger, nullable=True)

    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    error_message = Column(Text, nullable=True)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    repository = relationship(
        "Repository",
        back_populates="scan_jobs"
    )

    triggered_by = relationship(
        "User",
        back_populates="scan_jobs"
    )

    vulnerabilities = relationship(
        "Vulnerability",
        back_populates="scan_job"
    )


# ==========================================
# 8. GITHUB WEBHOOK DELIVERIES
# ==========================================

class GitHubWebhookDelivery(Base):
    __tablename__ = "github_webhook_deliveries"

    id = Column(Integer, primary_key=True, index=True)

    delivery_id = Column(
        String(100),
        unique=True,
        nullable=False,
        index=True
    )

    event_name = Column(String(100), nullable=False)
    action = Column(String(100), nullable=True)

    status = Column(
        String(30),
        default="received",
        nullable=False
    )

    received_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    processed_at = Column(DateTime(timezone=True), nullable=True)
    error_message = Column(Text, nullable=True)


# ==========================================
# 9. VULNERABILITIES TABLE
# ==========================================

class Vulnerability(Base):
    __tablename__ = "vulnerabilities"

    __table_args__ = (
        UniqueConstraint(
            "scan_job_id",
            "fingerprint",
            name="uq_vulnerability_scan_fingerprint"
        ),
    )

    id = Column(Integer, primary_key=True, index=True)

    scan_job_id = Column(
        Integer,
        ForeignKey("scan_jobs.id"),
        nullable=False
    )

    fingerprint = Column(String(255), nullable=False, index=True)
    scanner = Column(String(100), nullable=False)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)

    severity = Column(String(30), nullable=False)
    cve_id = Column(String(50), nullable=True)
    cvss_score = Column(Float, nullable=True)
    exploitability_score = Column(Float, nullable=True)
    asset_criticality_score = Column(Float, nullable=True)
    exposure_score = Column(Float, nullable=True)

    risk_score = Column(Float, nullable=True)
    risk_level = Column(String(30), nullable=True)
    file_path = Column(String(500), nullable=True)
    line_number = Column(Integer, nullable=True)

    remediation = Column(Text, nullable=True)
    status = Column(String(50), default="open")

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    scan_job = relationship(
        "ScanJob",
        back_populates="vulnerabilities"
    )


# ==========================================
# 10. SECURITY POLICIES
# ==========================================

class Policy(Base):
    __tablename__ = "policies"

    id = Column(Integer, primary_key=True, index=True)

    organization_id = Column(
        Integer,
        ForeignKey("organizations.id"),
        nullable=False,
        index=True
    )

    name = Column(String(100), nullable=False)
    description = Column(Text, nullable=True)

    rules = Column(JSON, nullable=False)

    is_active = Column(Boolean, default=True, nullable=False)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    updated_at = Column(
        DateTime(timezone=True),
        onupdate=func.now(),
        nullable=True
    )


# ==========================================
# 11. CI/CD API TOKENS
# ==========================================

class CICDToken(Base):
    __tablename__ = "cicd_tokens"

    id = Column(Integer, primary_key=True, index=True)

    organization_id = Column(
        Integer,
        ForeignKey("organizations.id"),
        nullable=False,
        index=True
    )

    name = Column(String(100), nullable=False)
    token_hash = Column(String(64), nullable=False, unique=True)
    is_active = Column(Boolean, default=True, nullable=False)

    created_at = Column(
        DateTime(timezone=True),
        server_default=func.now()
    )

    organization = relationship("Organization")
