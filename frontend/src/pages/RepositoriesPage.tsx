
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Code2,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Globe,
  LockKeyhole,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
  Shield,
  X,
  type LucideIcon,
} from "lucide-react";

import {
  dashboardService,
  type Repository,
  type GitHubConnection,
  type GitHubRepository,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";

type VisibilityFilter = "all" | "public" | "private";

export default function RepositoriesPage() {
  const {
    selectedOrganization,
    selectedOrganizationId,
    loading: organizationLoading,
  } = useOrganization();

  const [connections, setConnections] = useState<GitHubConnection[]>([]);
  const [connectionId, setConnectionId] = useState<number | null>(null);

  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [githubRepositories, setGithubRepositories] = useState<GitHubRepository[]>([]);

  const [search, setSearch] = useState("");
  const [visibility, setVisibility] = useState<VisibilityFilter>("all");
  const [activeTab, setActiveTab] = useState<"connected" | "imported">("connected");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [importingId, setImportingId] = useState<number | null>(null);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Prevent older requests from overwriting results for a newer organization.
  const loadRequestId = useRef(0);

  // Load repositories for the currently selected organization.

const loadRepositories = useCallback(
  async (
    targetOrganizationId: number | null,
    isRefresh = false
  ) => {
    const requestId = ++loadRequestId.current;

    if (targetOrganizationId === null) {
      setRepositories([]);
      setConnections([]);
      setGithubRepositories([]);
      setConnectionId(null);
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      setError("");

      const [repoList, connectionList] = await Promise.all([
        dashboardService.getRepositories(targetOrganizationId),
        dashboardService.getGitHubConnections(),
      ]);

      if (requestId !== loadRequestId.current) return;

      setRepositories(repoList);
      setConnections(connectionList);

      if (connectionList.length === 0) {
        setConnectionId(null);
        setGithubRepositories([]);
        return;
      }

      const selectedConnection = connectionList[0];

      setConnectionId(selectedConnection.id);

      const githubRepoList =
        await dashboardService.getGitHubRepositories(selectedConnection.id);

      if (requestId !== loadRequestId.current) return;

      setGithubRepositories(githubRepoList);
    } catch {
      if (requestId === loadRequestId.current) {
        setError(
          "Unable to load repositories. Check your login session and backend connection."
        );
      }
    } finally {
      if (requestId === loadRequestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  },
  []
);

// Reload repository data whenever the sidebar organization changes.
useEffect(() => {
  if (organizationLoading) return;

  loadRepositories(selectedOrganizationId);

  return () => {
    loadRequestId.current++;
  };
}, [organizationLoading, selectedOrganizationId, loadRepositories]);

  // Identify repositories that have already been imported.
  const importedNames = useMemo(
    () =>
      new Set(
        repositories.map((repository) =>
          repository.full_name.toLowerCase()
        )
      ),
    [repositories]
  );

  // Filter GitHub repositories by search and visibility.
  const filteredGitHubRepositories = useMemo(() => {
    return githubRepositories.filter((repository) => {
      const matchesSearch =
        repository.name.toLowerCase().includes(search.toLowerCase()) ||
        repository.full_name.toLowerCase().includes(search.toLowerCase());

      const matchesVisibility =
        visibility === "all" ||
        (visibility === "private" && repository.private) ||
        (visibility === "public" && !repository.private);

      return matchesSearch && matchesVisibility;
    });
  }, [githubRepositories, search, visibility]);

  // Filter imported repositories by search.
  const filteredImportedRepositories = useMemo(() => {
    return repositories.filter((repository) => {
      const matchesSearch =
        repository.name.toLowerCase().includes(search.toLowerCase()) ||
        repository.full_name.toLowerCase().includes(search.toLowerCase());

      return matchesSearch;
    });
  }, [repositories, search]);

  // Refresh repository information.
  async function handleRefresh() {
    try {
      setRefreshing(true);
      setError("");
      setSuccess("");

      await loadRepositories(selectedOrganizationId, true);
    } finally {
      setRefreshing(false);
    }
  }

  // Import a GitHub repository into the selected organization.

async function handleImport(repository: GitHubRepository) {
  const targetOrganizationId = selectedOrganizationId;
  const targetRequestId = loadRequestId.current;

  if (targetOrganizationId === null || connectionId === null) {
    setError("Organization or GitHub connection is unavailable.");
    return;
  }

  try {
    setImportingId(repository.github_repo_id);
    setError("");
    setSuccess("");

    const result = await dashboardService.importGitHubRepository(
      targetOrganizationId,
      connectionId,
      repository.github_repo_id
    );

    const updatedRepositories =
      await dashboardService.getRepositories(targetOrganizationId);

    // Ignore responses belonging to an organization that is no longer selected.
    if (targetRequestId !== loadRequestId.current) return;

    setRepositories(updatedRepositories);
    setSuccess(`${result.full_name} imported successfully.`);
    setActiveTab("imported");
  } catch (err: unknown) {
    if (targetRequestId !== loadRequestId.current) return;

    const message =
      err instanceof Error
        ? err.message
        : "Repository import failed. Please try again.";

    setError(message);

  } finally {
    if (targetRequestId === loadRequestId.current) {
      setImportingId(null);
    }
  }
 }


  const publicCount = githubRepositories.filter(
    (repository) => !repository.private
  ).length;

  const privateCount = githubRepositories.filter(
    (repository) => repository.private
  ).length;

  // Organization context is still loading.
  if (organizationLoading) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <div className="text-center">
          <LoaderCircle
            className="mx-auto animate-spin text-accent"
            size={30}
          />
          <p className="mt-3 text-sm text-secondary">
            Loading organization workspace...
          </p>
        </div>
      </div>
    );
  }

  // Repository data is loading.
  if (loading) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <div className="text-center">
          <LoaderCircle
            className="mx-auto animate-spin text-accent"
            size={30}
          />
          <p className="mt-3 text-sm text-secondary">
            Loading repository workspace...
          </p>
        </div>
      </div>
    );
  }

  // No organization is selected.
  if (selectedOrganizationId === null) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8 text-center">
        <FolderGit2 size={34} className="mx-auto text-muted" />

        <h2 className="mt-3 text-lg font-semibold text-primary">
          No organization available
        </h2>

        <p className="mt-2 text-sm text-secondary">
          Create an organization before importing repositories.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Page heading */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            Workspace / Assets
          </p>

          <h1 className="mt-2 text-2xl font-semibold text-primary">
            Repository Management
          </h1>

          <p className="mt-1 text-sm text-secondary">
            Connect your codebases and manage their security posture.
          </p>
        </div>

        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-medium text-primary hover:bg-subtle disabled:opacity-60"
        >
          <RefreshCw
            size={16}
            className={refreshing ? "animate-spin" : ""}
          />
          Refresh
        </button>
      </div>

      {/* Workspace summary */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Imported repositories"
          value={repositories.length}
          icon={FolderGit2}
        />

        <SummaryCard
          label="GitHub repositories"
          value={githubRepositories.length}
          icon={Code2}
        />

        <SummaryCard
          label="Public repositories"
          value={publicCount}
          icon={Globe}
        />

        <SummaryCard
          label="Private repositories"
          value={privateCount}
          icon={LockKeyhole}
        />
      </div>

      {/* GitHub connection */}
      <div className="rounded-xl border border-border bg-surface p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-accent-subtle p-3 text-accent">
              <Code2 size={23} />
            </div>

            <div>
              <h2 className="font-semibold text-primary">
                GitHub integration
              </h2>

              {connections.length > 0 ? (
                <p className="mt-1 text-sm text-secondary">
                  Connected as{" "}
                  <span className="font-medium text-primary">
                    @{connections[0].github_username}
                  </span>
                </p>
              ) : (
                <p className="mt-1 text-sm text-secondary">
                  No GitHub account is connected.
                </p>
              )}
            </div>
          </div>

          <span
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              connections.length > 0
                ? "bg-green-50 text-green-800"
                : "bg-gray-100 text-gray-700"
            }`}
          >
            {connections.length > 0 ? "Connected" : "Not connected"}
          </span>
        </div>
      </div>

      {/* Error notification */}
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />

          <span className="flex-1">{error}</span>

          <button
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Success notification */}
      {success && (
        <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          <Check size={18} className="mt-0.5 shrink-0" />

          <span className="flex-1">{success}</span>

          <button
            onClick={() => setSuccess("")}
            aria-label="Dismiss success"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Repository browser */}
      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="border-b border-border p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="font-semibold text-primary">
                Repository workspace
              </h2>

              <p className="mt-1 text-xs text-secondary">
                Browse GitHub repositories or manage imported assets.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-subtle px-3 py-2 text-xs text-secondary">
              {selectedOrganization?.name || "No organization selected"}
            </div>
          </div>

          {/* Tabs */}
          <div className="mt-5 flex gap-5 border-b border-border">
            <button
              onClick={() => setActiveTab("connected")}
              className={`border-b-2 pb-3 text-sm font-medium ${
                activeTab === "connected"
                  ? "border-accent text-accent"
                  : "border-transparent text-secondary hover:text-primary"
              }`}
            >
              GitHub repositories ({githubRepositories.length})
            </button>

            <button
              onClick={() => setActiveTab("imported")}
              className={`border-b-2 pb-3 text-sm font-medium ${
                activeTab === "imported"
                  ? "border-accent text-accent"
                  : "border-transparent text-secondary hover:text-primary"
              }`}
            >
              Imported repositories ({repositories.length})
            </button>
          </div>

          {/* Search and filters */}
          <div className="mt-5 flex flex-wrap gap-3">
            <div className="relative min-w-[220px] flex-1">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />

              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search repositories..."
                className="w-full rounded-lg border border-border bg-background py-2.5 pl-10 pr-3 text-sm outline-none focus:border-accent"
              />
            </div>

            {activeTab === "connected" && (
              <select
                value={visibility}
                onChange={(event) =>
                  setVisibility(event.target.value as VisibilityFilter)
                }
                className="rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-primary outline-none focus:border-accent"
              >
                <option value="all">All visibility</option>
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
            )}
          </div>
        </div>

        {/* GitHub repository list */}
        {activeTab === "connected" && (
          <div className="divide-y divide-border">
            {connections.length === 0 ? (
              <EmptyState message="Connect a GitHub account to browse repositories." />
            ) : filteredGitHubRepositories.length === 0 ? (
              <EmptyState message="No matching GitHub repositories found." />
            ) : (
              filteredGitHubRepositories.map((repository) => {
                const isImported = importedNames.has(
                  repository.full_name.toLowerCase()
                );

                const isImporting =
                  importingId === repository.github_repo_id;

                return (
                  <div
                    key={repository.github_repo_id}
                    className="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-subtle/40"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div className="mt-1 rounded-lg bg-subtle p-2 text-secondary">
                        <Code2 size={19} />
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate font-medium text-primary">
                            {repository.name}
                          </h3>

                          {repository.private ? (
                            <LockKeyhole
                              size={14}
                              className="text-muted"
                            />
                          ) : (
                            <Globe size={14} className="text-muted" />
                          )}

                          {isImported && (
                            <span className="rounded-full bg-green-50 px-2 py-1 text-xs text-green-800">
                              Imported
                            </span>
                          )}
                        </div>

                        <p className="mt-1 truncate text-xs text-secondary">
                          {repository.full_name}
                        </p>

                        <p className="mt-2 line-clamp-2 text-sm text-muted">
                          {repository.description ||
                            "No repository description provided."}
                        </p>

                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                          <span className="inline-flex items-center gap-1">
                            <GitBranch size={13} />
                            {repository.default_branch}
                          </span>

                          <span>
                            Updated{" "}
                            {new Date(
                              repository.updated_at
                            ).toLocaleDateString()}
                          </span>

                          <span>
                            {repository.private ? "Private" : "Public"}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <a
                        href={repository.html_url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-lg border border-border p-2 text-secondary hover:bg-subtle"
                        title="Open on GitHub"
                      >
                        <ExternalLink size={16} />
                      </a>

                      <button
                        onClick={() => handleImport(repository)}
                        disabled={isImported || importingId !== null}
                        className="inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isImporting ? (
                          <LoaderCircle
                            size={15}
                            className="animate-spin"
                          />
                        ) : isImported ? (
                          <Check size={15} />
                        ) : (
                          <Plus size={15} />
                        )}

                        {isImporting
                          ? "Importing"
                          : isImported
                            ? "Imported"
                            : "Import"}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Imported repository list */}
        {activeTab === "imported" && (
          <div className="divide-y divide-border">
            {filteredImportedRepositories.length === 0 ? (
              <EmptyState message="No imported repositories match your search." />
            ) : (
              filteredImportedRepositories.map((repository) => (
                <div
                  key={repository.id}
                  className="flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-subtle/40"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="rounded-lg bg-accent-subtle p-2 text-accent">
                      <FolderGit2 size={19} />
                    </div>

                    <div className="min-w-0">
                      <h3 className="truncate font-medium text-primary">
                        {repository.name}
                      </h3>

                      <p className="mt-1 truncate text-xs text-secondary">
                        {repository.full_name}
                      </p>

                      <p className="mt-2 flex items-center gap-1 text-xs text-muted">
                        <GitBranch size={13} />
                        {repository.default_branch}
                        <span className="mx-1">·</span>
                        {repository.provider}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-5">
                    <div className="text-right">
                      <p className="text-xs text-muted">
                        Criticality / Exposure
                      </p>

                      <p className="mt-1 text-sm font-semibold text-primary">
                        {repository.asset_criticality_score} /{" "}
                        {repository.exposure_score}
                      </p>
                    </div>

                    <span className="rounded-full bg-green-50 px-3 py-1.5 text-xs font-medium text-green-800">
                      <span className="inline-flex items-center gap-1">
                        <Shield size={13} />
                        Managed
                      </span>
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        <div className="border-t border-border bg-subtle/50 px-5 py-3 text-xs text-muted">
          {activeTab === "connected"
            ? `${filteredGitHubRepositories.length} GitHub repositories shown`
            : `${filteredImportedRepositories.length} imported repositories shown`}
        </div>
      </section>
    </div>
  );
}

function SummaryCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number;
  icon: LucideIcon;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm text-secondary">{label}</p>

        <div className="rounded-lg bg-accent-subtle p-2 text-accent">
          <Icon size={18} />
        </div>
      </div>

      <p className="mt-4 text-3xl font-semibold text-primary">{value}</p>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="px-5 py-12 text-center">
      <FolderGit2 size={30} className="mx-auto text-muted" />
      <p className="mt-3 text-sm text-secondary">{message}</p>
    </div>
  );
}
