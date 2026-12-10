
from sqlalchemy import (
    Column,
    Integer,
    String,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Text,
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

    # Tokens must be encrypted before being stored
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
# 2. ORGANIZATIONS TABLE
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


# ==========================================
# 3. REPOSITORIES TABLE
# ==========================================


# ==========================================
# 3. REPOSITORIES TABLE
# ==========================================

class Repository(Base):
    __tablename__ = "repositories"

    id = Column(Integer, primary_key=True, index=True)

    organization_id = Column(
        Integer,
        ForeignKey("organizations.id"),
        nullable=False
    )
    github_connection_id = Column(
    Integer,
    ForeignKey("github_connections.id"),
    nullable=True,
    index=True
)

    name = Column(String(150), nullable=False)
    full_name = Column(String(255), nullable=False)
    provider = Column(String(50), default="github")
    clone_url = Column(String(500), nullable=True)
    default_branch = Column(String(100), default="main")

    # Repository risk profile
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

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organization = relationship(
        "Organization",
        back_populates="repositories"
    )

    scan_jobs = relationship(
        "ScanJob",
        back_populates="repository"
    )

# ==========================================
# 4. SCAN JOBS TABLE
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

    # Security policy decision: passed or blocked
    pipeline_status = Column(String(20), nullable=True)

    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    error_message = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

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
# 5. VULNERABILITIES TABLE
# ==========================================

class Vulnerability(Base):
    __tablename__ = "vulnerabilities"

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

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    scan_job = relationship(
        "ScanJob",
        back_populates="vulnerabilities"
    )
