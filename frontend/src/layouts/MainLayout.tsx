
import { useEffect, useState } from "react";
import { useNavigate, NavLink, Outlet } from "react-router-dom";

import {
  Activity,
  Bell,
  CircleHelp,
  FileBarChart,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Plug,
  ScanSearch,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";

import { authService, type AuthUser } from "../services/auth";
import { useOrganization } from "../contexts/OrganizationContext";

const navigation = [
  {
    label: "WORKSPACE",
    items: [
      { name: "Overview", path: "/overview", icon: LayoutDashboard },
      { name: "Repositories", path: "/repositories", icon: FolderGit2 },
      { name: "Integrations", path: "/integrations", icon: Plug },
    ],
  },
  {
    label: "SECURITY",
    items: [
      { name: "Security Scans", path: "/scans", icon: ScanSearch },
      { name: "Vulnerabilities", path: "/vulnerabilities", icon: ShieldAlert },
      { name: "Security Policies", path: "/policies", icon: ShieldCheck },
    ],
  },
  {
    label: "INSIGHTS",
    items: [
      { name: "Reports & Analytics", path: "/reports", icon: FileBarChart },
      { name: "Activity", path: "/activity", icon: Activity },
    ],
  },
];

export default function MainLayout() {
  const navigate = useNavigate();

  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Shared organization context
  const {
    organizations,
    selectedOrganizationId,
    loading: organizationLoading,
    selectOrganization,
  } = useOrganization();

  // Load authenticated user
  useEffect(() => {
    let active = true;

    async function loadUser() {
      try {
        const currentUser = await authService.getCurrentUser();

        if (active) {
          setUser(currentUser);
        }
      } catch {
        if (active) {
          authService.logout();
          navigate("/login", { replace: true });
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadUser();

    return () => {
      active = false;
    };
  }, [navigate]);

  // Handle organization selection
  function handleOrganizationChange(
    event: React.ChangeEvent<HTMLSelectElement>
  ) {
    const organizationId = Number(event.target.value);

    if (organizationId) {
      selectOrganization(organizationId);
    }
  }

  // Logout
  function handleLogout() {
    authService.logout();
    navigate("/login", { replace: true });
  }

  // User initials
  const initials = user?.full_name
    ? user.full_name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join("")
        .toUpperCase()
    : "U";

  return (
    <div className="min-h-screen bg-background text-primary md:flex">

      {/* Sidebar */}
      <aside className="flex w-full shrink-0 flex-col border-b border-border bg-surface md:sticky md:top-0 md:h-screen md:w-64 md:border-b-0 md:border-r">

        {/* Logo */}
        <div className="flex h-16 items-center gap-3 border-b border-border px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-accent text-white">
            <Terminal size={20} />
          </div>

          <div>
            <h1 className="text-lg font-bold tracking-tight">
              PIPEGUARD
            </h1>
            <p className="text-[11px] text-secondary">
              DevSecOps Security Platform
            </p>
          </div>
        </div>

        {/* Organization Selector */}
        <div className="mx-3 mt-5 rounded-lg border border-border bg-background p-3">
          <p className="text-[10px] font-medium uppercase tracking-wider text-muted">
            Current workspace
          </p>

          <select
            value={
              selectedOrganizationId !== null
                ? String(selectedOrganizationId)
                : ""
            }
            onChange={handleOrganizationChange}
            disabled={organizationLoading || organizations.length === 0}
            className="mt-2 w-full bg-transparent text-sm font-semibold text-primary outline-none disabled:cursor-not-allowed"
          >
            {organizationLoading ? (
              <option value="">Loading organizations...</option>
            ) : organizations.length === 0 ? (
              <option value="">No organizations found</option>
            ) : (
              organizations.map((organization) => (
                <option
                  key={organization.id}
                  value={String(organization.id)}
                >
                  {organization.name}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-6">
          {navigation.map((group) => (
            <div key={group.label}>
              <p className="mb-2 px-3 text-[10px] font-semibold tracking-[0.12em] text-muted">
                {group.label}
              </p>

              <div className="space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;

                  return (
                    <NavLink
                      key={item.path}
                      to={item.path}
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                          isActive
                            ? "bg-accent-subtle text-accent"
                            : "text-secondary hover:bg-subtle hover:text-primary"
                        }`
                      }
                    >
                      <Icon size={18} strokeWidth={1.8} />
                      <span>{item.name}</span>
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Navigation */}
        <div className="border-t border-border p-3">
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                isActive
                  ? "bg-accent-subtle text-accent"
                  : "text-secondary hover:bg-subtle hover:text-primary"
              }`
            }
          >
            <Settings size={18} />
            Workspace Settings
          </NavLink>

          <NavLink
            to="/help"
            className={({ isActive }) =>
              `mt-1 flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
                isActive
                  ? "bg-accent-subtle text-accent"
                  : "text-secondary hover:bg-subtle hover:text-primary"
              }`
            }
          >
            <CircleHelp size={18} />
            Help & Support
          </NavLink>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">

        {/* Header */}
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-border bg-surface/95 px-5 backdrop-blur md:px-8">

          <div>
            <p className="text-xs text-muted">
              Security workspace
            </p>
            <p className="text-sm font-semibold">
              PIPEGUARD Platform
            </p>
          </div>

          <div className="flex items-center gap-4">
            <button
              type="button"
              aria-label="Notifications"
              className="relative rounded-lg p-2 text-secondary transition hover:bg-subtle"
            >
              <Bell size={19} />
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-accent" />
            </button>

            <div className="flex items-center gap-2 border-l border-border pl-4">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-accent-subtle text-sm font-semibold text-accent">
                {loading ? "..." : initials}
              </div>

              <div className="hidden sm:block">
                <p className="text-sm font-semibold">
                  {loading ? "Loading profile..." : user?.full_name}
                </p>
                <p className="text-xs text-muted">
                  {user?.email || " "}
                </p>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="ml-2 rounded-lg p-2 text-secondary transition hover:bg-subtle hover:text-primary"
              >
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </header>

        {/* Page Content */}
        <main className="flex-1 p-5 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
