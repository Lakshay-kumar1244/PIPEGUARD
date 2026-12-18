import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  Activity,
  RefreshCw,
  AlertCircle,
  Loader2,
  ShieldCheck,
  ShieldAlert,
  Clock3,
  GitBranch,
  Search,
} from "lucide-react";

import {
  dashboardService,
  type Repository,
  type Scan,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";

type ActivityFilter = "all" | "completed" | "failed" | "blocked" | "passed";

export default function ActivityPage() {
  // Use the shared workspace selection from the sidebar.
  const {
    selectedOrganization,
    selectedOrganizationId,
    loading: loadingOrganizations,
  } = useOrganization();

  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);

  const [filter, setFilter] = useState<ActivityFilter>("all");
  const [search, setSearch] = useState("");

  const [loadingActivity, setLoadingActivity] = useState(false);
  const [error, setError] = useState("");

  // Prevent outdated API requests from overwriting newer workspace data.
  const requestId = useRef(0);

  // Load activity for the selected organization.
  const loadActivity = useCallback(async (organizationId: number) => {
    const currentRequest = ++requestId.current;

    try {
      setLoadingActivity(true);
      setError("");

      setRepositories([]);
      setScans([]);

      const repositoryData =
        await dashboardService.getRepositories(organizationId);

      if (currentRequest !== requestId.current) return;

      const scanData = await dashboardService.getAllScans(
        repositoryData.map((repository) => repository.id)
      );

      if (currentRequest !== requestId.current) return;

      setRepositories(repositoryData);
      setScans(scanData);
    } catch (err) {
      if (currentRequest !== requestId.current) return;

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load activity."
      );
    } finally {
      if (currentRequest === requestId.current) {
        setLoadingActivity(false);
      }
    }
  }, []);

  // Reload activity whenever the shared workspace changes.
  useEffect(() => {
    if (selectedOrganizationId === null) {
      requestId.current++;

      setRepositories([]);
      setScans([]);
      setError("");
      setLoadingActivity(false);

      return;
    }

    loadActivity(selectedOrganizationId);

    return () => {
      requestId.current++;
    };
  }, [selectedOrganizationId, loadActivity]);

  // Generate activity items from scan records.
  const activities = useMemo(() => {
    return scans
      .map((scan) => {
        const repository = repositories.find(
          (item) => item.id === scan.repository_id
        );

        let title = "Security scan updated";
        let description = "A security scan is being processed.";
        let category = "running";
        let icon = "activity";

        if (scan.status === "completed") {
          title = "Security scan completed";
          description = `Scan #${scan.id} completed for ${
            repository?.name || "Repository #" + scan.repository_id
          }.`;
          category = "completed";
          icon = "completed";
        } else if (scan.status === "failed") {
          title = "Security scan failed";
          description = `Scan #${scan.id} failed for ${
            repository?.name || "Repository #" + scan.repository_id
          }.`;
          category = "failed";
          icon = "failed";
        } else if (scan.status === "running") {
          title = "Security scan running";
          description = `Scan #${scan.id} is running for ${
            repository?.name || "Repository #" + scan.repository_id
          }.`;
          category = "running";
        } else {
          title = "Security scan created";
          description = `Scan #${scan.id} was created for ${
            repository?.name || "Repository #" + scan.repository_id
          }.`;
          category = "pending";
        }

        return {
          id: scan.id,
          scan,
          repositoryName:
            repository?.name || `Repository #${scan.repository_id}`,
          title,
          description,
          category,
          icon,
        };
      })
      .sort((a, b) => b.id - a.id);
  }, [scans, repositories]);

  // Filter activities by search and selected filter.
  const filteredActivities = useMemo(() => {
    return activities.filter((item) => {
      const searchTerm = search.toLowerCase();

      const matchesSearch =
        item.title.toLowerCase().includes(searchTerm) ||
        item.description.toLowerCase().includes(searchTerm) ||
        item.repositoryName.toLowerCase().includes(searchTerm);

      const matchesFilter =
        filter === "all" ||
        item.category === filter ||
        (filter === "blocked" &&
          item.scan.pipeline_status === "blocked") ||
        (filter === "passed" &&
          item.scan.pipeline_status === "passed");

      return matchesSearch && matchesFilter;
    });
  }, [activities, filter, search]);

  // Activity statistics.
  const completedCount = scans.filter(
    (scan) => scan.status === "completed"
  ).length;

  const failedCount = scans.filter(
    (scan) => scan.status === "failed"
  ).length;

  const blockedCount = scans.filter(
    (scan) => scan.pipeline_status === "blocked"
  ).length;

  const passedCount = scans.filter(
    (scan) => scan.pipeline_status === "passed"
  ).length;

  const pendingOtherCount = scans.filter(
    (scan) =>
      !["passed", "blocked"].includes(scan.pipeline_status || "")
  ).length;

  function getActivityIcon(icon: string) {
    if (icon === "completed") {
      return <ShieldCheck size={19} className="text-accent" />;
    }

    if (icon === "failed") {
      return <AlertCircle size={19} className="text-high" />;
    }

    return <Activity size={19} className="text-secondary" />;
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-secondary">
          Workspace / Monitoring
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-primary">
              Activity
            </h1>

            <p className="mt-1 text-sm text-secondary">
              Monitor security scans and pipeline activity across your
              organization.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedOrganizationId !== null) {
                loadActivity(selectedOrganizationId);
              }
            }}
            disabled={
              loadingActivity ||
              loadingOrganizations ||
              selectedOrganizationId === null
            }
            className="flex items-center gap-2 rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
          >
            <RefreshCw
              size={16}
              className={loadingActivity ? "animate-spin" : ""}
            />
            Refresh Activity
          </button>
        </div>
      </div>

      {/* Current Workspace */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-white p-4">
        <div>
          <p className="text-sm font-semibold text-primary">
            Current Workspace
          </p>

          <p className="mt-1 text-xs text-secondary">
            Activity is automatically displayed for the workspace selected
            in the sidebar.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-background px-4 py-2.5 text-sm font-medium text-primary">
          {loadingOrganizations
            ? "Loading workspace..."
            : selectedOrganization?.name || "No workspace selected"}
        </div>
      </div>

      {/* No Organization State */}
      {!loadingOrganizations &&
        selectedOrganizationId === null && (
          <div className="rounded-xl border border-border bg-white py-12 text-center">
            <Activity size={36} className="mx-auto text-muted" />

            <p className="mt-3 text-sm text-secondary">
              No workspace is available. Create an organization in Settings
              to view activity.
            </p>
          </div>
        )}

      {/* Statistics */}
      {!loadingOrganizations && selectedOrganizationId !== null && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-white p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-secondary">Total Activities</p>
              <Activity size={19} className="text-accent" />
            </div>

            <p className="mt-3 text-3xl font-semibold text-primary">
              {scans.length}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-white p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-secondary">Completed Scans</p>
              <ShieldCheck size={19} className="text-accent" />
            </div>

            <p className="mt-3 text-3xl font-semibold text-primary">
              {completedCount}
            </p>
          </div>

          <div className="rounded-xl border border-border bg-white p-5">
            <div className="flex items-center justify-between">
              <p className="text-sm text-secondary">Failed Scans</p>
              <ShieldAlert size={19} className="text-high" />
            </div>

            <p className="mt-3 text-3xl font-semibold text-primary">
              {failedCount}
            </p>
          </div>
        </div>
      )}

      {/* Activity List */}
      {!loadingOrganizations && selectedOrganizationId !== null && (
        <div className="rounded-xl border border-border bg-white">
          <div className="border-b border-border p-5">
            <h2 className="font-semibold text-primary">
              Recent Activity
            </h2>

            <p className="mt-1 text-sm text-secondary">
              Scan activity and pipeline events.
            </p>
          </div>

          {/* Search and Filters */}
          <div className="flex flex-col gap-3 border-b border-border p-4">
            <div className="relative">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />

              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search activity or repository..."
                className="w-full rounded-lg border border-border bg-background py-2.5 pl-10 pr-3 text-sm outline-none focus:border-accent"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              {(
                [
                  "all",
                  "completed",
                  "failed",
                  "blocked",
                  "passed",
                ] as ActivityFilter[]
              ).map((item) => (
                <button
                  key={item}
                  type="button"
                  onClick={() => setFilter(item)}
                  className={`rounded-lg px-3 py-2 text-xs font-medium capitalize ${
                    filter === item
                      ? "bg-accent text-white"
                      : "border border-border text-secondary hover:bg-subtle"
                  }`}
                >
                  {item}
                </button>
              ))}
            </div>
          </div>

          {/* Loading */}
          {loadingActivity && (
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 size={28} className="animate-spin text-accent" />

              <p className="mt-3 text-sm text-secondary">
                Loading activity...
              </p>
            </div>
          )}

          {/* Error */}
          {!loadingActivity && error && (
            <div className="flex items-center gap-2 p-5 text-sm text-red-700">
              <AlertCircle size={18} />
              {error}
            </div>
          )}

          {/* Empty State */}
          {!loadingActivity &&
            !error &&
            filteredActivities.length === 0 && (
              <div className="flex flex-col items-center justify-center py-12">
                <Clock3 size={36} className="text-muted" />

                <p className="mt-3 text-sm font-medium text-primary">
                  No activity found
                </p>

                <p className="mt-1 text-xs text-secondary">
                  Try changing your filters or search.
                </p>
              </div>
            )}

          {/* Activity Feed */}
          {!loadingActivity &&
            !error &&
            filteredActivities.length > 0 && (
              <div className="divide-y divide-border">
                {filteredActivities.map((item) => (
                  <div
                    key={item.id}
                    className="flex gap-4 p-5"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-subtle">
                      {getActivityIcon(item.icon)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-primary">
                          {item.title}
                        </h3>

                        <span className="rounded-full bg-background px-3 py-1 text-xs font-medium capitalize text-secondary">
                          {item.scan.pipeline_status || item.scan.status}
                        </span>
                      </div>

                      <p className="mt-1 text-sm text-secondary">
                        {item.description}
                      </p>

                      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-muted">
                        <span className="flex items-center gap-1">
                          <GitBranch size={13} />
                          {item.repositoryName}
                        </span>

                        <span>Scan #{item.scan.id}</span>

                        <span className="capitalize">
                          {item.scan.scan_type}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
        </div>
      )}

      {/* Pipeline Summary */}
      {!loadingOrganizations &&
        !loadingActivity &&
        !error &&
        selectedOrganizationId !== null && (
          <div className="rounded-xl border border-border bg-white p-5">
            <h2 className="font-semibold text-primary">
              Pipeline Activity Summary
            </h2>

            <p className="mt-1 text-sm text-secondary">
              Pipeline decisions recorded in scan history.
            </p>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-background p-4">
                <p className="text-sm text-secondary">Passed</p>

                <p className="mt-2 text-2xl font-semibold text-accent">
                  {passedCount}
                </p>
              </div>

              <div className="rounded-lg bg-background p-4">
                <p className="text-sm text-secondary">Blocked</p>

                <p className="mt-2 text-2xl font-semibold text-high">
                  {blockedCount}
                </p>
              </div>

              <div className="rounded-lg bg-background p-4">
                <p className="text-sm text-secondary">Pending / Other</p>

                <p className="mt-2 text-2xl font-semibold text-primary">
                  {pendingOtherCount}
                </p>
              </div>
            </div>
          </div>
        )}
    </div>
  );
}