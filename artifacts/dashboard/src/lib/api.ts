// Central API client for LuarGuard dashboard.
// Base URL comes from VITE_API_BASE_URL, with a safe fallback so the UI
// still renders in preview when the env var isn't set.

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, "") || "/api";

export type LogEntry = {
  id: string;
  timestamp: string;
  method: string;
  url: string;
  status?: number;
  ok: boolean;
  durationMs: number;
  error?: string;
  requestBody?: unknown;
  responseSnippet?: string;
  source: "buyer" | "admin" | "public";
};

type Listener = (log: LogEntry) => void;
const listeners = new Set<Listener>();
const buffer: LogEntry[] = [];
const MAX_BUFFER = 500;

export function subscribeLogs(fn: Listener) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getBufferedLogs(): LogEntry[] {
  return [...buffer].reverse();
}

function pushLog(entry: LogEntry) {
  buffer.push(entry);
  if (buffer.length > MAX_BUFFER) buffer.shift();
  listeners.forEach((fn) => fn(entry));
}

export type ApiOptions = {
  method?: string;
  token?: string;
  body?: unknown;
  source?: LogEntry["source"];
  signal?: AbortSignal;
};

export async function apiFetch<T = unknown>(path: string, opts: ApiOptions = {}): Promise<T> {
  const {
    method = "GET",
    token,
    body,
    source = "buyer",
    signal,
  } = opts;

  const url = `${API_BASE_URL}${path}`;
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const started = performance.now();
  const id = crypto.randomUUID();
  const timestamp = new Date().toISOString();

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
    const text = await res.text();
    let data: unknown = undefined;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = text;
    }

    pushLog({
      id,
      timestamp,
      method,
      url,
      status: res.status,
      ok: res.ok,
      durationMs: Math.round(performance.now() - started),
      requestBody: body,
      responseSnippet: text.slice(0, 500),
      source,
    });

    if (!res.ok) {
      const message =
        (data && typeof data === "object" && data !== null && "error" in data
          ? String((data as { error: unknown }).error)
          : undefined) ??
        (data && typeof data === "object" && data !== null && "message" in data
          ? String((data as { message: unknown }).message)
          : undefined) ??
        `Request failed with status ${res.status}`;
      const err = new Error(message) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    return data as T;
  } catch (err: any) {
    if (err?.status === undefined) {
      pushLog({
        id,
        timestamp,
        method,
        url,
        ok: false,
        durationMs: Math.round(performance.now() - started),
        error: err?.message ?? String(err),
        requestBody: body,
        source,
      });
    }
    throw err;
  }
}

// --- Dashboard auth ---

export type LoginResponse = {
  token: string;
  role: "admin" | "buyer";
  plan?: string;
  expires_at: string;
  key_id?: number;
};

export async function loginWithKey(key: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>("/dashboard/auth/login", {
    method: "POST",
    body: { key: key.trim() },
    source: "public",
  });
}

export type MeResponse = {
  role: "admin" | "buyer";
  plan?: string;
  key: {
    id: number;
    status: string;
    expires_at: string;
  } | null;
};

export async function fetchMe(token: string): Promise<MeResponse> {
  return apiFetch<MeResponse>("/dashboard/auth/me", { token });
}

export async function logout(token: string): Promise<void> {
  await apiFetch("/dashboard/auth/logout", { method: "POST", token });
}

// --- Buyer dashboard ---

export type BuyerPanel = {
  id: number;
  name: string;
  status: string;
  lua_script: string;
};

export type BuyerMeResponse = {
  plan: string;
  key: {
    id: number;
    status: string;
    expires_at: string;
  };
  panel: BuyerPanel | null;
};

export async function fetchBuyerMe(token: string): Promise<BuyerMeResponse> {
  return apiFetch<BuyerMeResponse>("/dashboard/me", { token });
}

export async function saveBuyerPanelScript(token: string, luaScript: string): Promise<{ panel: BuyerPanel }> {
  return apiFetch<{ panel: BuyerPanel }>("/dashboard/me/panel/script", {
    method: "PUT",
    token,
    body: { lua_script: luaScript },
  });
}

export type FfaScript = {
  id: number;
  hash: string;
  status: "active" | "killed";
  loader_url: string;
  loader_script: string;
  created_at: string;
  updated_at: string;
};

export async function listFfaScripts(token: string): Promise<{ scripts: FfaScript[] }> {
  return apiFetch<{ scripts: FfaScript[] }>("/dashboard/me/ffa-scripts", { token });
}

export async function createFfaScript(token: string, luaScript: string): Promise<{ script: FfaScript }> {
  return apiFetch<{ script: FfaScript }>("/dashboard/me/ffa-scripts", {
    method: "POST",
    token,
    body: { lua_script: luaScript },
  });
}

export async function killFfaScript(token: string, id: number): Promise<{ ok: boolean; status: string }> {
  return apiFetch<{ ok: boolean; status: string }>(`/dashboard/me/ffa-scripts/${id}/kill`, {
    method: "PATCH",
    token,
  });
}

export async function activateFfaScript(token: string, id: number): Promise<{ ok: boolean; status: string }> {
  return apiFetch<{ ok: boolean; status: string }>(`/dashboard/me/ffa-scripts/${id}/activate`, {
    method: "PATCH",
    token,
  });
}

// --- Admin dashboard ---

export type Panel = {
  id: number;
  name: string;
  status: string;
  guild_id: string | null;
  lua_script: string;
};

export type DashboardKey = {
  id: number;
  key: string;
  role: string;
  plan: string;
  status: string;
  panel_id: number | null;
  created_at: string;
  expires_at: string;
  created_by: string;
  revoked_at: string | null;
  used_at: string | null;
  used_by_guild_id: string | null;
};

export type BotGuild = {
  id: string;
  name: string;
  icon_url: string | null;
  member_count: number;
  joined_at: string | null;
  last_valid_login_at: string | null;
};

export async function listBotGuilds(token: string): Promise<{ guilds: BotGuild[] }> {
  return apiFetch<{ guilds: BotGuild[] }>("/dashboard/admin/guilds", { token, source: "admin" });
}

export async function leaveBotGuild(token: string, guildId: string): Promise<{ ok: boolean }> {
  return apiFetch<{ ok: boolean }>(`/dashboard/admin/guilds/${guildId}/leave`, { method: "POST", token, source: "admin" });
}

export async function listAdminPanels(token: string): Promise<{ panels: Panel[] }> {
  return apiFetch<{ panels: Panel[] }>("/dashboard/admin/panels", { token, source: "admin" });
}

export async function updateAdminPanelScript(token: string, panelId: number, luaScript: string): Promise<{ panel: Panel }> {
  return apiFetch<{ panel: Panel }>(`/dashboard/admin/panels/${panelId}/script`, {
    method: "PUT",
    token,
    source: "admin",
    body: { lua_script: luaScript },
  });
}

export async function listAdminKeys(token: string): Promise<{ keys: DashboardKey[] }> {
  return apiFetch<{ keys: DashboardKey[] }>("/dashboard/admin/keys", { token, source: "admin" });
}

export async function createAdminKey(
  token: string,
  panelId?: number | null,
  plan?: string,
): Promise<{ key: DashboardKey; plan: { name: string; label: string; maxLicenseKeys: number } }> {
  return apiFetch<{ key: DashboardKey; plan: { name: string; label: string; maxLicenseKeys: number } }>("/dashboard/admin/keys", {
    method: "POST",
    token,
    source: "admin",
    body: { panel_id: panelId ?? null, plan: plan ?? "free" },
  });
}

export async function revokeAdminKey(token: string, id: number): Promise<void> {
  await apiFetch(`/dashboard/admin/keys/${id}`, { method: "DELETE", token, source: "admin" });
}

// --- Token helpers ---

const TOKEN_KEY = "luarguard_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  localStorage.removeItem(TOKEN_KEY);
}
