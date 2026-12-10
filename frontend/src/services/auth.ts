
import api from "./api";

export interface RegisterData {
  full_name: string;
  email: string;
  password: string;
}

export interface LoginData {
  email: string;
  password: string;
}

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  is_active: boolean;
}

interface LoginResponse {
  access_token: string;
  token_type: string;
}

export const authService = {
  async register(data: RegisterData) {
    const response = await api.post("/auth/register", data);
    return response.data;
  },

  async login(data: LoginData) {
    const response = await api.post<LoginResponse>(
      "/auth/login",
      data
    );

    sessionStorage.setItem(
      "pipeguard_access_token",
      response.data.access_token
    );

    return response.data;
  },

  async getCurrentUser() {
    const response = await api.get<AuthUser>("/auth/me");
    return response.data;
  },

  logout() {
    sessionStorage.removeItem("pipeguard_access_token");
  },
};
