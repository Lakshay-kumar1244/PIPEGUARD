
import api from "./api";

// ================= ORGANIZATION =================

export interface Organization {
  id: number;
  name: string;
  owner_id: number;
}
export interface UserProfile {
  id: number;
  full_name: string;
  email: string;
  is_active: boolean;
}

export interface OrganizationCreate {
  name: string;
}

// ================= CI/CD TOKENS =================

export interface CICDToken {
  id: number;
  organization_id: number;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface CICDTokenCreate {
  name: string;
}

export interface CICDTokenCreateResponse extends CICDToken {
  token: string;
}

export interface CICDTokenRevokeResponse {
  message: string;
  token_id: number;
}

// ================= REPOSITORY =================

export interface Repository {
  id: number;
  organization_id: number;
  name: string;
  full_name: string;
  provider: string;
  clone_url: string;
  default_branch: string;
  asset_criticality_score: number;
  exposure_score: number;
}

// ================= SCANS =================

export interface Scan {
  id: number;
  repository_id: number;
  triggered_by_user_id: number | null;
  scan_type: string;
  status: string;
  pipeline_status: string | null;
  created_at: string;
}

export interface CreateScanResponse {
  id: number;
  repository_id: number;
  triggered_by_user_id: number;
  scan_type: string;
  status: string;
}

export interface ExecuteScanResponse {
  scan_job_id: number;
  status: string;
  message: string;
}

// ================= VULNERABILITIES =================

export interface Vulnerability {
  id: number;
  scan_job_id: number;
  fingerprint: string;
  scanner: string;
  title: string;
  description: string | null;
  severity: string;
  cve_id: string | null;
  cvss_score: number | null;

  // Risk assessment
  risk_score: number | null;
  risk_level: string | null;
  exploitability_score: number | null;
  asset_criticality_score: number | null;
  exposure_score: number | null;

  // Finding details
  file_path: string | null;
  line_number: number | null;
  remediation: string | null;
  status: string;
}

// ================= GITHUB =================

export interface GitHubConnection {
  id: number;
  github_username: string;
  github_user_id: string;
  scopes: string;
  created_at: string;
}

export interface GitHubRepository {
  github_repo_id: number;
  name: string;
  full_name: string;
  description: string | null;
  private: boolean;
  html_url: string;
  clone_url: string;
  default_branch: string;
  updated_at: string;
}

export interface ImportRepositoryResponse {
  message: string;
  repository_id: number;
  name: string;
  full_name: string;
  organization_id: number;
}

// ================= SECURITY POLICIES =================

export interface Policy {
  id: number;
  organization_id: number;
  name: string;
  description: string | null;
  rules: Record<string, string>;
  is_active: boolean;
  created_at: string;
  updated_at: string | null;
}

export interface PolicyCreate {
  name: string;
  description?: string | null;
  rules: Record<string, string>;
  is_active: boolean;
}

export interface PolicyUpdate {
  name?: string;
  description?: string | null;
  rules?: Record<string, string>;
  is_active?: boolean;
}

// ================= DASHBOARD SERVICE =================

export const dashboardService = {
  // Organizations
  async getOrganizations() {
    const response = await api.get<Organization[]>("/organizations");
    return response.data;
  },
  async getMyProfile() {
  const response = await api.get<UserProfile>("/auth/me");
  return response.data;
  },

  async createOrganization(organization: OrganizationCreate) {
    const response = await api.post<Organization>(
      "/organizations",
      organization
    );
    return response.data;
  },
    // CI/CD Token Management
  async getCICDTokens(organizationId: number) {
    const response = await api.get<CICDToken[]>(
      `/organizations/${organizationId}/cicd-tokens`
    );
    return response.data;
  },

  async createCICDToken(
    organizationId: number,
    token: CICDTokenCreate
  ) {
    const response = await api.post<CICDTokenCreateResponse>(
      `/organizations/${organizationId}/cicd-tokens`,
      token
    );
    return response.data;
  },

  async revokeCICDToken(organizationId: number, tokenId: number) {
    const response = await api.delete<CICDTokenRevokeResponse>(
      `/organizations/${organizationId}/cicd-tokens/${tokenId}`
    );
    return response.data;
  },


  // Repositories
  async getRepositories(organizationId: number) {
    const response = await api.get<Repository[]>(
      `/organizations/${organizationId}/repositories`
    );
    return response.data;
  },

  // Scans
  async getScans(repositoryId: number) {
    const response = await api.get<Scan[]>(
      `/repositories/${repositoryId}/scans`
    );
    return response.data;
  },
  // Get scans across all repositories
  async getAllScans(repositoryIds: number[]) {
    const results = await Promise.all(
      repositoryIds.map((repositoryId) => this.getScans(repositoryId))
    );

    return results.flat();
  },
  // Vulnerabilities
  async getVulnerabilities(scanId: number) {
    const response = await api.get<Vulnerability[]>(
      `/scans/${scanId}/vulnerabilities`
    );
    return response.data;
  },

  async getAllVulnerabilities(scanIds: number[]) {
    const results = await Promise.all(
      scanIds.map((scanId) => this.getVulnerabilities(scanId))
    );

    return results.flat();
  },

  // GitHub Connections
  async getGitHubConnections() {
    const response = await api.get<GitHubConnection[]>(
      "/github/connections"
    );
    return response.data;
  },

  async getGitHubAuthorizationUrl() {
    const response = await api.get<{ authorization_url: string }>(
      "/github/connect"
    );

    return response.data;
  },

  async getGitHubRepositories(connectionId: number) {
    const response = await api.get<GitHubRepository[]>(
      `/github/connections/${connectionId}/repositories`
    );
    return response.data;
  },

  async importGitHubRepository(
    organizationId: number,
    connectionId: number,
    githubRepoId: number
  ) {
    const response = await api.post<ImportRepositoryResponse>(
      `/organizations/${organizationId}/github-repositories/${connectionId}/${githubRepoId}/import`
    );
    return response.data;
  },

  // Security Policies
  async getPolicies(organizationId: number) {
    const response = await api.get<Policy[]>(
      `/organizations/${organizationId}/policies`
    );
    return response.data;
  },

  async createPolicy(organizationId: number, policy: PolicyCreate) {
    const response = await api.post<Policy>(
      `/organizations/${organizationId}/policies`,
      policy
    );
    return response.data;
  },

  async updatePolicy(policyId: number, policy: PolicyUpdate) {
    const response = await api.patch<Policy>(
      `/policies/${policyId}`,
      policy
    );
    return response.data;
  },

  async deletePolicy(policyId: number) {
    await api.delete(`/policies/${policyId}`);
  },

  // Scan Management
  async createScan(repositoryId: number, scanType: string) {
    const response = await api.post<CreateScanResponse>(
      `/repositories/${repositoryId}/scans`,
      { scan_type: scanType }
    );

    return response.data;
  },

  async executeScan(repositoryId: number, scanId: number) {
    const response = await api.post<ExecuteScanResponse>(
      `/repositories/${repositoryId}/scans/${scanId}/execute`
    );

    return response.data;
  },
};
