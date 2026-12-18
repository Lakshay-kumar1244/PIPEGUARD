
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ShieldCheck,
  Plus,
  RefreshCw,
  AlertCircle,
  Loader2,
  X,
  Save,
  Pencil,
} from "lucide-react";

import {
  dashboardService,
  type Policy,
  type PolicyCreate,
  type PolicyUpdate,
} from "../services/dashboard";

import { useOrganization } from "../contexts/OrganizationContext";

const DEFAULT_RULES = {
  critical: "block",
  high: "block",
  medium: "warn",
  low: "allow",
};

export default function PoliciesPage() {
  const {
    selectedOrganization,
    selectedOrganizationId,
    loading: loadingOrganizations,
  } = useOrganization();

  const [policies, setPolicies] = useState<Policy[]>([]);

  const [loadingPolicies, setLoadingPolicies] = useState(false);
  const [creating, setCreating] = useState(false);
  const [updating, setUpdating] = useState(false);

  // Keep the latest selected organization available to async handlers.
  const selectedOrganizationIdRef = useRef(selectedOrganizationId);
  selectedOrganizationIdRef.current = selectedOrganizationId;

  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // Shared policy form state
  const [policyName, setPolicyName] = useState("");
  const [description, setDescription] = useState("");
  const [rules, setRules] = useState({ ...DEFAULT_RULES });
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState("");

  // Create policy modal
  const [showCreateModal, setShowCreateModal] = useState(false);

  // Edit policy modal
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingPolicy, setEditingPolicy] = useState<Policy | null>(null);

  // Prevent outdated requests from replacing newer workspace data
  const requestId = useRef(0);

  // Load policies for a specific organization
  const loadPolicies = useCallback(async (organizationId: number) => {
    const currentRequest = ++requestId.current;

    try {
      setLoadingPolicies(true);
      setError("");

      const data = await dashboardService.getPolicies(organizationId);

      if (currentRequest === requestId.current) {
        setPolicies(data);
      }
    } catch (err) {
      if (currentRequest === requestId.current) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to load security policies."
        );
        setPolicies([]);
      }
    } finally {
      if (currentRequest === requestId.current) {
        setLoadingPolicies(false);
      }
    }
  }, []);

  // Load policies whenever the shared workspace changes
  useEffect(() => {
    // Invalidate previous requests
    requestId.current += 1;

    // Close modals when switching organizations
    setShowCreateModal(false);
    setShowEditModal(false);
    setEditingPolicy(null);

    setSuccess("");
    setError("");

    if (selectedOrganizationId === null) {
      setPolicies([]);
      setLoadingPolicies(false);
      return;
    }

    loadPolicies(selectedOrganizationId);
  }, [selectedOrganizationId, loadPolicies]);

  // Update individual severity rules
  function handleRuleChange(
    severity: keyof typeof DEFAULT_RULES,
    action: string
  ) {
    setRules((previous) => ({
      ...previous,
      [severity]: action,
    }));
  }

  // Reset form
  function resetForm() {
    setPolicyName("");
    setDescription("");
    setRules({ ...DEFAULT_RULES });
    setIsActive(true);
    setFormError("");
  }

  // Open Create Policy modal
  function handleCreateClick() {
    if (selectedOrganizationId === null) {
      setError("Please select an organization first.");
      return;
    }

    resetForm();
    setError("");
    setSuccess("");
    setShowEditModal(false);
    setShowCreateModal(true);
  }

  // Open Edit Policy modal
  function handleEditClick(policy: Policy) {
    setEditingPolicy(policy);
    setPolicyName(policy.name);
    setDescription(policy.description || "");

    setRules({
      critical: policy.rules.critical || "block",
      high: policy.rules.high || "block",
      medium: policy.rules.medium || "warn",
      low: policy.rules.low || "allow",
    });

    setIsActive(policy.is_active);
    setFormError("");
    setError("");
    setSuccess("");

    setShowCreateModal(false);
    setShowEditModal(true);
  }

  // Create policy
  async function handleCreatePolicy(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (selectedOrganizationId === null) {
      setFormError("Please select an organization.");
      return;
    }

    const organizationId = selectedOrganizationId;

    try {
      setCreating(true);
      setFormError("");
      setError("");
      setSuccess("");

      const newPolicy: PolicyCreate = {
        name: policyName.trim(),
        description: description.trim() || null,
        rules,
        is_active: isActive,
      };

      await dashboardService.createPolicy(
        organizationId,
        newPolicy
      );

      setShowCreateModal(false);
      resetForm();

      // Refresh only if the same workspace is still selected.
      if (selectedOrganizationIdRef.current === organizationId) {
        await loadPolicies(organizationId);

        if (selectedOrganizationIdRef.current === organizationId) {
          setSuccess("Security policy created successfully.");
        }
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Unable to create security policy."
      );
    } finally {
      setCreating(false);
    }
  }

  // Update existing policy
  async function handleUpdatePolicy(
    event: React.FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (!editingPolicy) {
      return;
    }

    const organizationId = selectedOrganizationId;

    if (organizationId === null) {
      setFormError("Please select an organization.");
      return;
    }

    try {
      setUpdating(true);
      setFormError("");
      setError("");
      setSuccess("");

      const updateData: PolicyUpdate = {
        name: policyName.trim(),
        description: description.trim() || null,
        rules,
        is_active: isActive,
      };

      await dashboardService.updatePolicy(
        editingPolicy.id,
        updateData
      );

      setShowEditModal(false);
      setEditingPolicy(null);
      resetForm();

      // Refresh only if the same workspace is still selected.
      if (selectedOrganizationIdRef.current === organizationId) {
        await loadPolicies(organizationId);

        if (selectedOrganizationIdRef.current === organizationId) {
          setSuccess("Security policy updated successfully.");
        }
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : "Unable to update security policy."
      );
    } finally {
      setUpdating(false);
    }
  }

  const totalPolicies = policies.length;

  const activePolicies = policies.filter(
    (policy) => policy.is_active
  ).length;

  const inactivePolicies = totalPolicies - activePolicies;

  return (
    <div className="space-y-6">

      {/* Page Header */}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-secondary">
          Workspace / Security
        </p>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-primary">
              Security Policies
            </h1>

            <p className="mt-1 text-sm text-secondary">
              Configure security rules and control CI/CD pipeline enforcement.
            </p>
          </div>

          <button
            type="button"
            onClick={handleCreateClick}
            disabled={
              selectedOrganizationId === null ||
              loadingOrganizations
            }
            className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
          >
            <Plus size={16} />
            Create Policy
          </button>
        </div>
      </div>

      {/* Current Workspace */}
      <div className="rounded-xl border border-border bg-white p-4">
        <p className="text-sm font-semibold text-primary">
          Current Workspace
        </p>

        <p className="mt-1 text-sm text-secondary">
          {loadingOrganizations
            ? "Loading workspace..."
            : selectedOrganization
              ? selectedOrganization.name
              : "No organization selected"}
        </p>

        <p className="mt-1 text-xs text-muted">
          Policies displayed below belong to the currently selected workspace.
        </p>
      </div>

      {/* Success and Error Messages */}
      {success && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">
          <ShieldCheck size={17} />
          {success}
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertCircle size={17} />
          {error}
        </div>
      )}

      {/* Policy Overview */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-white p-5">
          <div className="flex items-center justify-between">
            <p className="text-sm text-secondary">Total Policies</p>
            <ShieldCheck size={19} className="text-accent" />
          </div>

          <p className="mt-3 text-3xl font-semibold text-primary">
            {loadingPolicies ? "..." : totalPolicies}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-5">
          <p className="text-sm text-secondary">Active Policies</p>

          <p className="mt-3 text-3xl font-semibold text-primary">
            {loadingPolicies ? "..." : activePolicies}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-white p-5">
          <p className="text-sm text-secondary">Inactive Policies</p>

          <p className="mt-3 text-3xl font-semibold text-primary">
            {loadingPolicies ? "..." : inactivePolicies}
          </p>
        </div>
      </div>

      {/* Configured Policies */}
      <div className="rounded-xl border border-border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
          <div>
            <h2 className="font-semibold text-primary">
              Configured Policies
            </h2>

            <p className="mt-1 text-sm text-secondary">
              Manage your organization's security policies.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              if (selectedOrganizationId !== null) {
                loadPolicies(selectedOrganizationId);
              }
            }}
            disabled={
              loadingPolicies ||
              selectedOrganizationId === null
            }
            className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-secondary hover:bg-subtle disabled:opacity-50"
          >
            <RefreshCw
              size={15}
              className={loadingPolicies ? "animate-spin" : ""}
            />
            Refresh
          </button>
        </div>

        <div className="p-5">
          {loadingPolicies && (
            <div className="flex flex-col items-center justify-center py-12">
              <Loader2 size={28} className="animate-spin text-accent" />

              <p className="mt-3 text-sm text-secondary">
                Loading security policies...
              </p>
            </div>
          )}

          {!loadingOrganizations &&
            selectedOrganizationId === null &&
            !loadingPolicies && (
              <div className="py-12 text-center">
                <ShieldCheck size={36} className="mx-auto text-muted" />

                <h3 className="mt-3 font-medium text-primary">
                  No organization selected
                </h3>

                <p className="mt-1 text-sm text-secondary">
                  Select a workspace to view its security policies.
                </p>
              </div>
            )}

          {!loadingPolicies &&
            !error &&
            selectedOrganizationId !== null &&
            policies.length === 0 && (
              <div className="py-12 text-center">
                <ShieldCheck size={36} className="mx-auto text-muted" />

                <h3 className="mt-3 font-medium text-primary">
                  No policies found
                </h3>

                <p className="mt-1 text-sm text-secondary">
                  Create a security policy to define your organization's rules.
                </p>
              </div>
            )}

          {!loadingPolicies && !error && policies.length > 0 && (
            <div className="space-y-4">
              {policies.map((policy) => (
                <div
                  key={policy.id}
                  className="rounded-lg border border-border p-4"
                >
                  {/* Policy Header */}
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-primary">
                        {policy.name}
                      </h3>

                      <p className="mt-1 text-sm text-secondary">
                        {policy.description || "No description provided."}
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-medium ${
                          policy.is_active
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-gray-100 text-gray-600"
                        }`}
                      >
                        {policy.is_active ? "Active" : "Inactive"}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleEditClick(policy)}
                        className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-secondary hover:bg-subtle"
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                    </div>
                  </div>

                  {/* Severity Rules */}
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {(
                      ["critical", "high", "medium", "low"] as const
                    ).map((severity) => (
                      <div
                        key={severity}
                        className="rounded-lg bg-background p-3"
                      >
                        <p className="text-xs font-medium uppercase text-secondary">
                          {severity}
                        </p>

                        <p className="mt-1 text-sm font-semibold capitalize text-primary">
                          {policy.rules[severity] || "Not configured"}
                        </p>
                      </div>
                    ))}
                  </div>

                  <p className="mt-4 text-xs text-muted">
                    Policy ID: {policy.id}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Create Policy Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-white shadow-xl">

            <div className="flex items-center justify-between border-b border-border p-5">
              <div>
                <h2 className="text-lg font-semibold text-primary">
                  Create Security Policy
                </h2>

                <p className="mt-1 text-sm text-secondary">
                  Configure security rules for your organization.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                disabled={creating}
                className="rounded-lg p-2 text-secondary hover:bg-subtle"
                aria-label="Close modal"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={handleCreatePolicy} className="space-y-5 p-5">

              {/* Policy Name */}
              <div>
                <label className="mb-2 block text-sm font-medium text-primary">
                  Policy Name *
                </label>

                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={policyName}
                  onChange={(event) => setPolicyName(event.target.value)}
                  placeholder="e.g. Production Security Policy"
                  className="w-full rounded-lg border border-border px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </div>

              {/* Description */}
              <div>
                <label className="mb-2 block text-sm font-medium text-primary">
                  Description
                </label>

                <textarea
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Describe the purpose of this policy..."
                  className="w-full resize-y rounded-lg border border-border px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </div>

              {/* Severity Rules */}
              <div>
                <h3 className="mb-1 text-sm font-semibold text-primary">
                  Severity Enforcement Rules
                </h3>

                <p className="mb-3 text-xs text-secondary">
                  Choose the action PIPEGUARD should take for each risk level.
                </p>

                <div className="space-y-3">
                  {(
                    ["critical", "high", "medium", "low"] as const
                  ).map((severity) => (
                    <div
                      key={severity}
                      className="flex items-center justify-between gap-4 rounded-lg border border-border p-3"
                    >
                      <span className="text-sm font-medium capitalize text-primary">
                        {severity} Risk
                      </span>

                      <select
                        value={rules[severity]}
                        onChange={(event) =>
                          handleRuleChange(severity, event.target.value)
                        }
                        className="min-w-32 rounded-lg border border-border bg-white px-3 py-2 text-sm capitalize outline-none focus:border-accent"
                      >
                        <option value="block">Block</option>
                        <option value="warn">Warn</option>
                        <option value="allow">Allow</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active Status */}
              <label className="flex items-center gap-3 rounded-lg border border-border p-3">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(event) => setIsActive(event.target.checked)}
                  className="h-4 w-4 accent-[#2F6F6B]"
                />

                <span>
                  <span className="block text-sm font-medium text-primary">
                    Activate policy
                  </span>

                  <span className="text-xs text-secondary">
                    Enable this policy for the organization.
                  </span>
                </span>
              </label>

              {/* Form Error */}
              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={17} />
                  {formError}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={creating}
                  className="rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={creating || !policyName.trim()}
                  className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {creating ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}

                  {creating ? "Creating..." : "Save Policy"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Policy Modal */}
      {showEditModal && editingPolicy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-border bg-white shadow-xl">

            <div className="flex items-center justify-between border-b border-border p-5">
              <div>
                <h2 className="text-lg font-semibold text-primary">
                  Edit Security Policy
                </h2>

                <p className="mt-1 text-sm text-secondary">
                  Update the security rules for this policy.
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowEditModal(false);
                  setEditingPolicy(null);
                  resetForm();
                }}
                disabled={updating}
                className="rounded-lg p-2 text-secondary hover:bg-subtle"
                aria-label="Close modal"
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={handleUpdatePolicy} className="space-y-5 p-5">

              {/* Policy Name */}
              <div>
                <label className="mb-2 block text-sm font-medium text-primary">
                  Policy Name *
                </label>

                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={policyName}
                  onChange={(event) => setPolicyName(event.target.value)}
                  className="w-full rounded-lg border border-border px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </div>

              {/* Description */}
              <div>
                <label className="mb-2 block text-sm font-medium text-primary">
                  Description
                </label>

                <textarea
                  rows={3}
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder="Describe the purpose of this policy..."
                  className="w-full resize-y rounded-lg border border-border px-3 py-2.5 text-sm outline-none focus:border-accent"
                />
              </div>

              {/* Severity Rules */}
              <div>
                <h3 className="mb-1 text-sm font-semibold text-primary">
                  Severity Enforcement Rules
                </h3>

                <p className="mb-3 text-xs text-secondary">
                  Choose the action PIPEGUARD should take for each risk level.
                </p>

                <div className="space-y-3">
                  {(
                    ["critical", "high", "medium", "low"] as const
                  ).map((severity) => (
                    <div
                      key={severity}
                      className="flex items-center justify-between gap-4 rounded-lg border border-border p-3"
                    >
                      <span className="text-sm font-medium capitalize text-primary">
                        {severity} Risk
                      </span>

                      <select
                        value={rules[severity]}
                        onChange={(event) =>
                          handleRuleChange(severity, event.target.value)
                        }
                        className="min-w-32 rounded-lg border border-border bg-white px-3 py-2 text-sm capitalize outline-none focus:border-accent"
                      >
                        <option value="block">Block</option>
                        <option value="warn">Warn</option>
                        <option value="allow">Allow</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active Status */}
              <label className="flex items-center gap-3 rounded-lg border border-border p-3">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(event) => setIsActive(event.target.checked)}
                  className="h-4 w-4 accent-[#2F6F6B]"
                />

                <span>
                  <span className="block text-sm font-medium text-primary">
                    Activate policy
                  </span>

                  <span className="text-xs text-secondary">
                    Enable this policy for the organization.
                  </span>
                </span>
              </label>

              {/* Form Error */}
              {formError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  <AlertCircle size={17} />
                  {formError}
                </div>
              )}

              {/* Actions */}
              <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => {
                    setShowEditModal(false);
                    setEditingPolicy(null);
                    resetForm();
                  }}
                  disabled={updating}
                  className="rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-secondary hover:bg-subtle disabled:opacity-50"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={updating || !policyName.trim()}
                  className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white hover:bg-accent-hover disabled:opacity-50"
                >
                  {updating ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}

                  {updating ? "Updating..." : "Save Changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}
