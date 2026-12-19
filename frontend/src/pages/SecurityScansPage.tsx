
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  LoaderCircle,
  Play,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import {
  dashboardService,
  type Repository,
  type Scan,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "Unable to complete the request. Please try again.";
}

function ExecutionBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase();

  const styles: Record<string, string> = {
    completed: "bg-green-50 text-green-800",
    running: "bg-blue-50 text-blue-800",
    pending: "bg-gray-100 text-gray-700",
    queued: "bg-gray-100 text-gray-700",
    failed: "bg-red-50 text-red-800",
    canceled: "bg-gray-100 text-gray-700",
  };

  const icons: Record<string, typeof CheckCircle2> = {
    completed: CheckCircle2,
    running: LoaderCircle,
    pending: Clock3,
    queued: Clock3,
    failed: XCircle,
    canceled: XCircle,
  };

  const Icon = icons[normalized] || Clock3;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
        styles[normalized] || "bg-gray-100 text-gray-700"
      }`}
    >
      <Icon
        size={14}
        className={normalized === "running" ? "animate-spin" : ""}
      />
      {status}
    </span>
  );
}

function PipelineBadge({ status }: { status: string | null }) {
  if (!status) {
    return (
      <span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs text-gray-600">
        Not evaluated
      </span>
    );
  }

  const passed = status.toLowerCase() === "passed";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium ${
        passed
          ? "bg-green-50 text-green-800"
          : "bg-purple-50 text-purple-800"
      }`}
    >
      {passed ? <ShieldCheck size={14} /> : <ShieldAlert size={14} />}
      {status}
    </span>
  );
}

export default function SecurityScansPage() {
  const {
    selectedOrganizationId,
    selectedOrganization,
    loading: organizationLoading,
  } = useOrganization();

  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepositoryId, setSelectedRepositoryId] =
    useState<number | "">("");

  const [scans, setScans] = useState<Scan[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [startingScan, setStartingScan] = useState(false);

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Prevent old organization requests from updating the current workspace.
  const loadRequestId = useRef(0);

  // Load repositories and scans for the selected organization.
  // Silent mode refreshes data without replacing the existing page.
  const loadWorkspace = useCallback(
    async (
      organizationId: number | null,
      silent = false
    ) => {
      const requestId = ++loadRequestId.current;

      if (organizationId === null) {
        setRepositories([]);
        setScans([]);
        setSelectedRepositoryId("");
        setLoading(false);
        return;
      }

      try {
        if (!silent) {
          setLoading(true);
          setError("");

          // Clear old organization's data while loading a new workspace.
          setRepositories([]);
          setScans([]);
          setSelectedRepositoryId("");
        }

        const repoList =
          await dashboardService.getRepositories(organizationId);

        if (requestId !== loadRequestId.current) return;

        setRepositories(repoList);

        if (repoList.length === 0) {
          setScans([]);
          setSelectedRepositoryId("");
          return;
        }

        // Preserve the selected repository if it still exists.
        setSelectedRepositoryId((currentId) =>
          repoList.some((repository) => repository.id === currentId)
            ? currentId
            : repoList[0].id
        );

        const scanGroups = await Promise.all(
          repoList.map((repository) =>
            dashboardService.getScans(repository.id)
          )
        );

        if (requestId !== loadRequestId.current) return;

        const allScans = scanGroups
          .flat()
          .sort((a, b) => b.id - a.id);

        setScans(allScans);
      } catch (err) {
        if (requestId === loadRequestId.current) {
          setError(getErrorMessage(err));

          // Preserve existing data when a silent refresh fails.
          if (!silent) {
            setRepositories([]);
            setScans([]);
            setSelectedRepositoryId("");
          }
        }
      } finally {
        if (requestId === loadRequestId.current && !silent) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Reload the workspace whenever the sidebar organization changes.
  useEffect(() => {
    if (organizationLoading) return;

    loadWorkspace(selectedOrganizationId);

    return () => {
      loadRequestId.current++;
    };
  }, [
    organizationLoading,
    selectedOrganizationId,
    loadWorkspace,
  ]);

  // Automatically refresh scan statuses while scans are active.
  useEffect(() => {
    const hasActiveScans = scans.some((scan) =>
      ["pending", "queued", "running"].includes(
        scan.status.toLowerCase()
      )
    );

    if (!hasActiveScans || repositories.length === 0) {
      return;
    }

    const organizationRequestId = loadRequestId.current;

    const intervalId = window.setInterval(async () => {
      try {
        const scanGroups = await Promise.all(
          repositories.map((repository) =>
            dashboardService.getScans(repository.id)
          )
        );

        // Ignore responses belonging to an older workspace.
        if (organizationRequestId !== loadRequestId.current) {
          return;
        }

        const updatedScans = scanGroups
          .flat()
          .sort((a, b) => b.id - a.id);

        setScans(updatedScans);
      } catch (err) {
        console.error("Failed to refresh scan statuses:", err);
      }
    }, 5000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [scans, repositories]);

  // Refresh data without triggering the full-page loading state.
  async function handleRefresh() {
    try {
      setRefreshing(true);
      setError("");

      await loadWorkspace(selectedOrganizationId, true);
    } finally {
      setRefreshing(false);
    }
  }

  // Create and execute a full security scan.
  async function handleStartScan() {
    const repositoryId = selectedRepositoryId;

    if (repositoryId === "") {
      setError("Please select a repository first.");
      return;
    }

    try {
      setStartingScan(true);
      setError("");
      setSuccess("");

      const createdScan = await dashboardService.createScan(
        repositoryId,
        "full"
      );

      let executionErrorMessage = "";

      try {
        await dashboardService.executeScan(
          repositoryId,
          createdScan.id
        );

        setSuccess(
          `Scan #${createdScan.id} has been queued successfully.`
        );
      } catch (executionError) {
        executionErrorMessage =
          `Scan #${createdScan.id} was created but execution could not be scheduled: ${getErrorMessage(
            executionError
          )}`;
      }

      await loadWorkspace(selectedOrganizationId);

      // Preserve the execution error after refreshing workspace data.
      if (executionErrorMessage) {
        setSuccess("");
        setError(executionErrorMessage);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setStartingScan(false);
    }
  }

  const selectedRepository = repositories.find(
    (repository) => repository.id === selectedRepositoryId
  );

  const completedCount = scans.filter(
    (scan) => scan.status.toLowerCase() === "completed"
  ).length;

  const runningCount = scans.filter((scan) =>
    ["running", "pending", "queued"].includes(scan.status.toLowerCase())
  ).length;

  const failedCount = scans.filter(
    (scan) => scan.status.toLowerCase() === "failed"
  ).length;

  // Organization context loading.
  if (organizationLoading) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <div className="text-center">
          <LoaderCircle
            size={30}
            className="mx-auto animate-spin text-accent"
          />
          <p className="mt-3 text-sm text-secondary">
            Loading organization workspace...
          </p>
        </div>
      </div>
    );
  }

  // Repository and scan data loading.
  if (loading) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <div className="text-center">
          <LoaderCircle
            size={30}
            className="mx-auto animate-spin text-accent"
          />
          <p className="mt-3 text-sm text-secondary">
            Loading security scan workspace...
          </p>
        </div>
      </div>
    );
  }

  // No organization selected.
  if (selectedOrganizationId === null) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8 text-center">
        <AlertCircle size={30} className="mx-auto text-muted" />

        <h2 className="mt-3 font-semibold text-primary">
          No organization found
        </h2>

        <p className="mt-2 text-sm text-secondary">
          Create an organization before running security scans.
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
            Security / Scanning
          </p>

          <h1 className="mt-2 text-2xl font-semibold text-primary">
            Security Scans
          </h1>

          <p className="mt-1 text-sm text-secondary">
            Run vulnerability scans and monitor pipeline security results.
          </p>

          <p className="mt-2 text-xs font-medium text-accent">
            Organization: {selectedOrganization?.name || "Selected workspace"}
          </p>
        </div>

        <button
          type="button"
          onClick={handleRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-medium text-primary hover:bg-subtle disabled:opacity-60"
        >
          <RefreshCw
            size={16}
            className={refreshing ? "animate-spin" : ""}
          />
          {refreshing ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {/* Summary cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Total scans"
          value={scans.length}
          icon={ScanLine}
        />

        <SummaryCard
          label="Completed"
          value={completedCount}
          icon={CheckCircle2}
        />

        <SummaryCard
          label="Running / Pending"
          value={runningCount}
          icon={Clock3}
        />

        <SummaryCard
          label="Failed"
          value={failedCount}
          icon={XCircle}
        />
      </div>

      {/* Notifications */}
      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <AlertCircle size={18} className="mt-0.5 shrink-0" />

          <span className="flex-1">{error}</span>

          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Dismiss error"
          >
            <XCircle size={16} />
          </button>
        </div>
      )}

      {success && (
        <div className="flex items-start gap-2 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" />

          <span className="flex-1">{success}</span>
        </div>
      )}

      {/* Start scan panel */}
      <section className="rounded-xl border border-border bg-surface p-6">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-accent-subtle p-3 text-accent">
            <ScanLine size={23} />
          </div>

          <div>
            <h2 className="font-semibold text-primary">
              Start a security scan
            </h2>

            <p className="mt-1 text-sm text-secondary">
              Select an imported repository to run the complete security scan.
            </p>
          </div>
        </div>

        {repositories.length === 0 ? (
          <div className="mt-5 rounded-lg border border-border bg-background p-4">
            <p className="text-sm text-secondary">
              No imported repositories are available in this organization.
              Import a GitHub repository first.
            </p>
          </div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
            <div>
              <label
                htmlFor="scan-repository"
                className="mb-2 block text-sm font-medium text-primary"
              >
                Select repository
              </label>

              <select
                id="scan-repository"
                value={selectedRepositoryId}
                onChange={(event) =>
                  setSelectedRepositoryId(Number(event.target.value))
                }
                className="w-full rounded-lg border border-border bg-background px-3 py-3 text-sm text-primary outline-none focus:border-accent"
              >
                {repositories.map((repository) => (
                  <option key={repository.id} value={repository.id}>
                    {repository.full_name}
                  </option>
                ))}
              </select>

              {selectedRepository && (
                <p className="mt-2 text-xs text-secondary">
                  Default branch: {selectedRepository.default_branch}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleStartScan}
              disabled={startingScan || selectedRepositoryId === ""}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-3 text-sm font-medium text-white hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {startingScan ? (
                <LoaderCircle size={17} className="animate-spin" />
              ) : (
                <Play size={17} />
              )}

              {startingScan ? "Starting scan..." : "Start full scan"}
            </button>
          </div>
        )}

        <div className="mt-5 rounded-lg bg-subtle/70 p-3 text-xs text-secondary">
          Full scan uses the existing Gitleaks, Trivy and Semgrep scanning
          workflow configured in your backend.
        </div>
      </section>

      {/* Scan history */}
      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
          <div>
            <h2 className="font-semibold text-primary">
              Scan execution history
            </h2>

            <p className="mt-1 text-xs text-secondary">
              Scan records across this organization's imported repositories.
            </p>
          </div>

          <span className="rounded-lg bg-subtle px-3 py-2 text-xs text-secondary">
            {scans.length} scan records
          </span>
        </div>

        {scans.length === 0 ? (
          <div className="px-5 py-14 text-center">
            <ScanLine size={32} className="mx-auto text-muted" />

            <p className="mt-3 font-medium text-primary">
              No scans have been created yet
            </p>

            <p className="mt-1 text-sm text-secondary">
              Select a repository above to start your first scan.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-subtle text-xs text-secondary">
                <tr>
                  <th className="px-5 py-4 font-medium">Scan ID</th>
                  <th className="px-5 py-4 font-medium">Repository</th>
                  <th className="px-5 py-4 font-medium">Scan type</th>
                  <th className="px-5 py-4 font-medium">Execution</th>
                  <th className="px-5 py-4 font-medium">Pipeline</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {scans.map((scan) => {
                  const repository = repositories.find(
                    (item) => item.id === scan.repository_id
                  );

                  return (
                    <tr
                      key={scan.id}
                      className="hover:bg-subtle/40"
                    >
                      <td className="px-5 py-4 text-sm font-medium text-primary">
                        #{scan.id}
                      </td>

                      <td className="px-5 py-4 text-sm text-secondary">
                        {repository?.name ||
                          `Repository #${scan.repository_id}`}
                      </td>

                      <td className="px-5 py-4 text-sm text-secondary">
                        {scan.scan_type}
                      </td>

                      <td className="px-5 py-4">
                        <ExecutionBadge status={scan.status} />
                      </td>

                      <td className="px-5 py-4">
                        <PipelineBadge status={scan.pipeline_status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="border-t border-border bg-subtle/50 px-5 py-3 text-xs text-muted">
          Pipeline results are recorded separately from execution status.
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
  icon: typeof ScanLine;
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
