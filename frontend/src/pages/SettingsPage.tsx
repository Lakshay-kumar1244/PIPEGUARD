
import { useCallback, useEffect, useState } from "react";

import {
  User,
  Building2,
  Plus,
  RefreshCw,
  ShieldCheck,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Mail,
  Hash,
  KeyRound,
  Copy,
  Download,
  Trash2,
  GitBranch
} from "lucide-react";

import {
  dashboardService,
  type UserProfile,
  type Organization,
  type Repository,
  type Scan,
  type CICDToken
} from "../services/dashboard";

const API_URL =
  import.meta.env.VITE_API_BASE_URL ||
  "https://pipeguard-du0d.onrender.com";

const WORKFLOW_YAML = `name: PIPEGUARD Security Scan

on:
  push:
  workflow_dispatch:

permissions:
  contents: read

jobs:
  pipeguard-scan:
    name: PIPEGUARD Security Assessment
    runs-on: ubuntu-latest
    timeout-minutes: 35

    env:
      PIPEGUARD_API_URL: \${{ vars.PIPEGUARD_API_URL }}
      PIPEGUARD_REPOSITORY_ID: \${{ vars.PIPEGUARD_REPOSITORY_ID }}
      PIPEGUARD_CICD_TOKEN: \${{ secrets.PIPEGUARD_CICD_TOKEN }}

    steps:
      - name: Validate configuration
        shell: bash
        run: |
          set -euo pipefail

          if [[ -z "$PIPEGUARD_API_URL" ]]; then
            echo "::error::PIPEGUARD_API_URL is not configured."
            exit 1
          fi

          if [[ -z "$PIPEGUARD_REPOSITORY_ID" ]]; then
            echo "::error::PIPEGUARD_REPOSITORY_ID is not configured."
            exit 1
          fi

          if [[ -z "$PIPEGUARD_CICD_TOKEN" ]]; then
            echo "::error::PIPEGUARD_CICD_TOKEN is not configured."
            exit 1
          fi

      - name: Trigger PIPEGUARD scan
        id: trigger
        shell: bash
        run: |
          set -euo pipefail

          API_URL="\${PIPEGUARD_API_URL%/}"

          response=$(curl --silent --show-error --fail-with-body \\
            --max-time 30 \\
            -X POST \\
            "\${API_URL}/cicd/repositories/\${PIPEGUARD_REPOSITORY_ID}/scans" \\
            -H "Authorization: Bearer \${PIPEGUARD_CICD_TOKEN}" \\
            -H "Content-Type: application/json" \\
            -d '{"scan_type":"full"}')

          echo "Scan trigger response: \${response}"

          scan_id=$(echo "$response" | jq -r '.id // empty')

          if [[ -z "$scan_id" ]]; then
            echo "::error::Scan ID was not returned by PIPEGUARD."
            exit 1
          fi

          echo "scan_id=\${scan_id}" >> "$GITHUB_OUTPUT"
          echo "PIPEGUARD scan created successfully. Scan ID: \${scan_id}"

      - name: Wait for scan and evaluate pipeline
        shell: bash
        run: |
          set -euo pipefail

          API_URL="\${PIPEGUARD_API_URL%/}"
          SCAN_ID="\${{ steps.trigger.outputs.scan_id }}"

          MAX_ATTEMPTS=180
          INTERVAL=10

          for ((attempt=1; attempt<=MAX_ATTEMPTS; attempt++)); do

            response=$(curl --silent --show-error --fail-with-body \\
              --max-time 30 \\
              "\${API_URL}/cicd/scans/\${SCAN_ID}" \\
              -H "Authorization: Bearer \${PIPEGUARD_CICD_TOKEN}")

            status=$(echo "$response" | jq -r '.status // empty')
            pipeline_status=$(echo "$response" | jq -r '.pipeline_status // empty')

            echo "Attempt \${attempt}/\${MAX_ATTEMPTS}"
            echo "Scan status: \${status}"
            echo "Pipeline status: \${pipeline_status:-Pending}"

            if [[ "$status" == "failed" ]]; then
              echo "::error::PIPEGUARD scan execution failed."
              exit 1
            fi

            if [[ "$status" == "completed" ]]; then

              if [[ "$pipeline_status" == "passed" ]]; then
                echo "PIPEGUARD security assessment passed."
                exit 0

              elif [[ "$pipeline_status" == "blocked" ]]; then
                echo "::error::PIPEGUARD security policy blocked this pipeline."
                exit 1

              else
                echo "::error::Scan completed but returned an invalid or missing pipeline_status."
                exit 1
              fi
            fi

            if [[ "$status" != "pending" && "$status" != "running" ]]; then
              echo "::error::Unexpected scan status: \${status}"
              exit 1
            fi

            sleep "$INTERVAL"
          done

          echo "::error::Timed out waiting for PIPEGUARD scan completion."
          exit 1
`;

export default function SettingsPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);

  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [organizationName, setOrganizationName] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [formError, setFormError] = useState("");

  // GitHub integration state
  const [selectedOrganizationId, setSelectedOrganizationId] =
    useState<number | null>(null);
  const [selectedRepositoryId, setSelectedRepositoryId] =
    useState<number | null>(null);

  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [tokens, setTokens] = useState<CICDToken[]>([]);
  const [latestScan, setLatestScan] = useState<Scan | null>(null);

  const [integrationLoading, setIntegrationLoading] = useState(false);
  const [tokenName, setTokenName] = useState("GitHub Actions");
  const [creatingToken, setCreatingToken] = useState(false);
  const [generatedToken, setGeneratedToken] = useState("");
  const [tokenError, setTokenError] = useState("");
  const [tokenMessage, setTokenMessage] = useState("");

  const loadSettings = useCallback(async () => {
    try {
      setLoading(true);
      setError("");

      const [profileData, organizationData] = await Promise.all([
        dashboardService.getMyProfile(),
        dashboardService.getOrganizations()
      ]);

      setProfile(profileData);
      setOrganizations(organizationData);

      if (organizationData.length > 0) {
        setSelectedOrganizationId((current) =>
          current ?? organizationData[0].id
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load workspace settings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  // Load repositories and CI/CD tokens for selected organization
  useEffect(() => {
    if (selectedOrganizationId === null) {
      setRepositories([]);
      setTokens([]);
      setSelectedRepositoryId(null);
      return;
    }

    let cancelled = false;

    async function loadIntegrationData() {
      try {
        setIntegrationLoading(true);
        setTokenError("");

        const [repositoryData, tokenData] = await Promise.all([
          dashboardService.getRepositories(selectedOrganizationId!),
          dashboardService.getCICDTokens(selectedOrganizationId!)
        ]);

        if (!cancelled) {
          setRepositories(repositoryData);
          setTokens(tokenData);

          setSelectedRepositoryId((current) =>
            repositoryData.some((repo) => repo.id === current)
              ? current
              : repositoryData[0]?.id ?? null
          );
        }
      } catch (err) {
        if (!cancelled) {
          setTokenError(
            err instanceof Error
              ? err.message
              : "Unable to load GitHub integration details."
          );
        }
      } finally {
        if (!cancelled) setIntegrationLoading(false);
      }
    }

    loadIntegrationData();

    return () => {
      cancelled = true;
    };
  }, [selectedOrganizationId]);

  // Load latest scan for selected repository
  useEffect(() => {
    if (selectedRepositoryId === null) {
      setLatestScan(null);
      return;
    }

    let cancelled = false;

    async function loadLatestScan() {
      try {
        const scans = await dashboardService.getScans(
          selectedRepositoryId!
        );

        if (!cancelled) {
          const sorted = [...scans].sort(
            (a, b) =>
              new Date(b.created_at).getTime() -
              new Date(a.created_at).getTime()
          );

          setLatestScan(sorted[0] ?? null);
        }
      } catch {
        if (!cancelled) setLatestScan(null);
      }
    }

    loadLatestScan();

    return () => {
      cancelled = true;
    };
  }, [selectedRepositoryId]);

  async function handleCreateOrganization(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const trimmedName = organizationName.trim();

    if (trimmedName.length < 2) {
      setFormError("Organization name must contain at least 2 characters.");
      return;
    }

    try {
      setCreating(true);
      setFormError("");
      setError("");
      setSuccess("");

      await dashboardService.createOrganization({
        name: trimmedName
      });

      setOrganizationName("");
      await loadSettings();
      setSuccess("Organization created successfully.");
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Unable to create organization."
      );
    } finally {
      setCreating(false);
    }
  }

  async function refreshIntegration() {
    if (selectedOrganizationId === null) return;

    try {
      setIntegrationLoading(true);
      setTokenError("");

      const [repositoryData, tokenData] = await Promise.all([
        dashboardService.getRepositories(selectedOrganizationId),
        dashboardService.getCICDTokens(selectedOrganizationId)
      ]);

      setRepositories(repositoryData);
      setTokens(tokenData);
    } catch (err) {
      setTokenError(
        err instanceof Error
          ? err.message
          : "Unable to refresh integration details."
      );
    } finally {
      setIntegrationLoading(false);
    }
  }

  async function handleCreateToken(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (selectedOrganizationId === null) return;

    if (tokenName.trim().length < 2) {
      setTokenError("Token name must contain at least 2 characters.");
      return;
    }

    try {
      setCreatingToken(true);
      setTokenError("");
      setTokenMessage("");
      setGeneratedToken("");

      const result = await dashboardService.createCICDToken(
        selectedOrganizationId,
        { name: tokenName.trim() }
      );

      setGeneratedToken(result.token);
      setTokenMessage("Token generated successfully. Copy it now.");

      const updatedTokens = await dashboardService.getCICDTokens(
        selectedOrganizationId
      );

      setTokens(updatedTokens);
    } catch (err) {
      setTokenError(
        err instanceof Error
          ? err.message
          : "Unable to generate CI/CD token."
      );
    } finally {
      setCreatingToken(false);
    }
  }

  async function handleRevokeToken(tokenId: number) {
    if (selectedOrganizationId === null) return;

    const confirmed = window.confirm(
      "Are you sure you want to revoke this CI/CD token? Any workflow using it will stop working."
    );

    if (!confirmed) return;

    try {
      setTokenError("");
      setTokenMessage("");

      await dashboardService.revokeCICDToken(
        selectedOrganizationId,
        tokenId
      );

      if (generatedToken) setGeneratedToken("");

      await refreshIntegration();
      setTokenMessage("CI/CD token revoked successfully.");
    } catch (err) {
      setTokenError(
        err instanceof Error
          ? err.message
          : "Unable to revoke CI/CD token."
      );
    }
  }

  async function copyValue(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setTokenMessage("Copied to clipboard.");
    } catch {
      setTokenError("Unable to copy. Please copy the value manually.");
    }
  }

  function downloadWorkflow() {
    const blob = new Blob([WORKFLOW_YAML], {
      type: "text/yaml;charset=utf-8"
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "pipeguard-security.yml";
    document.body.appendChild(link);
    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  }

  const activeTokens = tokens.filter((token) => token.is_active);
  const selectedRepository = repositories.find(
    (repo) => repo.id === selectedRepositoryId
  );

  if (loading) {
    return (
      <div className="flex min-h-96 flex-col items-center justify-center">
        <Loader2 size={30} className="animate-spin text-accent" />
        <p className="mt-3 text-sm text-secondary">
          Loading workspace settings...
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">

      {/* Page Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-secondary">
          Workspace / Configuration
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-primary">
              Workspace Settings
            </h1>
            <p className="mt-1 text-sm text-secondary">
              Manage your account, organizations and integrations.
            </p>
          </div>

          <button
            type="button"
            onClick={loadSettings}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
          >
            <RefreshCw size={16} />
            Refresh Settings
          </button>
        </div>
      </div>

      {success && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          <CheckCircle2 size={17} />
          {success}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      {/* Account Information */}
      <section className="rounded-xl border border-border bg-white">
        <div className="flex items-center gap-3 border-b border-border p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-subtle">
            <User size={20} className="text-accent" />
          </div>
          <div>
            <h2 className="font-semibold text-primary">
              Account Information
            </h2>
            <p className="mt-1 text-sm text-secondary">
              Your registered PIPEGUARD account details.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 p-5 sm:grid-cols-2">
          <InfoItem
            label="Full Name"
            value={profile?.full_name || "Not available"}
            icon={<User size={17} />}
          />
          <InfoItem
            label="Email Address"
            value={profile?.email || "Not available"}
            icon={<Mail size={17} />}
          />
          <InfoItem
            label="Account ID"
            value={String(profile?.id ?? "Not available")}
            icon={<Hash size={17} />}
          />
          <InfoItem
            label="Account Status"
            value={profile?.is_active ? "Active" : "Inactive"}
            icon={<ShieldCheck size={17} />}
          />
        </div>

        <div className="border-t border-border px-5 py-3">
          <p className="text-xs text-muted">
            Account information is currently read-only.
          </p>
        </div>
      </section>

      {/* Organization Management */}
      <section className="rounded-xl border border-border bg-white">
        <div className="flex items-center gap-3 border-b border-border p-5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-subtle">
            <Building2 size={20} className="text-accent" />
          </div>
          <div>
            <h2 className="font-semibold text-primary">
              Organization Management
            </h2>
            <p className="mt-1 text-sm text-secondary">
              View and create your PIPEGUARD organizations.
            </p>
          </div>
        </div>

        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-primary">
              Your Organizations
            </h3>
            <span className="rounded-full bg-subtle px-3 py-1 text-xs font-medium text-secondary">
              {organizations.length} Total
            </span>
          </div>

          {organizations.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-8 text-center">
              <Building2 size={30} className="mx-auto text-muted" />
              <p className="mt-2 text-sm text-secondary">
                No organizations found.
              </p>
            </div>
          ) : (
            organizations.map((organization) => (
              <div
                key={organization.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-subtle">
                    <Building2 size={19} className="text-accent" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-primary">
                      {organization.name}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Organization ID: {organization.id}
                    </p>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                  Owner ID: {organization.owner_id}
                </span>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-border p-5">
          <h3 className="text-sm font-semibold text-primary">
            Create New Organization
          </h3>
          <p className="mt-1 text-sm text-secondary">
            Create another organization under your account.
          </p>

          <form
            onSubmit={handleCreateOrganization}
            className="mt-4 flex flex-col gap-3 sm:flex-row"
          >
            <input
              type="text"
              value={organizationName}
              onChange={(event) => setOrganizationName(event.target.value)}
              placeholder="Enter organization name"
              maxLength={100}
              className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
            />

            <button
              type="submit"
              disabled={creating || organizationName.trim().length < 2}
              className="flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
            >
              {creating ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Plus size={17} />
              )}
              Create Organization
            </button>
          </form>

          {formError && (
            <p className="mt-3 flex items-center gap-2 text-sm text-red-700">
              <AlertCircle size={15} />
              {formError}
            </p>
          )}
        </div>
      </section>

      {/* GitHub Integration */}
      <section className="overflow-hidden rounded-xl border border-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-subtle">
              <GitBranch size={21} className="text-accent" />
            </div>
            <div>
              <h2 className="font-semibold text-primary">
                GitHub Integration
              </h2>
              <p className="mt-1 text-sm text-secondary">
                Configure automated CI/CD security scans using GitHub Actions.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={refreshIntegration}
            disabled={integrationLoading || selectedOrganizationId === null}
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-secondary hover:bg-subtle disabled:opacity-50"
          >
            {integrationLoading ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <RefreshCw size={15} />
            )}
            Refresh
          </button>
        </div>

        <div className="space-y-5 p-5">

          {/* Organization and repository selection */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-2 block text-sm font-medium text-primary">
                Select Organization
              </label>
              <select
                value={selectedOrganizationId ?? ""}
                onChange={(event) => {
                  setSelectedOrganizationId(
                    event.target.value ? Number(event.target.value) : null
                  );
                  setSelectedRepositoryId(null);
                  setGeneratedToken("");
                  setTokenMessage("");
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
              >
                <option value="">Select organization</option>
                {organizations.map((organization) => (
                  <option key={organization.id} value={organization.id}>
                    {organization.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-sm font-medium text-primary">
                Select Repository
              </label>
              <select
                value={selectedRepositoryId ?? ""}
                onChange={(event) => {
                  setSelectedRepositoryId(
                    event.target.value ? Number(event.target.value) : null
                  );
                }}
                disabled={!repositories.length}
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent disabled:opacity-50"
              >
                <option value="">Select repository</option>
                {repositories.map((repository) => (
                  <option key={repository.id} value={repository.id}>
                    {repository.full_name || repository.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {selectedOrganizationId === null && (
            <p className="rounded-lg bg-background p-3 text-sm text-secondary">
              Create or select an organization to configure GitHub integration.
            </p>
          )}

          {selectedOrganizationId !== null &&
            !integrationLoading &&
            repositories.length === 0 && (
              <p className="rounded-lg bg-background p-3 text-sm text-secondary">
                No repositories found in this organization. Import a GitHub
                repository first.
              </p>
            )}

          {/* Integration status */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-background p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">
                Active CI/CD Tokens
              </p>
              <p className="mt-2 text-2xl font-semibold text-primary">
                {activeTokens.length}
              </p>
              <p className="mt-1 text-xs text-secondary">
                Active tokens for this organization
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background p-4">
              <p className="text-xs font-medium uppercase tracking-wider text-muted">
                Latest Repository Scan
              </p>
              <p className="mt-2 text-lg font-semibold text-primary">
                {latestScan
                  ? latestScan.pipeline_status || latestScan.status
                  : "No scan available"}
              </p>
              <p className="mt-1 text-xs text-secondary">
                {latestScan
                  ? `Scan #${latestScan.id} · ${latestScan.status}`
                  : "Select a repository with scan history"}
              </p>
            </div>
          </div>

          {/* Token generation */}
          <div className="rounded-lg border border-border p-4">
            <div className="flex items-center gap-2">
              <KeyRound size={18} className="text-accent" />
              <h3 className="text-sm font-semibold text-primary">
                Generate CI/CD Token
              </h3>
            </div>

            <p className="mt-2 text-sm text-secondary">
              Generate an organization-specific token to authenticate GitHub
              Actions with PIPEGUARD.
            </p>

            <form
              onSubmit={handleCreateToken}
              className="mt-4 flex flex-col gap-3 sm:flex-row"
            >
              <input
                type="text"
                value={tokenName}
                onChange={(event) => setTokenName(event.target.value)}
                placeholder="Token name"
                maxLength={100}
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2.5 text-sm outline-none focus:border-accent"
              />

              <button
                type="submit"
                disabled={
                  creatingToken ||
                  selectedOrganizationId === null ||
                  tokenName.trim().length < 2
                }
                className="flex items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                {creatingToken ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Plus size={17} />
                )}
                Generate Token
              </button>
            </form>

            {tokenError && (
              <p className="mt-3 flex items-center gap-2 text-sm text-red-700">
                <AlertCircle size={15} />
                {tokenError}
              </p>
            )}

            {tokenMessage && (
              <p className="mt-3 flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 size={15} />
                {tokenMessage}
              </p>
            )}

            {generatedToken && (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4">
                <p className="text-sm font-semibold text-amber-900">
                  Your new token
                </p>
                <p className="mt-1 text-xs text-amber-800">
                  This token is shown only once. Copy it and save it directly
                  as a GitHub Actions secret. Do not share it or commit it.
                </p>

                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <code className="min-w-0 flex-1 break-all rounded-lg border border-amber-200 bg-white p-3 text-xs text-primary">
                    {generatedToken}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyValue(generatedToken)}
                    className="flex items-center justify-center gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
                  >
                    <Copy size={15} />
                    Copy Token
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Existing tokens */}
          <div>
            <h3 className="mb-3 text-sm font-semibold text-primary">
              Managed CI/CD Tokens
            </h3>

            {tokens.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-5 text-center">
                <KeyRound size={24} className="mx-auto text-muted" />
                <p className="mt-2 text-sm text-secondary">
                  No CI/CD tokens have been generated for this organization.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {tokens.map((token) => (
                  <div
                    key={token.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
                  >
                    <div className="flex items-center gap-3">
                      <KeyRound size={18} className="text-muted" />
                      <div>
                        <p className="text-sm font-medium text-primary">
                          {token.name}
                        </p>
                        <p className="mt-1 text-xs text-muted">
                          Token #{token.id} · Created{" "}
                          {new Date(token.created_at).toLocaleDateString()}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                          token.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-red-50 text-red-700"
                        }`}
                      >
                        {token.is_active ? "Active" : "Revoked"}
                      </span>

                      {token.is_active && (
                        <button
                          type="button"
                          onClick={() => handleRevokeToken(token.id)}
                          className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 size={14} />
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* GitHub Actions configuration */}
          <div className="rounded-lg border border-border p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-primary">
                  GitHub Actions Configuration
                </h3>
                <p className="mt-1 text-sm text-secondary">
                  Add these values in your GitHub repository settings.
                </p>
              </div>

              <button
                type="button"
                onClick={downloadWorkflow}
                disabled={!selectedRepository}
                className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
              >
                <Download size={15} />
                Download Workflow
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <ConfigValue
                label="Repository Variable"
                name="PIPEGUARD_API_URL"
                value={API_URL}
                onCopy={copyValue}
              />

              <ConfigValue
                label="Repository Variable"
                name="PIPEGUARD_REPOSITORY_ID"
                value={
                  selectedRepository
                    ? String(selectedRepository.id)
                    : "Select a repository first"
                }
                onCopy={copyValue}
              />

              <ConfigValue
                label="Repository Secret"
                name="PIPEGUARD_CICD_TOKEN"
                value={
                  generatedToken
                    ? generatedToken
                    : "Generate a new token above, then copy it"
                }
                onCopy={copyValue}
                sensitive
              />
            </div>

            <div className="mt-4 rounded-lg bg-background p-4">
              <h4 className="text-sm font-semibold text-primary">
                Setup instructions
              </h4>
              <ol className="mt-2 list-decimal space-y-2 pl-5 text-sm text-secondary">
                <li>
                  Open your selected repository on GitHub.
                </li>
                <li>
                  Go to <strong>Settings → Secrets and variables → Actions</strong>.
                </li>
                <li>
                  Under <strong>Variables</strong>, add{" "}
                  <code>PIPEGUARD_API_URL</code> and{" "}
                  <code>PIPEGUARD_REPOSITORY_ID</code> with the values above.
                </li>
                <li>
                  Under <strong>Secrets</strong>, add{" "}
                  <code>PIPEGUARD_CICD_TOKEN</code> and paste your generated token.
                </li>
                <li>
                  Download the workflow and place it at{" "}
                  <code>.github/workflows/pipeguard-security.yml</code> in your
                  repository.
                </li>
                <li>
                  Commit and push the workflow. You can also run it manually
                  from the GitHub Actions tab.
                </li>
              </ol>
            </div>

            {!selectedRepository && (
              <p className="mt-3 text-xs text-secondary">
                Select a repository above to enable workflow download and show
                its repository ID.
              </p>
            )}
          </div>

          {/* Latest scan information */}
          {selectedRepository && (
            <div className="rounded-lg border border-border p-4">
              <div className="flex items-center gap-2">
                <GitBranch size={18} className="text-accent" />
                <h3 className="text-sm font-semibold text-primary">
                  Repository Integration Status
                </h3>
              </div>

              <p className="mt-2 text-sm text-secondary">
                {selectedRepository.full_name || selectedRepository.name}
              </p>

              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <StatusItem
                  label="Repository ID"
                  value={String(selectedRepository.id)}
                />
                <StatusItem
                  label="Latest Scan"
                  value={latestScan ? `#${latestScan.id}` : "No scans"}
                />
                <StatusItem
                  label="Pipeline Status"
                  value={latestScan?.pipeline_status || "Not available"}
                />
              </div>

              <p className="mt-3 text-xs text-muted">
                The scan status is read from PIPEGUARD. GitHub Actions
                configuration must also be completed in the GitHub repository.
              </p>
            </div>
          )}
        </div>
      </section>

      {/* Platform Information */}
      <section className="rounded-xl border border-border bg-white p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-subtle">
            <ShieldCheck size={20} className="text-accent" />
          </div>
          <div>
            <h2 className="font-semibold text-primary">
              Platform Information
            </h2>
            <p className="mt-1 text-sm text-secondary">
              PIPEGUARD DevSecOps Security Platform.
            </p>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <StatusItem label="Platform" value="PIPEGUARD" />
          <StatusItem
            label="Security Architecture"
            value="Automated DevSecOps"
          />
          <StatusItem
            label="Security Scanners"
            value="Gitleaks, Trivy, Semgrep"
          />
          <StatusItem label="Backend Framework" value="FastAPI" />
        </div>
      </section>
    </div>
  );
}

function InfoItem({
  label,
  value,
  icon
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
}) {
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wider text-muted">
        {label}
      </p>
      <div className="mt-2 flex items-center gap-3 rounded-lg border border-border bg-background p-3">
        <span className="text-muted">{icon}</span>
        <span className="break-all text-sm font-medium text-primary">
          {value}
        </span>
      </div>
    </div>
  );
}

function ConfigValue({
  label,
  name,
  value,
  onCopy,
  sensitive = false
}: {
  label: string;
  name: string;
  value: string;
  onCopy: (value: string) => void;
  sensitive?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-muted">{label}</p>
          <p className="mt-1 text-sm font-semibold text-primary">{name}</p>
        </div>
        <button
          type="button"
          onClick={() => onCopy(value)}
          disabled={value.startsWith("Select ") || value.startsWith("Generate ")}
          className="flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-secondary hover:bg-subtle disabled:opacity-50"
        >
          <Copy size={13} />
          Copy
        </button>
      </div>
      <p className="mt-2 break-all rounded bg-background p-2 font-mono text-xs text-secondary">
        {sensitive && !value.startsWith("Generate ") ? "••••••••••••••••" : value}
      </p>
      {sensitive && (
        <p className="mt-1 text-xs text-muted">
          Secret value. Copy it directly to GitHub; it is not stored here for
          later retrieval.
        </p>
      )}
    </div>
  );
}

function StatusItem({
  label,
  value
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg bg-background p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 break-words text-sm font-semibold text-primary">
        {value}
      </p>
    </div>
  );
}
