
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
  Hash
} from "lucide-react";

import {
  dashboardService,
  type UserProfile,
  type Organization
} from "../services/dashboard";

export default function SettingsPage() {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);

  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [organizationName, setOrganizationName] = useState("");

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [formError, setFormError] = useState("");

  // Load account and organization information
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

  // Create organization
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
              Manage your account information and organization settings.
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

      {/* Success Message */}
      {success && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          <CheckCircle2 size={17} />
          {success}
        </div>
      )}

      {/* Error Message */}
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

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Full Name
            </p>

            <div className="mt-2 flex items-center gap-3 rounded-lg border border-border bg-background p-3">
              <User size={17} className="text-muted" />

              <span className="text-sm font-medium text-primary">
                {profile?.full_name || "Not available"}
              </span>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Email Address
            </p>

            <div className="mt-2 flex items-center gap-3 rounded-lg border border-border bg-background p-3">
              <Mail size={17} className="text-muted" />

              <span className="break-all text-sm font-medium text-primary">
                {profile?.email || "Not available"}
              </span>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Account ID
            </p>

            <div className="mt-2 flex items-center gap-3 rounded-lg border border-border bg-background p-3">
              <Hash size={17} className="text-muted" />

              <span className="text-sm font-medium text-primary">
                {profile?.id ?? "Not available"}
              </span>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-muted">
              Account Status
            </p>

            <div className="mt-2 flex items-center gap-3 rounded-lg border border-border bg-background p-3">
              <ShieldCheck size={17} className="text-accent" />

              <span
                className={`text-sm font-medium ${
                  profile?.is_active
                    ? "text-emerald-700"
                    : "text-red-700"
                }`}
              >
                {profile?.is_active ? "Active" : "Inactive"}
              </span>
            </div>
          </div>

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

        {/* Organization List */}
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

        {/* Create Organization */}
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
              onChange={(event) =>
                setOrganizationName(event.target.value)
              }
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
          <div className="rounded-lg bg-background p-4">
            <p className="text-xs text-muted">Platform</p>
            <p className="mt-1 text-sm font-semibold text-primary">
              PIPEGUARD
            </p>
          </div>

          <div className="rounded-lg bg-background p-4">
            <p className="text-xs text-muted">Security Architecture</p>
            <p className="mt-1 text-sm font-semibold text-primary">
              Automated DevSecOps
            </p>
          </div>

          <div className="rounded-lg bg-background p-4">
            <p className="text-xs text-muted">Security Scanners</p>
            <p className="mt-1 text-sm font-semibold text-primary">
              Gitleaks, Trivy, Semgrep
            </p>
          </div>

          <div className="rounded-lg bg-background p-4">
            <p className="text-xs text-muted">Backend Framework</p>
            <p className="mt-1 text-sm font-semibold text-primary">
              FastAPI
            </p>
          </div>
        </div>

      </section>

    </div>
  );
}
