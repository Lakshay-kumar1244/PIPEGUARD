from pydantic import BaseModel, EmailStr, Field, ConfigDict


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class UserResponse(BaseModel):
    id: int
    full_name: str
    email: EmailStr
    is_active: bool

    model_config = ConfigDict(from_attributes=True)
class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)    



class OrganizationCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)


class OrganizationResponse(BaseModel):
    id: int
    name: str
    owner_id: int

    model_config = ConfigDict(from_attributes=True)



class RepositoryCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    full_name: str = Field(min_length=2, max_length=200)
    provider: str = Field(default="github", max_length=50)
    clone_url: str = Field(min_length=5, max_length=500)
    default_branch: str = Field(default="main", max_length=100)

    asset_criticality_score: float = Field(
        default=50.0,
        ge=0,
        le=100
    )
    exposure_score: float = Field(
        default=50.0,
        ge=0,
        le=100
    )


class RepositoryResponse(BaseModel):
    id: int
    organization_id: int
    name: str
    full_name: str
    provider: str
    clone_url: str
    default_branch: str
    asset_criticality_score: float
    exposure_score: float

    model_config = ConfigDict(from_attributes=True)

class ScanJobCreate(BaseModel):
    scan_type: str = Field(
        default="full",
        max_length=50
    )



class ScanJobResponse(BaseModel):
    id: int
    repository_id: int
    triggered_by_user_id: int
    scan_type: str
    status: str
    pipeline_status: str | None = None

    model_config = ConfigDict(from_attributes=True)


from typing import Literal

class ScanJobStatusUpdate(BaseModel):
    status: Literal["running", "completed", "failed"]

class VulnerabilityResponse(BaseModel):
    id: int
    scan_job_id: int
    fingerprint: str
    scanner: str
    title: str
    description: str | None
    severity: str
    cve_id: str | None
    cvss_score: float | None

    # Risk assessment fields
    risk_score: float | None
    risk_level: str | None
    exploitability_score: float | None
    asset_criticality_score: float | None
    exposure_score: float | None

    # Finding location and remediation
    file_path: str | None
    line_number: int | None
    remediation: str | None
    status: str

    model_config = ConfigDict(from_attributes=True)
