import {
  BookOpen,
  ShieldCheck,
  GitBranch,
  ScanSearch,
  FileText,
  CircleHelp,
  ChevronDown,
  AlertTriangle,
} from "lucide-react";
import { useState } from "react";

const faqs = [
  {
    question: "How do I connect my GitHub account?",
    answer:
      "Open Integrations, select Connect GitHub, authorize PIPEGUARD, and return to the platform. Your connected account will appear on the Integrations page.",
  },
  {
    question: "How do I import a repository?",
    answer:
      "Open Integrations, select your GitHub connection and organization, find the repository, and click Import.",
  },
  {
    question: "How do I start a security scan?",
    answer:
      "Open Security Scans, select an imported repository, choose the available scan options, and start the scan.",
  },
  {
    question: "Which security scanners does PIPEGUARD use?",
    answer:
      "PIPEGUARD currently integrates Gitleaks for exposed secrets, Trivy for dependency and configuration vulnerabilities, and Semgrep for insecure code patterns.",
  },
  {
    question: "What does a blocked pipeline mean?",
    answer:
      "A blocked pipeline means that the scan findings triggered a blocking decision under the security policy currently applied by the platform.",
  },
  {
    question: "Where can I download scan reports?",
    answer:
      "Open Reports & Analytics. You can export available report data in PDF, CSV, and JSON formats.",
  },
  {
    question: "Why is my scan taking a long time?",
    answer:
      "Scan duration depends on repository size, scanner execution, and dependency analysis. Check the scan status and any reported errors before retrying.",
  },
];

const resources = [
  {
    title: "Getting Started",
    description: "Understand the PIPEGUARD workflow and workspace.",
    icon: BookOpen,
    details:
      "Create an organization, connect GitHub, import a repository, configure security policies, and run your first security scan.",
  },
  {
    title: "GitHub Integration",
    description: "Connect GitHub and import repositories.",
    icon: GitBranch,
    details:
      "Use the Integrations page to authorize your GitHub account and import repositories into your selected organization.",
  },
  {
    title: "Security Scanning",
    description: "Understand scanners and vulnerability findings.",
    icon: ScanSearch,
    details:
      "Gitleaks, Trivy, and Semgrep analyze different security risks. Review findings and remediation guidance in the Vulnerabilities module.",
  },
  {
    title: "Reports and Analytics",
    description: "Review and export security results.",
    icon: FileText,
    details:
      "Use Reports & Analytics to review scan statistics, severity distribution, scanner results, and export reports.",
  },
];

function HelpSupportPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [selectedResource, setSelectedResource] = useState<number | null>(null);

  return (
    <div className="space-y-8">
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-muted">
          PIPEGUARD / Support
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-primary">
          Help & Support
        </h1>
        <p className="mt-1 text-sm text-secondary">
          Find guidance for using and troubleshooting the PIPEGUARD platform.
        </p>
      </div>

      <section className="rounded-xl border border-border bg-surface p-6">
        <div className="flex items-start gap-4">
          <div className="rounded-lg bg-accent-subtle p-3 text-accent">
            <ShieldCheck size={24} />
          </div>
          <div>
            <h2 className="font-semibold text-primary">
              Welcome to PIPEGUARD Support
            </h2>
            <p className="mt-1 text-sm leading-6 text-secondary">
              PIPEGUARD helps developers and security teams identify
              vulnerabilities, manage security policies, and improve
              application security throughout the development lifecycle.
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-primary">
            Documentation & Resources
          </h2>
          <p className="mt-1 text-sm text-secondary">
            Explore the main features of the platform.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {resources.map((resource, index) => {
            const Icon = resource.icon;

            return (
              <button
                key={resource.title}
                type="button"
                onClick={() =>
                  setSelectedResource(
                    selectedResource === index ? null : index
                  )
                }
                className="rounded-xl border border-border bg-surface p-5 text-left transition hover:border-accent"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-subtle p-2 text-accent">
                      <Icon size={20} />
                    </div>
                    <h3 className="font-semibold text-primary">
                      {resource.title}
                    </h3>
                  </div>
                  <ChevronDown
                    size={18}
                    className={`text-muted transition ${
                      selectedResource === index ? "rotate-180" : ""
                    }`}
                  />
                </div>

                <p className="mt-3 text-sm text-secondary">
                  {resource.description}
                </p>

                {selectedResource === index && (
                  <p className="mt-4 border-t border-border pt-3 text-sm leading-6 text-secondary">
                    {resource.details}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-primary">
            Frequently Asked Questions
          </h2>
          <p className="mt-1 text-sm text-secondary">
            Answers to common questions about PIPEGUARD.
          </p>
        </div>

        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          {faqs.map((faq, index) => (
            <div
              key={faq.question}
              className="border-b border-border last:border-b-0"
            >
              <button
                type="button"
                onClick={() =>
                  setOpenFaq(openFaq === index ? null : index)
                }
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
              >
                <span className="text-sm font-medium text-primary">
                  {faq.question}
                </span>
                <ChevronDown
                  size={18}
                  className={`shrink-0 text-muted transition ${
                    openFaq === index ? "rotate-180" : ""
                  }`}
                />
              </button>

              {openFaq === index && (
                <p className="px-5 pb-4 text-sm leading-6 text-secondary">
                  {faq.answer}
                </p>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center gap-3">
          <AlertTriangle size={21} className="text-accent" />
          <h2 className="font-semibold text-primary">
            Troubleshooting
          </h2>
        </div>

        <p className="mt-2 text-sm leading-6 text-secondary">
          If a feature is not working, check your backend server, database
          connection, authentication session, and scan status. Review the
          browser console and backend terminal for error messages.
        </p>
      </section>

      <section className="rounded-xl border border-border bg-surface p-5">
        <div className="flex items-center gap-3">
          <CircleHelp size={21} className="text-accent" />
          <h2 className="font-semibold text-primary">
            Need Assistance?
          </h2>
        </div>

        <p className="mt-2 text-sm text-secondary">
          For platform issues, consult the troubleshooting guidance or
          contact your PIPEGUARD project administrator.
        </p>
      </section>
    </div>
  );
}

export default HelpSupportPage;
