import { apiUrl } from "./apiConfig";
export { apiUrl };

/** Error thrown for every failed API call. `status` is the HTTP status (0 = could not reach the server). */
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const TOKEN_KEY = "skylant-auth-token";
export const getToken = () => window.localStorage.getItem(TOKEN_KEY);

/** Tells the UI (ServerWakeBanner) that the free-tier server is starting up. */
export const SERVER_WAKING_EVENT = "skylant:server-waking";
const announceWaking = (waking: boolean) => window.dispatchEvent(new CustomEvent(SERVER_WAKING_EVENT, { detail: waking }));

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
let redirecting = false;

/** Session is gone or expired: clear it once and send the person to the login page. */
function handleExpiredSession() {
  if (redirecting) return;
  redirecting = true;
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem("skylant-user");
  if (!window.location.pathname.startsWith("/login")) window.location.assign("/login?expired=1");
}

type RequestOptions = RequestInit & { retries?: number; skipAuthRedirect?: boolean };

/**
 * fetch wrapper used by the whole dashboard.
 *  - adds the Bearer token
 *  - unwraps { success, data }
 *  - 401 -> clears the session and goes to /login
 *  - Render free-tier cold start: network errors and 502/503/504 are retried with back-off (GETs always;
 *    other methods only when the proxy answered 502/503/504, which means the request never reached the app)
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { retries = 4, skipAuthRedirect, ...init } = options;
  const method = (init.method || "GET").toUpperCase();
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  const token = getToken();
  let lastError: ApiError | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(`${apiUrl}${path}`, {
        ...init,
        headers: { ...(!isFormData ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) },
      });
      if ([502, 503, 504].includes(response.status) && attempt < retries) {
        announceWaking(true);
        await sleep(Math.min(2000 * 2 ** attempt, 10000));
        continue;
      }
      announceWaking(false);
      const body = await response.json().catch(() => ({}));
      if (response.status === 401 && !skipAuthRedirect) handleExpiredSession();
      if (!response.ok) throw new ApiError(body.message ?? "Something went wrong. Please try again.", response.status, body.error);
      return (body.data ?? body) as T;
    } catch (error) {
      if (error instanceof ApiError) throw error;
      // fetch itself failed (offline, DNS, CORS, or the server is still booting)
      lastError = new ApiError("Cannot reach the server. Check your internet connection and try again.", 0, "NETWORK");
      if (method === "GET" && attempt < retries) {
        announceWaking(true);
        await sleep(Math.min(2000 * 2 ** attempt, 10000));
        continue;
      }
      break;
    }
  }
  announceWaking(false);
  throw lastError ?? new ApiError("Request failed", 0);
}

export async function apiDownloadFile(path: string, fileName: string): Promise<void> {
  const blob = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads an authenticated binary (used for chat images and files). */
export async function apiFetchBlob(path: string): Promise<Blob> {
  const token = getToken();
  const response = await fetch(`${apiUrl}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (response.status === 401) handleExpiredSession();
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiError(body.message ?? "Unable to download file", response.status, body.error);
  }
  return response.blob();
}
