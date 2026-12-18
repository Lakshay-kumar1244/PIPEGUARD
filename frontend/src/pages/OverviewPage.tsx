
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  FolderGit2,
  LoaderCircle,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from "recharts";

import {
  dashboardService,
  type Repository,
  type Scan,
  type Vulnerability,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";
import { Link } from "react-router-dom";
type DashboardData = {
  repositories: Repository[];
  scans: Scan[];
  vulnerabilities: Vulnerability[];
};

const severityColors: Record<string, string> = {
  critical: "#B8453A",
  high: "#C9702F",
  medium: "#B58A1E",
  low: "#6F8FA3",
  info: "#9A9F93",
};

function StatCard({
  title,
  value,
  description,
  icon: Icon,
}: {
  title: string;
  value: string | number;
  description: string;
  icon: React.ElementType;
}) {
  return (
    <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-secondary">{title}</p>
        <div className="rounded-lg bg-accent-subtle p-2 text-accent">
          <Icon size={19} />
        </div>
      </div>

      <p className="mt-4 text-3xl font-semibold tracking-tight text-primary">
        {value}
      </p>

      <p className="mt-1 text-xs text-muted">{description}</p>
    </div>
  );
}

function StatusLabel({ status }: { status: string | null }) {
  const normalized = status?.toLowerCase() ?? "unknown";

  const styles: Record<string, string> = {
    completed: "bg-green-50 text-green-800",
    passed: "bg-green-50 text-green-800",
    failed: "bg-red-50 text-red-800",
    blocked: "bg-purple-50 text-purple-800",
    running: "bg-blue-50 text-blue-800",
    pending: "bg-gray-100 text-gray-700",
    unknown: "bg-gray-100 text-gray-700",
  };

  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
        styles[normalized] ?? styles.unknown
      }`}
    >
      {normalized === "unknown"
        ? "Not recorded"
        : normalized.charAt(0).toUpperCase() + normalized.slice(1)}
    </span>
  );
}

export default function OverviewPage() {
  const {
    selectedOrganization,
    selectedOrganizationId,
    loading: organizationLoading,
  } = useOrganization();

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadDashboard() {
      if (organizationLoading) return;

      if (selectedOrganizationId === null) {
        setData({
          repositories: [],
          scans: [],
          vulnerabilities: [],
        });
        setLoading(false);
        setError("");
        return;
      }

      try {
        setLoading(true);
        setError("");
        setData(null);

        // Fetch repositories only for the selected organization.
        const allRepositories =
          await dashboardService.getRepositories(selectedOrganizationId);

        if (!active) return;

        // Exclude placeholder records created during API testing.
        const repositories = allRepositories.filter(
          (repository) =>
            repository.name.toLowerCase() !== "string" &&
            repository.full_name.toLowerCase() !== "string"
        );

        // Fetch scans only for the selected organization's repositories.
        const scanResults = await Promise.all(
          repositories.map((repository) =>
            dashboardService.getScans(repository.id)
          )
        );

        if (!active) return;

        const scans = scanResults.flat();

        // Find the latest completed scan for each repository.
        const latestCompletedScans = repositories
          .map((repository) => {
            return scans
              .filter(
                (scan) =>
                  scan.repository_id === repository.id &&
                  scan.status.toLowerCase() === "completed"
              )
              .sort((a, b) => b.id - a.id)[0];
          })
          .filter((scan): scan is Scan => scan !== undefined);

        // Fetch findings only from the latest completed scans.
        const vulnerabilityResults = await Promise.all(
          latestCompletedScans.map((scan) =>
            dashboardService.getVulnerabilities(scan.id)
          )
        );

        if (!active) return;

        const vulnerabilities = vulnerabilityResults.flat();

        setData({
          repositories,
          scans,
          vulnerabilities,
        });
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load dashboard data."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadDashboard();

    return () => {
      active = false;
    };
  }, [selectedOrganizationId, organizationLoading]);

  const statistics = useMemo(() => {
    const vulnerabilities = data?.vulnerabilities ?? [];
    const scans = data?.scans ?? [];

    const openFindings = vulnerabilities.filter(
      (finding) => finding.status?.toLowerCase() === "open"
    );

    const severityCounts = {
      critical: openFindings.filter(
        (finding) => finding.severity.toLowerCase() === "critical"
      ).length,
      high: openFindings.filter(
        (finding) => finding.severity.toLowerCase() === "high"
      ).length,
      medium: openFindings.filter(
        (finding) => finding.severity.toLowerCase() === "medium"
      ).length,
      low: openFindings.filter(
        (finding) => finding.severity.toLowerCase() === "low"
      ).length,
      info: openFindings.filter((finding) =>
        ["info", "informational"].includes(finding.severity.toLowerCase())
      ).length,
    };

    return {
      totalScans: scans.length,
      completedScans: scans.filter(
        (scan) => scan.status.toLowerCase() === "completed"
      ).length,
      failedScans: scans.filter(
        (scan) => scan.status.toLowerCase() === "failed"
      ).length,
      runningScans: scans.filter((scan) =>
        ["running", "pending"].includes(scan.status.toLowerCase())
      ).length,
      openFindings: openFindings.length,
      severityCounts,
    };
  }, [data]);

  const severityChartData = Object.entries(
    statistics.severityCounts
  ).map(([name, value]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    value,
    color: severityColors[name],
  }));

  const recentScans = [...(data?.scans ?? [])]
    .sort((a, b) => b.id - a.id)
    .slice(0, 6);

  const repositoriesByRisk = [...(data?.repositories ?? [])]
    .sort(
      (a, b) =>
        b.asset_criticality_score * 0.5 +
        b.exposure_score * 0.5 -
        (a.asset_criticality_score * 0.5 +
          a.exposure_score * 0.5)
    )
    .slice(0, 5);

  // Wait for the shared organization context.
  if (organizationLoading || loading) {
    return (
      <div className="flex min-h-96 items-center justify-center">
        <div className="text-center">
          <LoaderCircle
            size={30}
            className="mx-auto animate-spin text-accent"
          />
          <p className="mt-3 text-sm text-secondary">
            Loading your security overview...
          </p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-6">
        <div className="flex items-center gap-2 font-semibold text-red-800">
          <AlertCircle size={20} />
          Unable to load security overview
        </div>

        <p className="mt-2 text-sm text-red-700">{error}</p>

        <button
          onClick={() => window.location.reload()}
          className="mt-4 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  if (selectedOrganizationId === null || !selectedOrganization) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8 text-center">
        <FolderGit2 size={32} className="mx-auto text-muted" />

        <h2 className="mt-3 text-lg font-semibold">
          No organization found
        </h2>

        <p className="mt-2 text-sm text-secondary">
          Create an organization before adding repositories and running scans.
        </p>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-8">
      {/* Page heading */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            Security / Overview
          </p>

          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-primary">
            Security Overview
          </h1>

          <p className="mt-1 text-sm text-secondary">
            Monitor your repositories, vulnerabilities and pipeline health.
          </p>
        </div>

        <div className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-secondary">
          {selectedOrganization.name}
        </div>
      </div>

      {/* Statistics */}
      <section>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard
            title="Repositories"
            value={data.repositories.length}
            description="Active repository records"
            icon={FolderGit2}
          />

          <StatCard
            title="Total scans"
            value={statistics.totalScans}
            description={`${statistics.runningScans} pending or running`}
            icon={ScanSearch}
          />

          <StatCard
            title="Open vulnerabilities"
            value={statistics.openFindings}
            description="Findings requiring attention"
            icon={ShieldAlert}
          />

          <StatCard
            title="Completed scans"
            value={statistics.completedScans}
            description={`${statistics.failedScans} failed scans`}
            icon={ShieldCheck}
          />
        </div>
      </section>

      {/* Security analysis */}
      <section className="grid gap-5 xl:grid-cols-2">
        {/* Severity distribution */}
        <div className="rounded-xl border border-border bg-surface p-5">
          <div>
            <h2 className="font-semibold text-primary">
              Vulnerability distribution
            </h2>

            <p className="mt-1 text-xs text-secondary">
              Open findings grouped by severity
            </p>
          </div>

          {statistics.openFindings === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-muted">
              No open vulnerabilities recorded.
            </div>
          ) : (
            <div className="mt-5 flex flex-col items-center gap-5 sm:flex-row">
              <div className="h-56 w-full sm:w-1/2">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={severityChartData.filter(
                        (item) => item.value > 0
                      )}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={55}
                      outerRadius={85}
                      paddingAngle={3}
                    >
                      {severityChartData
                        .filter((item) => item.value > 0)
                        .map((item) => (
                          <Cell key={item.name} fill={item.color} />
                        ))}
                    </Pie>

                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="w-full space-y-3">
                {severityChartData.map((item) => (
                  <div
                    key={item.name}
                    className="flex items-center justify-between text-sm"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: item.color }}
                      />

                      <span className="text-secondary">{item.name}</span>
                    </div>

                    <span className="font-semibold text-primary">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Scan health */}
        <div className="rounded-xl border border-border bg-surface p-5">
          <h2 className="font-semibold text-primary">
            Scan execution health
          </h2>

          <p className="mt-1 text-xs text-secondary">
            Execution results across your repositories
          </p>

          <div className="mt-6 space-y-5">
            {[
              {
                label: "Completed",
                value: statistics.completedScans,
                icon: CheckCircle2,
                color: "#4E8F5F",
              },
              {
                label: "Failed",
                value: statistics.failedScans,
                icon: XCircle,
                color: "#B8453A",
              },
              {
                label: "Pending / Running",
                value: statistics.runningScans,
                icon: Clock3,
                color: "#3E7CA6",
              },
            ].map((item) => {
              const percentage =
                statistics.totalScans > 0
                  ? (item.value / statistics.totalScans) * 100
                  : 0;

              return (
                <div key={item.label}>
                  <div className="mb-2 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-sm text-secondary">
                      <item.icon size={17} style={{ color: item.color }} />
                      {item.label}
                    </div>

                    <span className="text-sm font-semibold">
                      {item.value}
                    </span>
                  </div>

                  <div className="h-2 overflow-hidden rounded-full bg-subtle">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${percentage}%`,
                        backgroundColor: item.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-6 text-xs text-muted">
            Pipeline policy results are shown separately from scan execution
            status.
          </p>
        </div>
      </section>

      {/* Repository risk */}
      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-primary">
              Repository risk profile
            </h2>

            <p className="mt-1 text-xs text-secondary">
              Based on asset criticality and exposure scores
            </p>
          </div>

          <FolderGit2 size={20} className="text-accent" />
        </div>

        {repositoriesByRisk.length === 0 ? (
          <p className="mt-6 text-sm text-muted">
            No repositories available.
          </p>
        ) : (
          <div className="mt-5 space-y-5">
            {repositoriesByRisk.map((repository) => {
              const riskScore =
                (repository.asset_criticality_score +
                  repository.exposure_score) /
                2;

              return (
                <div key={repository.id}>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-primary">
                        {repository.full_name}
                      </p>

                      <p className="text-xs text-muted">
                        Criticality: {repository.asset_criticality_score}
                        {" · "}
                        Exposure: {repository.exposure_score}
                      </p>
                    </div>

                    <span className="text-sm font-semibold text-primary">
                      {riskScore.toFixed(0)}/100
                    </span>
                  </div>

                  <div className="h-2 overflow-hidden rounded-full bg-subtle">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{
                        width: `${Math.min(100, Math.max(0, riskScore))}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent scans */}
      <section className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="flex items-center justify-between border-b border-border p-5">
          <div>
            <h2 className="font-semibold text-primary">
              Recent scan activity
            </h2>

            <p className="mt-1 text-xs text-secondary">
              Latest scan records across this organization's repositories
            </p>
          </div>

          <Link
            to="/scans"
            className="flex items-center gap-2 text-sm font-medium text-accent hover:underline"
          >
            View scans <ArrowRight size={16} />
          </Link>


        </div>

        {recentScans.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted">
            No scans have been created yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="bg-subtle text-xs text-secondary">
                <tr>
                  <th className="px-5 py-3 font-medium">Scan ID</th>
                  <th className="px-5 py-3 font-medium">Repository</th>
                  <th className="px-5 py-3 font-medium">Scan type</th>
                  <th className="px-5 py-3 font-medium">Execution</th>
                  <th className="px-5 py-3 font-medium">Pipeline</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-border">
                {recentScans.map((scan) => {
                  const repository = data.repositories.find(
                    (item) => item.id === scan.repository_id
                  );

                  return (
                    <tr key={scan.id} className="hover:bg-subtle/50">
                      <td className="px-5 py-4 font-medium">
                        #{scan.id}
                      </td>

                      <td className="px-5 py-4 text-secondary">
                        {repository?.name ?? `Repository ${scan.repository_id}`}
                      </td>

                      <td className="px-5 py-4 text-secondary">
                        {scan.scan_type}
                      </td>

                      <td className="px-5 py-4">
                        <StatusLabel status={scan.status} />
                      </td>

                      <td className="px-5 py-4">
                        <StatusLabel status={scan.pipeline_status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
