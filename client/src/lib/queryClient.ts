import { QueryClient, QueryFunction } from "@tanstack/react-query";


const BRANCH_SCOPE_EXCLUDED_PREFIXES = [
  "/api/auth",
  "/api/shops",
  "/api/users",
  "/api/settings",
  "/api/page-permissions",
  "/api/action-permissions",
  "/api/backdesk",
  "/api/developer",
  "/api/ui-config",
  "/api/currency-rates",
  "/api/objects",
];

function normalizeApiPath(url: string): string {
  try {
    const parsed = new URL(url, window.location.origin);
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
}

export function getActiveShopIdForScope(): string | null {
  if (typeof window === "undefined") return null;
  const activeShopId = window.localStorage.getItem("activeShopId") || "all";
  if (!activeShopId || activeShopId === "all") return null;
  return activeShopId;
}

export function shouldBranchScope(url: string): boolean {
  if (typeof window === "undefined") return false;
  const normalized = normalizeApiPath(url);
  if (!normalized.startsWith("/api/")) return false;
  if (normalized.includes("shopId=")) return false;
  return !BRANCH_SCOPE_EXCLUDED_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function withBranchScope(url: string): string {
  if (!shouldBranchScope(url)) return url;

  const activeShopId = getActiveShopIdForScope();
  if (!activeShopId) return url;

  const joiner = url.includes("?") ? "&" : "?";
  return `${url}${joiner}shopId=${encodeURIComponent(activeShopId)}`;
}

function withBranchWriteBody(method: string, url: string, data: unknown | undefined): unknown | undefined {
  const writeMethods = ["POST", "PUT", "PATCH"];
  if (!writeMethods.includes(method.toUpperCase())) return data;
  if (!shouldBranchScope(url)) return data;

  const activeShopId = getActiveShopIdForScope();
  if (!activeShopId) return data;

  if (data && typeof data === "object" && !Array.isArray(data)) {
    const record = data as Record<string, unknown>;
    if (record.shopId !== undefined && record.shopId !== null && record.shopId !== "") return data;
    return { ...record, shopId: Number(activeShopId) };
  }

  if (data === undefined || data === null) {
    return { shopId: Number(activeShopId) };
  }

  return data;
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    let message = res.statusText || "Request failed";
    let code: string | undefined;
    try {
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("application/json")) {
        const payload = await res.json();
        message = payload?.message || payload?.error || message;
        code = payload?.code;
      } else {
        const text = await res.text();
        message = text || message;
      }
    } catch {
      // Keep the fallback message.
    }

    if (res.status === 403) {
      message = message || "Permission required. Your account is not allowed to perform this action.";
    }

    if (res.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      // Cleanly recover when a session expires or the same account logs in from another device.
      window.localStorage.removeItem("activeShopId");
    }

    const error = new Error(message) as Error & { status?: number; code?: string };
    error.status = res.status;
    error.code = code;
    throw error;
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  const scopedData = withBranchWriteBody(method, url, data);
  const res = await fetch(withBranchScope(url), {
    method,
    headers: scopedData ? { "Content-Type": "application/json" } : {},
    body: scopedData ? JSON.stringify(scopedData) : undefined,
    credentials: "include",
  });

  await throwIfResNotOk(res);
  return res;
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const res = await fetch(withBranchScope(queryKey.join("/") as string), {
      credentials: "include",
    });

    if (unauthorizedBehavior === "returnNull" && res.status === 401) {
      return null;
    }

    await throwIfResNotOk(res);
    return await res.json();
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: false,
      staleTime: Infinity,
      retry: false,
    },
    mutations: {
      retry: false,
    },
  },
});
