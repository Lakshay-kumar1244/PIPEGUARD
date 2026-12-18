
import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  timeout: 30000,
  headers: {
    "Content-Type": "application/json",
  },
});

// Attach the access token to authenticated requests.
api.interceptors.request.use(
  (config) => {
    const token = sessionStorage.getItem("pipeguard_access_token");

    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
  },
  (error) => Promise.reject(error)
);

// Handle API errors consistently.
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response) {
      const status = error.response.status;
      const requestUrl = error.config?.url || "";

      // Handle expired or invalid authentication tokens.
      // Do not redirect for login or registration failures.
      const isAuthRequest =
        requestUrl.includes("/auth/login") ||
        requestUrl.includes("/auth/register") ||
        requestUrl.includes("/auth/token");

      if (status === 401 && !isAuthRequest) {
        sessionStorage.removeItem("pipeguard_access_token");

        if (window.location.pathname !== "/login") {
          window.location.assign("/login");
        }
      }

      const message =
        error.response.data?.detail ||
        error.response.data?.message ||
        "Something went wrong. Please try again.";

      return Promise.reject(new Error(message));
    }

    if (error.request) {
      return Promise.reject(
        new Error(
          "Unable to connect to PIPEGUARD backend. Check whether FastAPI is running."
        )
      );
    }

    return Promise.reject(error);
  }
);

export default api;
