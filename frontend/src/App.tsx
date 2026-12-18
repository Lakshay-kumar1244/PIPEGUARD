
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
} from "react-router-dom";

import MainLayout from "./layouts/MainLayout";
import LoginPage from "./pages/LoginPage";
import OverviewPage from "./pages/OverviewPage";
import RepositoriesPage from "./pages/RepositoriesPage";
import SecurityScansPage from "./pages/SecurityScansPage";
import VulnerabilitiesPage from "./pages/VulnerabilitiesPage";
import IntegrationsPage from "./pages/IntegrationsPage";
import PoliciesPage from "./pages/PoliciesPage";
import ReportsPage from "./pages/ReportsPage";
import ActivityPage from "./pages/ActivityPage";
import SettingsPage from "./pages/SettingsPage";
import HelpSupportPage from "./pages/HelpSupportPage";
import SignupPage from "./pages/SignupPage";
import { OrganizationProvider } from "./contexts/OrganizationContext";

function ProtectedRoute() {
  const token = sessionStorage.getItem("pipeguard_access_token");

  if (!token) {
    return <Navigate to="/login" replace />;
  }

  return <Outlet />;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignupPage />} />

        <Route element={<ProtectedRoute />}>
          <Route
            element={
              <OrganizationProvider>
                <MainLayout />
              </OrganizationProvider>
            }
          >
            <Route
              path="/"
              element={<Navigate to="/overview" replace />}
            />

            <Route path="/overview" element={<OverviewPage />} />

            <Route
              path="/repositories"
              element={<RepositoriesPage />}
            />

            <Route
              path="/integrations"
              element={<IntegrationsPage />}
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
              element={<PoliciesPage />}
            />

            <Route
              path="/reports"
              element={<ReportsPage />}
            />

            <Route
              path="/activity"
              element={<ActivityPage />}
            />

            <Route
              path="/settings"
              element={<SettingsPage />}
            />

            <Route
              path="/help"
              element={<HelpSupportPage />}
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
