
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  dashboardService,
  type Organization,
} from "../services/dashboard";

interface OrganizationContextType {
  organizations: Organization[];
  selectedOrganization: Organization | null;
  selectedOrganizationId: number | null;
  loading: boolean;
  error: string | null;
  selectOrganization: (organizationId: number) => void;
  refreshOrganizations: () => Promise<void>;
  createOrganization: (name: string) => Promise<Organization>;
}

const OrganizationContext =
  createContext<OrganizationContextType | undefined>(undefined);

export function OrganizationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [selectedOrganizationId, setSelectedOrganizationId] =
    useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refreshOrganizations = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const data = await dashboardService.getOrganizations();

      setOrganizations(data);

      const savedId = sessionStorage.getItem(
        "pipeguard_selected_organization"
      );

      const savedOrganization = data.find(
        (organization) => String(organization.id) === savedId
      );

      const selectedId = savedOrganization
        ? savedOrganization.id
        : data.length > 0
          ? data[0].id
          : null;

      setSelectedOrganizationId(selectedId);

      if (selectedId !== null) {
        sessionStorage.setItem(
          "pipeguard_selected_organization",
          String(selectedId)
        );
      } else {
        sessionStorage.removeItem("pipeguard_selected_organization");
      }
    } catch (err) {
      console.error("Failed to load organizations:", err);
      setError("Unable to load organizations.");
    } finally {
      setLoading(false);
    }
  }, []);

  const createOrganization = useCallback(
    async (name: string) => {
      const organization =
        await dashboardService.createOrganization({
          name: name.trim(),
        });

      setOrganizations((previous) => [
        ...previous,
        organization,
      ]);

      setSelectedOrganizationId(organization.id);

      sessionStorage.setItem(
        "pipeguard_selected_organization",
        String(organization.id)
      );

      return organization;
    },
    []
  );

  useEffect(() => {
    refreshOrganizations();
  }, [refreshOrganizations]);

  const selectOrganization = useCallback((organizationId: number) => {
    setSelectedOrganizationId(organizationId);

    sessionStorage.setItem(
      "pipeguard_selected_organization",
      String(organizationId)
    );
  }, []);

  const selectedOrganization =
    organizations.find(
      (organization) => organization.id === selectedOrganizationId
    ) ?? null;

  return (
    <OrganizationContext.Provider
      value={{
        organizations,
        selectedOrganization,
        selectedOrganizationId,
        loading,
        error,
        selectOrganization,
        refreshOrganizations,
        createOrganization,
      }}
    >
      {children}
    </OrganizationContext.Provider>
  );
}

export function useOrganization() {
  const context = useContext(OrganizationContext);

  if (!context) {
    throw new Error(
      "useOrganization must be used inside OrganizationProvider"
    );
  }

  return context;
}
