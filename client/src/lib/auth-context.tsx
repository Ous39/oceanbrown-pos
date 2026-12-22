import { createContext, useContext, useState, type ReactNode } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "./queryClient";
import type { User } from "@shared/schema";

interface TwoFactorPending {
  email: string;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<{ requiresTwoFactor?: boolean }>;
  verifyTwoFactor: (code: string) => Promise<void>;
  logout: () => Promise<void>;
  isAdmin: boolean;
  isBackDesk: boolean;
  isDeveloper: boolean;
  isSuperUser: boolean;
  twoFactorPending: TwoFactorPending | null;
  clearTwoFactorPending: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [twoFactorPending, setTwoFactorPending] = useState<TwoFactorPending | null>(null);

  const { data: user, isLoading } = useQuery<User | null>({
    queryKey: ["/api/auth/me"],
    retry: false,
  });

  const loginMutation = useMutation({
    mutationFn: async ({ email, password }: { email: string; password: string }) => {
      const res = await apiRequest("POST", "/api/auth/login", { email, password });
      return res.json();
    },
    onSuccess: (data) => {
      if (!data.requiresTwoFactor) {
        queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      }
    },
  });

  const verifyTwoFactorMutation = useMutation({
    mutationFn: async ({ code }: { code: string }) => {
      const res = await apiRequest("POST", "/api/auth/verify-2fa", { code });
      return res.json();
    },
    onSuccess: () => {
      setTwoFactorPending(null);
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", "/api/auth/logout");
    },
    onSuccess: () => {
      queryClient.setQueryData(["/api/auth/me"], null);
      queryClient.clear();
      setTwoFactorPending(null);
    },
  });

  const login = async (email: string, password: string) => {
    const result = await loginMutation.mutateAsync({ email, password });
    if (result.requiresTwoFactor) {
      setTwoFactorPending({ email });
      return { requiresTwoFactor: true };
    }
    return { requiresTwoFactor: false };
  };

  const verifyTwoFactor = async (code: string) => {
    await verifyTwoFactorMutation.mutateAsync({ code });
  };

  const logout = async () => {
    await logoutMutation.mutateAsync();
  };

  const clearTwoFactorPending = () => {
    setTwoFactorPending(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user: user ?? null,
        isLoading,
        login,
        verifyTwoFactor,
        logout,
        isAdmin: user?.role === "admin" || user?.role === "back_desk",
        isBackDesk: user?.role === "back_desk",
        isDeveloper: user?.role === "developer",
        isSuperUser: user?.role === "back_desk",
        twoFactorPending,
        clearTwoFactorPending,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
