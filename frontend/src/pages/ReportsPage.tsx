import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FileBarChart,
  RefreshCw,
  AlertCircle,
  Loader2,
  ShieldCheck,
  AlertTriangle,
  Activity,
  Server,
} from "lucide-react";

import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

import {
  dashboardService,
  type Repository,
  type Scan,
  type Vulnerability,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

const SEVERITY_COLORS: Record<string, string> = {
  Critical: "#570d06",
  High: "#C9702F",
  Medium: "#B58A1E",
  Low: "#6F8FA3",
  Unknown: "#9A9F93",
};

export default function ReportsPage() {
  // Shared organization selection
  const {
    selectedOrganization,
    selectedOrganizationId,
    loading: loadingOrganizations,
  } = useOrganization();

  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [scans, setScans] = useState<Scan[]>([]);
  const [vulnerabilities, setVulnerabilities] = useState<Vulnerability[]>([]);

  const [loadingReports, setLoadingReports] = useState(false);
  const [error, setError] = useState("");

  // Repository filter
  const [selectedRepositoryId, setSelectedRepositoryId] = useState<
    number | "all"
  >("all");

  // Prevent an older request from overwriting data for a newer workspace.
  const requestId = useRef(0);

  // Load reports for the selected organization
  const loadReportData = useCallback(async (organizationId: number) => {
    const currentRequest = ++requestId.current;

    try {
      setLoadingReports(true);
      setError("");

      setRepositories([]);
      setScans([]);
      setVulnerabilities([]);

      const repositoryData =
        await dashboardService.getRepositories(organizationId);

      if (currentRequest !== requestId.current) return;

      const scanData = await dashboardService.getAllScans(
        repositoryData.map((repository) => repository.id)
      );

      if (currentRequest !== requestId.current) return;

      const vulnerabilityData =
        await dashboardService.getAllVulnerabilities(
          scanData.map((scan) => scan.id)
        );

      if (currentRequest !== requestId.current) return;

      setRepositories(repositoryData);
      setScans(scanData);
      setVulnerabilities(vulnerabilityData);
    } catch (err) {
      if (currentRequest !== requestId.current) return;

      setError(
        err instanceof Error
          ? err.message
          : "Unable to generate security reports."
      );
    } finally {
      if (currentRequest === requestId.current) {
        setLoadingReports(false);
      }
    }
  }, []);

  // Automatically reload reports whenever the shared workspace changes.
  useEffect(() => {
    if (selectedOrganizationId === null) {
      requestId.current++;

      setRepositories([]);
      setScans([]);
      setVulnerabilities([]);
      setSelectedRepositoryId("all");
      setError("");
      setLoadingReports(false);

      return;
    }

    // Reset repository filter when organization changes.
    setSelectedRepositoryId("all");

    loadReportData(selectedOrganizationId);

    return () => {
      requestId.current++;
    };
  }, [selectedOrganizationId, loadReportData]);

  // Filter repositories
  const filteredRepositories = useMemo(() => {
    if (selectedRepositoryId === "all") {
      return repositories;
    }

    return repositories.filter(
      (repository) => repository.id === selectedRepositoryId
    );
  }, [repositories, selectedRepositoryId]);

  // Filter scans
  const filteredScans = useMemo(() => {
    if (selectedRepositoryId === "all") {
      return scans;
    }

    return scans.filter(
      (scan) => scan.repository_id === selectedRepositoryId
    );
  }, [scans, selectedRepositoryId]);

  // Filter vulnerabilities using the selected repository's scan IDs.
  const filteredVulnerabilities = useMemo(() => {
    const selectedScanIds = new Set(
      filteredScans.map((scan) => scan.id)
    );

    return vulnerabilities.filter((vulnerability) =>
      selectedScanIds.has(vulnerability.scan_job_id)
    );
  }, [vulnerabilities, filteredScans]);

  // Calculate report statistics
  const statistics = useMemo(() => {
    const severityCounts = {
      Critical: 0,
      High: 0,
      Medium: 0,
      Low: 0,
      Unknown: 0,
    };

    const scannerCounts: Record<string, number> = {};

    filteredVulnerabilities.forEach((vulnerability) => {
      const severity = vulnerability.severity?.toLowerCase();

      if (severity === "critical") {
        severityCounts.Critical++;
      } else if (severity === "high") {
        severityCounts.High++;
      } else if (severity === "medium") {
        severityCounts.Medium++;
      } else if (severity === "low") {
        severityCounts.Low++;
      } else {
        severityCounts.Unknown++;
      }

      const scanner = vulnerability.scanner || "Unknown";
      scannerCounts[scanner] = (scannerCounts[scanner] || 0) + 1;
    });

    const completedScans = filteredScans.filter(
      (scan) => scan.status === "completed"
    ).length;

    const failedScans = filteredScans.filter(
      (scan) => scan.status === "failed"
    ).length;

    const blockedScans = filteredScans.filter(
      (scan) => scan.pipeline_status === "blocked"
    ).length;

    const passedScans = filteredScans.filter(
      (scan) => scan.pipeline_status === "passed"
    ).length;

    return {
      totalRepositories: filteredRepositories.length,
      totalScans: filteredScans.length,
      completedScans,
      failedScans,
      blockedScans,
      passedScans,
      totalVulnerabilities: filteredVulnerabilities.length,
      severityCounts,
      scannerCounts,
    };
  }, [
    filteredRepositories,
    filteredScans,
    filteredVulnerabilities,
  ]);

  // Severity chart data
  const severityData = Object.entries(statistics.severityCounts)
    .filter(([, count]) => count > 0)
    .map(([name, value]) => ({
      name,
      value,
    }));

  // Scanner chart data
  const scannerData = Object.entries(statistics.scannerCounts).map(
    ([name, count]) => ({
      name,
      findings: count,
    })
  );

  // Export report as CSV
  function handleExportCSV() {
    const headers = [
      "Record Type",
      "Scan ID",
      "Repository",
      "Scan Type",
      "Scan Status",
      "Pipeline Status",
      "Vulnerability ID",
      "Fingerprint",
      "Scanner",
      "Title",
      "Severity",
      "Risk Score",
      "Risk Level",
      "CVE ID",
      "CVSS Score",
      "File Path",
      "Line Number",
      "Remediation",
      "Finding Status",
    ];

    const rows: (string | number)[][] = [];

    // Export only filtered scans
    filteredScans.forEach((scan) => {
      const repository = repositories.find(
        (item) => item.id === scan.repository_id
      );

      rows.push([
        "Scan",
        scan.id,
        repository?.name || "",
        scan.scan_type,
        scan.status,
        scan.pipeline_status || "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
    });

    // Export only filtered vulnerabilities
    filteredVulnerabilities.forEach((vulnerability) => {
      const scan = filteredScans.find(
        (item) => item.id === vulnerability.scan_job_id
      );

      const repository = repositories.find(
        (item) => item.id === scan?.repository_id
      );

      rows.push([
        "Vulnerability",
        vulnerability.scan_job_id,
        repository?.name || "",
        scan?.scan_type || "",
        scan?.status || "",
        scan?.pipeline_status || "",
        vulnerability.id,
        vulnerability.fingerprint,
        vulnerability.scanner,
        vulnerability.title,
        vulnerability.severity,
        vulnerability.risk_score ?? "",
        vulnerability.risk_level || "",
        vulnerability.cve_id || "",
        vulnerability.cvss_score ?? "",
        vulnerability.file_path || "",
        vulnerability.line_number ?? "",
        vulnerability.remediation || "",
        vulnerability.status,
      ]);
    });


    const escapeCSV = (value: string | number) => {
      const text = String(value);

      // Prevent spreadsheet formula injection in untrusted text fields.
      const safeValue =
        typeof value === "string" && /^[\t\r ]*[=+\-@]/.test(value)
          ? `'${value}`
          : text;

      return `"${safeValue.replace(/"/g, '""')}"`;
    };
    const csvContent = [
      headers.map(escapeCSV).join(","),
      ...rows.map((row) => row.map(escapeCSV).join(",")),
    ].join("\r\n");

    const blob = new Blob(["\uFEFF" + csvContent], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "pipeguard-security-report.csv";
    link.click();

    URL.revokeObjectURL(url);
  }

  // Export report as JSON
  function handleExportJSON() {
    const selectedRepository =
      selectedRepositoryId === "all"
        ? "All Repositories"
        : repositories.find(
            (repository) => repository.id === selectedRepositoryId
          )?.full_name || "Selected Repository";

    const report = {
      report_name: "PIPEGUARD Security Assessment Report",
      generated_at: new Date().toISOString(),
      organization: selectedOrganization,
      selected_repository: selectedRepository,

      summary: {
        total_repositories: statistics.totalRepositories,
        total_scans: statistics.totalScans,
        completed_scans: statistics.completedScans,
        failed_scans: statistics.failedScans,
        passed_scans: statistics.passedScans,
        blocked_scans: statistics.blockedScans,
        total_vulnerabilities: statistics.totalVulnerabilities,
        severity_distribution: statistics.severityCounts,
        scanner_distribution: statistics.scannerCounts,
      },

      repositories: filteredRepositories,
      scans: filteredScans,
      vulnerabilities: filteredVulnerabilities,
    };

    const jsonContent = JSON.stringify(report, null, 2);

    const blob = new Blob([jsonContent], {
      type: "application/json",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "pipeguard-security-report.json";
    link.click();

    URL.revokeObjectURL(url);
  }

  // Export report as PDF
  function handleExportPDF() {
    const doc = new jsPDF();

    const selectedRepository =
      selectedRepositoryId === "all"
        ? "All Repositories"
        : repositories.find(
            (repository) => repository.id === selectedRepositoryId
          )?.full_name || "Selected Repository";

    // Report heading
    doc.setFontSize(20);
    doc.setTextColor(43, 47, 42);
    doc.text("PIPEGUARD", 14, 20);

    doc.setFontSize(14);
    doc.text("Security Assessment Report", 14, 30);

    doc.setFontSize(10);
    doc.setTextColor(100, 100, 100);

    doc.text(
      `Organization: ${selectedOrganization?.name || "Unknown"}`,
      14,
      40
    );

    doc.text(`Repository: ${selectedRepository}`, 14, 47);

    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 54);

    // Summary statistics
    autoTable(doc, {
      startY: 62,
      head: [["Metric", "Result"]],
      body: [
        ["Total Repositories", statistics.totalRepositories],
        ["Total Scans", statistics.totalScans],
        ["Completed Scans", statistics.completedScans],
        ["Failed Scans", statistics.failedScans],
        ["Passed Pipelines", statistics.passedScans],
        ["Blocked Pipelines", statistics.blockedScans],
        ["Total Vulnerabilities", statistics.totalVulnerabilities],
      ],
      theme: "grid",
      headStyles: { fillColor: [47, 111, 107] },
    });

    // Severity distribution
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 10,
      head: [["Severity", "Findings"]],
      body: Object.entries(statistics.severityCounts).map(
        ([severity, count]) => [severity, count]
      ),
      theme: "grid",
      headStyles: { fillColor: [47, 111, 107] },
    });

    // Scanner distribution
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 10,
      head: [["Scanner", "Findings"]],
      body: Object.entries(statistics.scannerCounts).map(
        ([scanner, count]) => [scanner, count]
      ),
      theme: "grid",
      headStyles: { fillColor: [47, 111, 107] },
    });

    // Vulnerability details
    autoTable(doc, {
      startY: (doc as any).lastAutoTable.finalY + 10,
      head: [["ID", "Scanner", "Title", "Severity", "Risk Score", "Status"]],
      body: filteredVulnerabilities.map((vulnerability) => [
        vulnerability.id,
        vulnerability.scanner,
        vulnerability.title,
        vulnerability.severity,
        vulnerability.risk_score ?? "N/A",
        vulnerability.status,
      ]),
      theme: "striped",
      headStyles: { fillColor: [47, 111, 107] },
      styles: { fontSize: 7, cellPadding: 2 },
      columnStyles: {
        2: { cellWidth: 65 },
      },
    });

    // Footer
    const pageCount = doc.getNumberOfPages();

    for (let page = 1; page <= pageCount; page++) {
      doc.setPage(page);
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);

      doc.text(
        `PIPEGUARD Security Report | Page ${page} of ${pageCount}`,
        14,
        290
      );
    }

    doc.save("pipeguard-security-report.pdf");
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-secondary">
          Workspace / Analytics
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-primary">
              Reports & Analytics
            </h1>

            <p className="mt-1 text-sm text-secondary">
              Analyze security scans, vulnerabilities and pipeline results.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={loadingReports || selectedOrganizationId === null}
              className="rounded-lg border border-border px-3 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
            >
              Export CSV
            </button>

            <button
              type="button"
              onClick={handleExportJSON}
              disabled={loadingReports || selectedOrganizationId === null}
              className="rounded-lg border border-border px-3 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
            >
              Export JSON
            </button>

            <button
              type="button"
              onClick={handleExportPDF}
              disabled={loadingReports || selectedOrganizationId === null}
              className="rounded-lg border border-border px-3 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
            >
              Export PDF
            </button>

            <button
              type="button"
              onClick={() => {
                if (selectedOrganizationId !== null) {
                  loadReportData(selectedOrganizationId);
                }
              }}
              disabled={loadingReports || selectedOrganizationId === null}
              className="flex items-center gap-2 rounded-lg border border-border px-3 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
            >
              <RefreshCw
                size={16}
                className={loadingReports ? "animate-spin" : ""}
              />
              Refresh Reports
            </button>
          </div>
        </div>
      </div>

      {/* Current Workspace and Repository Filter */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-white p-4">
        <div>
          <p className="text-sm font-semibold text-primary">
            Current Workspace
          </p>

          <p className="mt-1 text-xs text-secondary">
            Select a repository to view its individual security reports.
          </p>

          <p className="mt-1 text-xs text-secondary">
            {loadingOrganizations
              ? "Loading workspace..."
              : selectedOrganization?.name || "No workspace selected"}
          </p>
        </div>

        <div className="min-w-56">
          <label
            htmlFor="report-repository"
            className="mb-2 block text-xs font-medium text-secondary"
          >
            Filter by Repository
          </label>

          <select
            id="report-repository"
            value={selectedRepositoryId}
            onChange={(event) =>
              setSelectedRepositoryId(
                event.target.value === "all"
                  ? "all"
                  : Number(event.target.value)
              )
            }
            disabled={loadingReports || repositories.length === 0}
            className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm text-primary outline-none focus:border-accent disabled:opacity-50"
          >
            <option value="all">All Repositories</option>

            {repositories.map((repository) => (
              <option key={repository.id} value={repository.id}>
                {repository.full_name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Error Message */}
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      {/* Loading State */}
      {(loadingOrganizations || loadingReports) && (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border bg-white py-12">
          <Loader2 size={30} className="animate-spin text-accent" />
          <p className="mt-3 text-sm text-secondary">
            Generating security reports...
          </p>
        </div>
      )}

      {/* No Organization State */}
      {!loadingOrganizations &&
        selectedOrganizationId === null &&
        !error && (
          <div className="rounded-xl border border-border bg-white py-12 text-center">
            <Server size={36} className="mx-auto text-muted" />
            <p className="mt-3 text-sm text-secondary">
              No workspace is available. Create an organization in Settings
              to generate reports.
            </p>
          </div>
        )}

      {!loadingOrganizations &&
        !loadingReports &&
        !error &&
        selectedOrganizationId !== null && (
          <>
            {/* Summary Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-border bg-white p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-secondary">
                    Total Repositories
                  </p>
                  <Server size={19} className="text-accent" />
                </div>

                <p className="mt-3 text-3xl font-semibold text-primary">
                  {statistics.totalRepositories}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-white p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-secondary">Total Scans</p>
                  <Activity size={19} className="text-accent" />
                </div>

                <p className="mt-3 text-3xl font-semibold text-primary">
                  {statistics.totalScans}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-white p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-secondary">
                    Total Vulnerabilities
                  </p>
                  <AlertTriangle size={19} className="text-high" />
                </div>

                <p className="mt-3 text-3xl font-semibold text-primary">
                  {statistics.totalVulnerabilities}
                </p>
              </div>

              <div className="rounded-xl border border-border bg-white p-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm text-secondary">Completed Scans</p>
                  <ShieldCheck size={19} className="text-accent" />
                </div>

                <p className="mt-3 text-3xl font-semibold text-primary">
                  {statistics.completedScans}
                </p>
              </div>
            </div>

            {/* Scan Status Summary */}
            <div className="rounded-xl border border-border bg-white p-5">
              <h2 className="font-semibold text-primary">Pipeline Summary</h2>

              <p className="mt-1 text-sm text-secondary">
                Current results for the selected repository filter.
              </p>

              <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                <div className="rounded-lg bg-background p-4">
                  <p className="text-sm text-secondary">Passed</p>
                  <p className="mt-2 text-2xl font-semibold text-emerald-700">
                    {statistics.passedScans}
                  </p>
                </div>

                <div className="rounded-lg bg-background p-4">
                  <p className="text-sm text-secondary">Blocked</p>
                  <p className="mt-2 text-2xl font-semibold text-red-700">
                    {statistics.blockedScans}
                  </p>
                </div>

                <div className="rounded-lg bg-background p-4">
                  <p className="text-sm text-secondary">Failed</p>
                  <p className="mt-2 text-2xl font-semibold text-high">
                    {statistics.failedScans}
                  </p>
                </div>

                <div className="rounded-lg bg-background p-4">
                  <p className="text-sm text-secondary">Completed</p>
                  <p className="mt-2 text-2xl font-semibold text-accent">
                    {statistics.completedScans}
                  </p>
                </div>
              </div>
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
              {/* Severity Distribution */}
              <div className="rounded-xl border border-border bg-white p-5">
                <h2 className="font-semibold text-primary">
                  Vulnerability Severity Distribution
                </h2>

                <p className="mt-1 text-sm text-secondary">
                  Findings grouped by severity level.
                </p>

                {severityData.length === 0 ? (
                  <div className="flex h-72 items-center justify-center text-sm text-secondary">
                    No vulnerability data available.
                  </div>
                ) : (
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={severityData}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={95}
                          label
                        >
                          {severityData.map((entry) => (
                            <Cell
                              key={entry.name}
                              fill={SEVERITY_COLORS[entry.name]}
                            />
                          ))}
                        </Pie>

                        <Tooltip />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Scanner Distribution */}
              <div className="rounded-xl border border-border bg-white p-5">
                <h2 className="font-semibold text-primary">
                  Scanner-wise Findings
                </h2>

                <p className="mt-1 text-sm text-secondary">
                  Vulnerabilities detected by each security scanner.
                </p>

                {scannerData.length === 0 ? (
                  <div className="flex h-72 items-center justify-center text-sm text-secondary">
                    No scanner findings available.
                  </div>
                ) : (
                  <div className="mt-4 h-72">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={scannerData}>
                        <CartesianGrid strokeDasharray="3 3" />
                        <XAxis dataKey="name" />
                        <YAxis allowDecimals={false} />
                        <Tooltip />

                        <Bar
                          dataKey="findings"
                          fill="#2F6F6B"
                          radius={[5, 5, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Scan History */}
            <div className="rounded-xl border border-border bg-white">
              <div className="border-b border-border p-5">
                <h2 className="font-semibold text-primary">Scan History</h2>

                <p className="mt-1 text-sm text-secondary">
                  Scan results for the selected repository filter.
                </p>
              </div>

              {filteredScans.length === 0 ? (
                <div className="py-12 text-center">
                  <FileBarChart
                    size={36}
                    className="mx-auto text-muted"
                  />

                  <p className="mt-3 text-sm text-secondary">
                    No scan history available for this selection.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-background text-xs uppercase text-secondary">
                      <tr>
                        <th className="px-5 py-3">Scan ID</th>
                        <th className="px-5 py-3">Repository</th>
                        <th className="px-5 py-3">Scan Type</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3">Pipeline</th>
                      </tr>
                    </thead>

                    <tbody>
                      {filteredScans.map((scan) => {
                        const repository = repositories.find(
                          (item) => item.id === scan.repository_id
                        );

                        return (
                          <tr
                            key={scan.id}
                            className="border-t border-border"
                          >
                            <td className="px-5 py-4 font-medium text-primary">
                              #{scan.id}
                            </td>

                            <td className="px-5 py-4 text-secondary">
                              {repository?.name ||
                                `Repository #${scan.repository_id}`}
                            </td>

                            <td className="px-5 py-4 capitalize text-secondary">
                              {scan.scan_type}
                            </td>

                            <td className="px-5 py-4">
                              <span className="rounded-full bg-background px-3 py-1 text-xs font-medium capitalize text-primary">
                                {scan.status}
                              </span>
                            </td>

                            <td className="px-5 py-4">
                              <span className="rounded-full bg-background px-3 py-1 text-xs font-medium capitalize text-primary">
                                {scan.pipeline_status || "Pending"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
    </div>
  );
}