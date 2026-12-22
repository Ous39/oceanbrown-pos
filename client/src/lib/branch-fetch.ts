import { getActiveShopIdForScope, shouldBranchScope, withBranchScope } from "./queryClient";

const originalFetch = window.fetch.bind(window);

function isJsonRequest(headers: HeadersInit | undefined, body: BodyInit | null | undefined): boolean {
  if (!body) return true;
  if (headers instanceof Headers) return (headers.get("Content-Type") || "").includes("application/json");
  if (Array.isArray(headers)) return headers.some(([k, v]) => k.toLowerCase() === "content-type" && v.includes("application/json"));
  if (headers && typeof headers === "object") {
    const value = (headers as Record<string, string>)["Content-Type"] || (headers as Record<string, string>)["content-type"];
    return !value || value.includes("application/json");
  }
  return true;
}

function addShopIdToJsonBody(inputUrl: string, init: RequestInit = {}): RequestInit {
  const method = (init.method || "GET").toUpperCase();
  if (!["POST", "PUT", "PATCH"].includes(method)) return init;
  if (!shouldBranchScope(inputUrl)) return init;

  const activeShopId = getActiveShopIdForScope();
  if (!activeShopId) return init;
  if (!isJsonRequest(init.headers, init.body)) return init;

  let bodyObject: Record<string, unknown> = {};
  if (typeof init.body === "string" && init.body.trim()) {
    try {
      const parsed = JSON.parse(init.body);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) bodyObject = parsed;
    } catch {
      return init;
    }
  }

  if (bodyObject.shopId !== undefined && bodyObject.shopId !== null && bodyObject.shopId !== "") return init;

  return {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), "Content-Type": "application/json" },
    body: JSON.stringify({ ...bodyObject, shopId: Number(activeShopId) }),
  };
}

window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
  if (typeof input === "string") {
    const scopedInput = withBranchScope(input);
    const scopedInit = addShopIdToJsonBody(input, init || {});
    return originalFetch(scopedInput, scopedInit);
  }

  if (input instanceof URL) {
    const urlString = input.toString();
    const scopedInput = withBranchScope(urlString);
    const scopedInit = addShopIdToJsonBody(urlString, init || {});
    return originalFetch(scopedInput, scopedInit);
  }

  return originalFetch(input, init);
};
