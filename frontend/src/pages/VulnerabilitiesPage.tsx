import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Search,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Bug,
  ChevronDown,
  X,
  Activity,
  Target,
  Gauge,
  LoaderCircle,
} from "lucide-react";

import {
  dashboardService,
  type Vulnerability,
  type Repository,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";

interface VulnerabilityRow extends Vulnerability {
  scan_id: number;
  repository_name: string;
  risk_score: number | null;
  risk_level: string | null;
  exploitability_score: number | null;
  asset_criticality_score: number | null;
  exposure_score: number | null;
}

const severityStyles: Record<string, string> = {
  critical: "bg-[#F8E6E3] text-[#9A3329]",
  high: "bg-[#F9EADB] text-[#96511C]",
  medium: "bg-[#F6EDCF] text-[#7A5C0E]",
  low: "bg-[#E4EEF3] text-[#3F6177]",
  info: "bg-[#ECEAE4] text-[#5F6659]",
};

const severityDot: Record<string, string> = {
  critical: "bg-[#B8453A]",
  high: "bg-[#C9702F]",
  medium: "bg-[#B58A1E]",
  low: "bg-[#6F8FA3]",
  info: "bg-[#9A9F93]",
};

const riskStyles: Record<string, string> = {
  critical: "bg-[#F8E6E3] text-[#9A3329]",
  high: "bg-[#F9EADB] text-[#96511C]",
  medium: "bg-[#F6EDCF] text-[#7A5C0E]",
  low: "bg-[#E4EEF3] text-[#3F6177]",
};

function SeverityBadge({ severity }: { severity: string }) {
  const normalized = severity.toLowerCase();
  const style = severityStyles[normalized] ?? severityStyles.info;
  const dot = severityDot[normalized] ?? severityDot.info;

  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-medium capitalize ${style}`}
    >
      <span className={`h-2 w-2 rounded-full ${dot}`} />
      {severity}
    </span>
  );
}

function RiskBadge({ riskLevel }: { riskLevel?: string | null }) {
  if (!riskLevel) {
    return (
      <span className="text-sm text-muted">Not available</span>
    );
  }

  const normalized = riskLevel.toLowerCase();
  const style = riskStyles[normalized] ?? "bg-subtle text-secondary";

  return (
    <span
      className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold capitalize ${style}`}
    >
      {riskLevel}
    </span>
  );
}

function DetailItem({
  label,
  value,
}: {
  label: string;
  value: string | number | null | undefined;
}) {
  return (
    <div>
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 break-words text-sm font-medium text-primary">
        {value ?? "Not available"}
      </p>
    </div>
  );
}

export default function VulnerabilitiesPage() {
  const {
    selectedOrganization,
    selectedOrganizationId,
    loading: organizationLoading,
  } = useOrganization();

  const [rows, setRows] = useState<VulnerabilityRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [selectedFinding, setSelectedFinding] =
    useState<VulnerabilityRow | null>(null);

  // Prevent older organization requests from updating the current workspace.
  const loadRequestId = useRef(0);

  // Load vulnerability findings for the selected organization only.
  const loadVulnerabilities = useCallback(
    async (organizationId: number | null) => {
      const requestId = ++loadRequestId.current;

      if (organizationId === null) {
        setRows([]);
        setSelectedFinding(null);
        setLoading(false);
        return;
      }

      setLoading(true);
      setError("");
      setRows([]);
      setSelectedFinding(null);

      try {
        // Get repositories belonging to the selected organization.
        const repositories: Repository[] =
          await dashboardService.getRepositories(organizationId);

        if (requestId !== loadRequestId.current) return;

        if (repositories.length === 0) {
          setRows([]);
          return;
        }

        // Fetch scans for all repositories.
        const scanGroups = await Promise.all(
          repositories.map((repository) =>
            dashboardService.getScans(repository.id)
          )
        );

        if (requestId !== loadRequestId.current) return;

        // Collect all completed scans with their repository names.
        const completedScans = repositories.flatMap(
          (repository, index) =>
            scanGroups[index]
              .filter(
                (scan) => scan.status.toLowerCase() === "completed"
              )
              .map((scan) => ({
                scan,
                repository_name: repository.full_name,
              }))
        );

        // Sort scans by ID: newest first.
        completedScans.sort((a, b) => b.scan.id - a.scan.id);

        // Fetch findings from every completed scan.
        const vulnerabilityGroups = await Promise.all(
          completedScans.map(async ({ scan, repository_name }) => {
            const findings =
              await dashboardService.getVulnerabilities(scan.id);

            return findings.map((finding) => ({
              ...finding,
              scan_id: scan.id,
              repository_name,
              risk_score: finding.risk_score ?? null,
              risk_level: finding.risk_level ?? null,
              exploitability_score:
                finding.exploitability_score ?? null,
              asset_criticality_score:
                finding.asset_criticality_score ?? null,
              exposure_score: finding.exposure_score ?? null,
            }));
          })
        );

        if (requestId !== loadRequestId.current) return;

        // Sort findings by Scan ID, then Finding ID.
        const allFindings = vulnerabilityGroups
          .flat()
          .sort(
            (a, b) =>
              b.scan_id - a.scan_id || b.id - a.id
          );

        setRows(allFindings);
      } catch (err) {
        console.error("Failed to load vulnerabilities:", err);

        if (requestId === loadRequestId.current) {
          const message =
            err instanceof Error
              ? err.message
              : "Unable to load vulnerability data. Please try again.";

          setError(message);
        }
      } finally {
        if (requestId === loadRequestId.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  // Reload findings whenever the selected organization changes.
  useEffect(() => {
    if (organizationLoading) return;

    loadVulnerabilities(selectedOrganizationId);

    return () => {
      loadRequestId.current++;
    };
  }, [
    organizationLoading,
    selectedOrganizationId,
    loadVulnerabilities,
  ]);

  // Search and filter findings.
  const filteredRows = useMemo(() => {
    return rows.filter((finding) => {
      const query = search.toLowerCase();

      const matchesSearch =
        finding.title.toLowerCase().includes(query) ||
        finding.repository_name.toLowerCase().includes(query) ||
        (finding.cve_id ?? "").toLowerCase().includes(query) ||
        finding.scanner.toLowerCase().includes(query);

      const matchesSeverity =
        severityFilter === "all" ||
        finding.severity.toLowerCase() === severityFilter;

      const matchesStatus =
        statusFilter === "all" ||
        finding.status.toLowerCase() === statusFilter;

      return matchesSearch && matchesSeverity && matchesStatus;
    });
  }, [rows, search, severityFilter, statusFilter]);

  const openFindings = rows.filter(
    (finding) => finding.status.toLowerCase() === "open"
  );

  const countSeverity = (severity: string) =>
    openFindings.filter(
      (finding) => finding.severity.toLowerCase() === severity
    ).length;

  const summaryCards = [
    {
      label: "Open vulnerabilities",
      value: openFindings.length,
      icon: ShieldAlert,
      color: "text-[#96511C]",
      background: "bg-[#F9EADB]",
    },
    {
      label: "Critical",
      value: countSeverity("critical"),
      icon: AlertTriangle,
      color: "text-[#9A3329]",
      background: "bg-[#F8E6E3]",
    },
    {
      label: "High",
      value: countSeverity("high"),
      icon: Bug,
      color: "text-[#96511C]",
      background: "bg-[#F9EADB]",
    },
    {
      label: "Medium",
      value: countSeverity("medium"),
      icon: ShieldCheck,
      color: "text-[#7A5C0E]",
      background: "bg-[#F6EDCF]",
    },
  ];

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

  // No organization selected.
  if (selectedOrganizationId === null) {
    return (
      <div className="rounded-xl border border-border bg-surface p-8 text-center">
        <AlertTriangle size={30} className="mx-auto text-muted" />

        <h2 className="mt-3 font-semibold text-primary">
          No organization selected
        </h2>

        <p className="mt-2 text-sm text-secondary">
          Create or select an organization to view vulnerability findings.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {/* Page heading */}
      <section className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            Security / Vulnerabilities
          </p>

          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-primary">
            Vulnerability Management
          </h1>

          <p className="mt-1 text-sm text-secondary">
            Review security findings, prioritize risks and track remediation.
          </p>

          <p className="mt-2 text-xs font-medium text-accent">
            Organization: {selectedOrganization?.name || "Selected workspace"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadVulnerabilities(selectedOrganizationId)}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-surface px-4 py-2.5 text-sm font-medium text-secondary transition hover:bg-subtle disabled:opacity-50"
        >
          <RefreshCw
            size={16}
            className={loading ? "animate-spin" : ""}
          />
          Refresh
        </button>
      </section>

      {/* Error message */}
      {error && (
        <div className="rounded-lg border border-[#F0CECA] bg-[#F8E6E3] p-4 text-sm text-[#9A3329]">
          {error}
        </div>
      )}

      {/* Summary cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((card) => {
          const Icon = card.icon;

          return (
            <div
              key={card.label}
              className="rounded-xl border border-border bg-surface p-5 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-secondary">
                  {card.label}
                </p>

                <span
                  className={`rounded-lg p-2 ${card.background} ${card.color}`}
                >
                  <Icon size={19} />
                </span>
              </div>

              <p className="mt-3 text-3xl font-semibold tabular-nums text-primary">
                {loading ? "—" : card.value}
              </p>
            </div>
          );
        })}
      </section>

      {/* Security findings table */}
      <section className="overflow-hidden rounded-xl border border-border bg-surface shadow-sm">
        <div className="border-b border-border p-5">
          <h2 className="font-semibold text-primary">
            Security findings
          </h2>

          <p className="mt-1 text-sm text-secondary">
            Vulnerabilities detected by Gitleaks, Trivy and Semgrep.
          </p>

          {/* Search and filters */}
          <div className="mt-5 flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search
                size={17}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />

              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search title, repository, CVE or scanner..."
                className="w-full rounded-lg border border-border bg-background py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-accent"
              />
            </div>

            <div className="relative">
              <select
                value={severityFilter}
                onChange={(event) => setSeverityFilter(event.target.value)}
                className="w-full appearance-none rounded-lg border border-border bg-background py-2.5 pl-3 pr-9 text-sm outline-none focus:border-accent lg:w-44"
              >
                <option value="all">All severities</option>
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
                <option value="info">Info</option>
              </select>

              <ChevronDown
                size={15}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
              />
            </div>

            <div className="relative">
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="w-full appearance-none rounded-lg border border-border bg-background py-2.5 pl-3 pr-9 text-sm outline-none focus:border-accent lg:w-40"
              >
                <option value="all">All statuses</option>
                <option value="open">Open</option>
                <option value="resolved">Resolved</option>
                <option value="ignored">Ignored</option>
              </select>

              <ChevronDown
                size={15}
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted"
              />
            </div>
          </div>
        </div>

        {/* Findings table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[950px] text-left text-sm">
            <thead className="bg-subtle text-xs font-semibold uppercase tracking-wide text-secondary">
              <tr>
                <th className="px-5 py-4">Finding</th>
                <th className="px-5 py-4">Repository</th>
                <th className="px-5 py-4">Scan ID</th>
                <th className="px-5 py-4">Scanner</th>
                <th className="px-5 py-4">Severity</th>
                <th className="px-5 py-4">CVSS</th>
                <th className="px-5 py-4">Status</th>
                <th className="px-5 py-4">Details</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-secondary"
                  >
                    Loading vulnerability findings...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-12 text-center text-secondary"
                  >
                    No vulnerability findings match your filters.
                  </td>
                </tr>
              ) : (
                filteredRows.map((finding) => (
                  <tr
                    key={finding.id}
                    className="transition hover:bg-background"
                  >
                    <td className="max-w-xs px-5 py-4">
                      <p className="font-medium text-primary">
                        {finding.title}
                      </p>

                      <p className="mt-1 text-xs text-muted">
                        {finding.cve_id || finding.file_path || "No reference"}
                      </p>
                    </td>

                    <td className="px-5 py-4 text-secondary">
                      {finding.repository_name}
                    </td>

                    <td className="px-5 py-4 text-secondary">
                      #{finding.scan_id}
                    </td>

                    <td className="px-5 py-4">
                      <span className="rounded-md bg-subtle px-2 py-1 text-xs font-medium capitalize text-secondary">
                        {finding.scanner}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <SeverityBadge severity={finding.severity} />
                    </td>

                    <td className="px-5 py-4 tabular-nums text-secondary">
                      {finding.cvss_score ?? "—"}
                    </td>

                    <td className="px-5 py-4">
                      <span className="rounded-full bg-subtle px-3 py-1 text-xs font-medium capitalize text-secondary">
                        {finding.status}
                      </span>
                    </td>

                    <td className="px-5 py-4">
                      <button
                        type="button"
                        onClick={() => setSelectedFinding(finding)}
                        className="font-medium text-accent hover:underline"
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-border px-5 py-4 text-xs text-muted">
          Showing {filteredRows.length} of {rows.length} findings
        </div>
      </section>

      {/* Vulnerability details modal */}
      {selectedFinding && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setSelectedFinding(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vulnerability-modal-title"
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted">
                  Vulnerability details
                </p>

                <h2
                  id="vulnerability-modal-title"
                  className="mt-1 text-lg font-semibold text-primary"
                >
                  {selectedFinding.title}
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setSelectedFinding(null)}
                aria-label="Close vulnerability details"
                className="rounded-lg border border-border p-2 text-secondary hover:bg-subtle"
              >
                <X size={17} />
              </button>
            </div>

            {/* Severity and risk badges */}
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <SeverityBadge severity={selectedFinding.severity} />

              <RiskBadge riskLevel={selectedFinding.risk_level} />

              <span className="rounded-full bg-subtle px-3 py-1 text-xs capitalize text-secondary">
                {selectedFinding.status}
              </span>
            </div>

            {/* Risk overview */}
            <div className="mt-6">
              <div className="mb-3 flex items-center gap-2">
                <Gauge size={17} className="text-accent" />
                <h3 className="text-sm font-semibold text-primary">
                  Risk assessment
                </h3>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border border-border bg-background p-4">
                  <p className="text-xs text-muted">
                    Overall risk score
                  </p>

                  <p className="mt-2 text-3xl font-semibold tabular-nums text-primary">
                    {selectedFinding.risk_score != null
                      ? selectedFinding.risk_score.toFixed(1)
                      : "—"}
                    <span className="ml-1 text-sm font-normal text-muted">
                      / 100
                    </span>
                  </p>

                  {selectedFinding.risk_score != null && (
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-subtle">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.max(0, selectedFinding.risk_score)
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-border bg-background p-4">
                  <p className="text-xs text-muted">
                    Risk classification
                  </p>

                  <div className="mt-3">
                    <RiskBadge riskLevel={selectedFinding.risk_level} />
                  </div>
                </div>
              </div>
            </div>

            {/* Finding information */}
            <div className="mt-6">
              <div className="mb-3 flex items-center gap-2">
                <Activity size={17} className="text-accent" />
                <h3 className="text-sm font-semibold text-primary">
                  Finding information
                </h3>
              </div>

              <div className="grid gap-5 rounded-lg border border-border p-4 sm:grid-cols-2">
                <DetailItem
                  label="Repository"
                  value={selectedFinding.repository_name}
                />

                <DetailItem
                  label="Scanner"
                  value={selectedFinding.scanner}
                />

                <DetailItem
                  label="CVE"
                  value={selectedFinding.cve_id || "Not applicable"}
                />

                <DetailItem
                  label="CVSS score"
                  value={selectedFinding.cvss_score}
                />

                <DetailItem
                  label="File path"
                  value={selectedFinding.file_path}
                />

                <DetailItem
                  label="Line number"
                  value={selectedFinding.line_number}
                />
              </div>
            </div>

            {/* Contextual risk factors */}
            <div className="mt-6">
              <div className="mb-3 flex items-center gap-2">
                <Target size={17} className="text-accent" />
                <h3 className="text-sm font-semibold text-primary">
                  Contextual risk factors
                </h3>
              </div>

              <div className="grid gap-5 rounded-lg border border-border p-4 sm:grid-cols-3">
                <DetailItem
                  label="Exploitability score"
                  value={selectedFinding.exploitability_score}
                />

                <DetailItem
                  label="Asset criticality"
                  value={selectedFinding.asset_criticality_score}
                />

                <DetailItem
                  label="Exposure score"
                  value={selectedFinding.exposure_score}
                />
              </div>
            </div>

            {/* Description */}
            <div className="mt-6">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-secondary">
                Description
              </h3>

              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-secondary">
                {selectedFinding.description || "No description available."}
              </p>
            </div>

            {/* Remediation */}
            <div className="mt-5 rounded-lg border border-border bg-background p-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={17} className="text-accent" />
                <h3 className="text-xs font-semibold uppercase tracking-wide text-secondary">
                  Recommended remediation
                </h3>
              </div>

              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-primary">
                {selectedFinding.remediation ||
                  "No remediation guidance available."}
              </p>
            </div>

            {/* Close button */}
            <div className="mt-6 flex justify-end">
              <button
                type="button"
                onClick={() => setSelectedFinding(null)}
                className="rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-white transition hover:bg-accent-hover"
              >
                Close details
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}