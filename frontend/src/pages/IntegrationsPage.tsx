
import { useEffect, useState } from "react";
import {
  GitBranch,
  RefreshCw,
  ExternalLink,
  GitFork,
  LockKeyhole,
  Globe,
  CheckCircle2,
  AlertCircle,
  LoaderCircle,
  Link2,
} from "lucide-react";

import {
  dashboardService,
  type GitHubConnection,
  type GitHubRepository,
  type Organization,
  type Repository,
} from "../services/dashboard";

export default function IntegrationsPage() {
  const [connections, setConnections] = useState<GitHubConnection[]>([]);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [repositories, setRepositories] = useState<GitHubRepository[]>([]);
  const [importedRepositories, setImportedRepositories] = useState<Repository[]>([]);

  const [selectedConnection, setSelectedConnection] = useState<number | null>(null);
  const [selectedOrganization, setSelectedOrganization] = useState<number | null>(null);

  const [loading, setLoading] = useState(true);
  const [loadingRepositories, setLoadingRepositories] = useState(false);
  const [importingRepository, setImportingRepository] = useState<number | null>(null);

  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function loadInitialData() {
    try {
      setLoading(true);
      setError("");

      const [githubConnections, userOrganizations] = await Promise.all([
        dashboardService.getGitHubConnections(),
        dashboardService.getOrganizations(),
      ]);

      setConnections(githubConnections);
      setOrganizations(userOrganizations);

      if (userOrganizations.length > 0) {
        const organization = userOrganizations[0];
        setSelectedOrganization(organization.id);

        const existingRepositories =
          await dashboardService.getRepositories(organization.id);

        setImportedRepositories(existingRepositories);
      }

      if (githubConnections.length > 0) {
        const connectionId = githubConnections[0].id;
        setSelectedConnection(connectionId);
        await loadGitHubRepositories(connectionId);
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load integration information."
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadGitHubRepositories(connectionId: number) {
    try {
      setLoadingRepositories(true);
      setError("");

      const result =
        await dashboardService.getGitHubRepositories(connectionId);

      setRepositories(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to retrieve GitHub repositories."
      );
    } finally {
      setLoadingRepositories(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connectionStatus = params.get("github");

    if (connectionStatus === "connected") {
      setSuccess("GitHub account connected successfully.");
      window.history.replaceState({}, "", "/integrations");
    } else if (connectionStatus === "error") {
      setError("GitHub connection failed. Please try again.");
      window.history.replaceState({}, "", "/integrations");
    }

    void loadInitialData();
  }, []);

  async function handleConnectGitHub() {
    try {
    setError("");
    setSuccess("");

    const response = await dashboardService.getGitHubAuthorizationUrl();

    if (!response.authorization_url) {
      throw new Error("GitHub authorization URL was not returned.");
    }

    window.location.assign(response.authorization_url);
  }catch (err) {
    setError(
      err instanceof Error
        ? err.message
        : "Unable to start GitHub authorization."
    );
    }
  }

  async function handleConnectionChange(connectionId: number) {
    setSelectedConnection(connectionId);
    setRepositories([]);
    setSuccess("");

    await loadGitHubRepositories(connectionId);
  }

  async function handleOrganizationChange(organizationId: number) {
    setSelectedOrganization(organizationId);
    setImportedRepositories([]);
    setError("");
    setSuccess("");

    try {
      const existingRepositories =
        await dashboardService.getRepositories(organizationId);

      setImportedRepositories(existingRepositories);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to load organization repositories."
      );
    }
  }

  async function handleImportRepository(repository: GitHubRepository) {
    if (!selectedConnection || !selectedOrganization) {
      setError("Select a GitHub account and organization first.");
      return;
    }

    try {
      setImportingRepository(repository.github_repo_id);
      setError("");
      setSuccess("");

      const result = await dashboardService.importGitHubRepository(
        selectedOrganization,
        selectedConnection,
        repository.github_repo_id
      );

      setSuccess(`${result.full_name} imported successfully.`);

      const updatedRepositories =
        await dashboardService.getRepositories(selectedOrganization);

      setImportedRepositories(updatedRepositories);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to import repository."
      );
    } finally {
      setImportingRepository(null);
    }
  }

  const filteredRepositories = repositories.filter((repository) =>
    repository.full_name.toLowerCase().includes(search.toLowerCase())
  );

  function isImported(repository: GitHubRepository) {
    return importedRepositories.some(
      (item) =>
        item.provider.toLowerCase() === "github" &&
        item.full_name.toLowerCase() === repository.full_name.toLowerCase()
    );
  }

  if (loading) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <LoaderCircle className="animate-spin text-accent" size={30} />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-muted">
          Workspace / Integrations
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-primary">
          Integrations
        </h1>
        <p className="mt-1 text-sm text-secondary">
          Connect external development platforms to PIPEGUARD.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <AlertCircle size={19} />
          {error}
        </div>
      )}

      {success && (
        <div className="flex items-start gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800">
          <CheckCircle2 size={19} />
          {success}
        </div>
      )}

      <section className="rounded-xl border border-border bg-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-subtle p-3 text-primary">
              <GitBranch size={30} />
            </div>
            <div>
              <h2 className="font-semibold text-primary">GitHub</h2>
              <p className="mt-1 text-sm text-secondary">
                Import repositories and scan your source code.
              </p>
            </div>
          </div>

          <button
            onClick={handleConnectGitHub}
            className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover"
          >
            <Link2 size={16} />
            Connect GitHub
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-6 border-t border-border pt-5 text-sm text-secondary">
          <span className="flex items-center gap-2">
            <GitFork size={16} />
            Repository access
          </span>
          <span className="flex items-center gap-2">
            <LockKeyhole size={16} />
            Private repository support
          </span>
          <span className="flex items-center gap-2">
            <ShieldCheckIcon />
            Secure token storage
          </span>
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-primary">
              Connected GitHub accounts
            </h2>
            <p className="mt-1 text-xs text-secondary">
              Accounts authorized to access repositories.
            </p>
          </div>
          <span className="rounded-full bg-accent-subtle px-3 py-1 text-xs font-medium text-accent">
            {connections.length} connected
          </span>
        </div>

        {connections.length === 0 ? (
          <p className="mt-6 text-sm text-muted">
            No GitHub accounts connected yet.
          </p>
        ) : (
          <div className="mt-5 space-y-3">
            {connections.map((connection) => (
              <button
                key={connection.id}
                onClick={() => void handleConnectionChange(connection.id)}
                className={`flex w-full items-center justify-between rounded-lg border p-4 text-left transition ${
                  selectedConnection === connection.id
                    ? "border-accent bg-accent-subtle/50"
                    : "border-border hover:bg-subtle"
                }`}
              >
                <div className="flex items-center gap-3">
                  <GitBranch size={22} />
                  <div>
                    <p className="text-sm font-medium text-primary">
                      @{connection.github_username}
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Connected{" "}
                      {new Date(connection.created_at).toLocaleDateString()}
                    </p>
                  </div>
                </div>
                {selectedConnection === connection.id && (
                  <CheckCircle2 size={19} className="text-accent" />
                )}
              </button>
            ))}
          </div>
        )}
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-semibold text-primary">
              GitHub repositories
            </h2>
            <p className="mt-1 text-xs text-secondary">
              Select repositories to import into PIPEGUARD.
            </p>
          </div>

          {selectedConnection && (
            <button
              onClick={() => void loadGitHubRepositories(selectedConnection)}
              disabled={loadingRepositories}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-secondary hover:bg-subtle disabled:opacity-50"
            >
              <RefreshCw
                size={15}
                className={loadingRepositories ? "animate-spin" : ""}
              />
              Refresh
            </button>
          )}
        </div>

        {organizations.length === 0 ? (
          <p className="mt-5 rounded-lg bg-subtle p-4 text-sm text-secondary">
            Create an organization before importing repositories.
          </p>
        ) : (
          <div className="mt-5">
            <label className="mb-2 block text-xs font-medium text-secondary">
              Import into organization
            </label>
            <select
              value={selectedOrganization ?? ""}
              onChange={(event) =>
                void handleOrganizationChange(Number(event.target.value))
              }
              className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-primary outline-none focus:border-accent sm:max-w-sm"
            >
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>
                  {organization.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {connections.length > 0 && (
          <div className="mt-5">
            <input
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search GitHub repositories..."
              className="w-full rounded-lg border border-border bg-surface px-4 py-2.5 text-sm outline-none focus:border-accent"
            />
          </div>
        )}

        {loadingRepositories ? (
          <div className="flex justify-center py-12">
            <LoaderCircle className="animate-spin text-accent" size={25} />
          </div>
        ) : !selectedConnection ? (
          <p className="py-10 text-center text-sm text-muted">
            Connect a GitHub account to browse repositories.
          </p>
        ) : filteredRepositories.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">
            No matching GitHub repositories found.
          </p>
        ) : (
          <div className="mt-5 divide-y divide-border">
            {filteredRepositories.map((repository) => {
              const imported = isImported(repository);

              return (
                <div
                  key={repository.github_repo_id}
                  className="flex flex-wrap items-center justify-between gap-4 py-4"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-medium text-primary">
                        {repository.full_name}
                      </p>
                      {repository.private ? (
                        <LockKeyhole size={14} className="text-muted" />
                      ) : (
                        <Globe size={14} className="text-muted" />
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-secondary">
                      {repository.description || "No description provided."}
                    </p>
                    <a
                      href={repository.html_url}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-2 inline-flex items-center gap-1 text-xs text-accent hover:underline"
                    >
                      View on GitHub <ExternalLink size={12} />
                    </a>
                  </div>

                  <button
                    onClick={() => void handleImportRepository(repository)}
                    disabled={
                      imported ||
                      importingRepository === repository.github_repo_id ||
                      !selectedOrganization
                    }
                    className={`flex min-w-28 items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
                      imported
                        ? "bg-green-50 text-green-800"
                        : "bg-accent text-white hover:bg-accent-hover"
                    } disabled:cursor-not-allowed disabled:opacity-60`}
                  >
                    {importingRepository === repository.github_repo_id ? (
                      <LoaderCircle size={14} className="animate-spin" />
                    ) : imported ? (
                      <CheckCircle2 size={14} />
                    ) : null}
                    {imported
                      ? "Imported"
                      : importingRepository === repository.github_repo_id
                        ? "Importing..."
                        : "Import"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function ShieldCheckIcon() {
  return <CheckCircle2 size={16} />;
}
