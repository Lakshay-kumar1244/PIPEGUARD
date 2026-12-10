import VulnerabilitiesPage from "./pages/VulnerabilitiesPage";
import { BrowserRouter, Navigate, Outlet, Route, Routes } from "react-router-dom";

import MainLayout from "./layouts/MainLayout";
import LoginPage from "./pages/LoginPage";
import OverviewPage from "./pages/OverviewPage";
import RepositoriesPage from "./pages/RepositoriesPage";
import SecurityScansPage from "./pages/SecurityScansPage";

function ProtectedRoute() {
  const token = sessionStorage.getItem("pipeguard_access_token");

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

function PagePlaceholder({ title }: { title: string }) {
  return (
    <section className="space-y-2">
      <p className="text-xs font-medium uppercase tracking-wider text-muted">
        PIPEGUARD / Workspace
      </p>

      <h1 className="text-2xl font-semibold tracking-tight text-primary">
        {title}
      </h1>

      <p className="text-sm text-secondary">
        Manage and monitor your software security from here.
      </p>
    </section>
  );
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<MainLayout />}>
            <Route path="/" element={<Navigate to="/overview" replace />} />

            <Route path="/overview" element={<OverviewPage />} />

            <Route path="/repositories" element={<RepositoriesPage />} />

            <Route
              path="/integrations"
              element={<PagePlaceholder title="Integrations" />}
            />

            <Route
              path="/scans"
              element={<SecurityScansPage />}
            />

            <Route
              path="/vulnerabilities"
              element={<VulnerabilitiesPage />}
            />

            <Route
              path="/policies"
              element={<PagePlaceholder title="Security Policies" />}
            />

            <Route
              path="/reports"
              element={<PagePlaceholder title="Reports & Analytics" />}
            />

            <Route
              path="/activity"
              element={<PagePlaceholder title="Activity" />}
            />

            <Route
              path="/settings"
              element={<PagePlaceholder title="Workspace Settings" />}
            />

            <Route
              path="*"
              element={<Navigate to="/overview" replace />}
            />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;
