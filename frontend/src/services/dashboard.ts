
import api from "./api";

export interface Organization {
  id: number;
  name: string;
  owner_id: number;
}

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

export interface Scan {
  id: number;
  repository_id: number;
  triggered_by_user_id: number;
  scan_type: string;
  status: string;
  pipeline_status: string | null;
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

export const dashboardService = {
  async getOrganizations() {
    const response = await api.get<Organization[]>("/organizations");
    return response.data;
  },

  async getRepositories(organizationId: number) {
    const response = await api.get<Repository[]>(
      `/organizations/${organizationId}/repositories`
    );
    return response.data;
  },

  async getScans(repositoryId: number) {
    const response = await api.get<Scan[]>(
      `/repositories/${repositoryId}/scans`
    );
    return response.data;
  },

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

  async getGitHubConnections() {
    const response = await api.get<GitHubConnection[]>(
      "/github/connections"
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
