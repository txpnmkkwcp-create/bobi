import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Loader2, LogOut, Power, PowerOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  loginWithKey,
  fetchMe,
  fetchBuyerMe,
  saveBuyerPanelScript,
  logout,
  getToken,
  setToken,
  clearToken,
  type BuyerMeResponse,
  type BuyerPanel,
  listFfaScripts,
  createFfaScript,
  killFfaScript,
  activateFfaScript,
  type FfaScript,
} from "@/lib/api";
import logoAsset from "@/assets/luarguard-logo.png.asset.json";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — LuarGuard" },
      { name: "description", content: "Manage your LuarGuard panels and key status." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: DashboardPage,
});

function DashboardPage() {
  const navigate = useNavigate();
  const [token, setLocalToken] = useState<string | null>(getToken());
  const [key, setKey] = useState("");
  const [role, setRole] = useState<"admin" | "buyer" | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);

  useEffect(() => {
    const t = getToken();
    if (!t) {
      setLoading(false);
      return;
    }
    fetchMe(t)
      .then((data) => {
        setRole(data.role);
        if (data.role === "admin") {
          navigate({ to: "/admin" });
        }
      })
      .catch((err) => {
        clearToken();
        setLocalToken(null);
        setSessionExpired(true);
        toast.error("Session expired", { description: err?.message });
      })
      .finally(() => setLoading(false));
  }, [navigate]);

  const handleLogin = useCallback(async () => {
    if (!key.trim()) return;
    setLoginLoading(true);
    try {
      const data = await loginWithKey(key.trim());
      setToken(data.token);
      setLocalToken(data.token);
      setRole(data.role);
      toast.success("Signed in", { description: `Role: ${data.role}` });
      if (data.role === "admin") {
        navigate({ to: "/admin" });
      } else {
        setKey("");
      }
    } catch (err: any) {
      toast.error("Login failed", { description: err?.message });
    } finally {
      setLoginLoading(false);
    }
  }, [key, navigate]);

  const handleSignOut = () => {
    if (token) logout(token).catch(() => {});
    clearToken();
    setLocalToken(null);
    setRole(null);
    toast("Signed out");
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!token || !role) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full glass-card-no-hover rounded-xl p-8">
          <div className="text-center mb-8">
            <img src={logoAsset.url} alt="LuarGuard" className="mx-auto mb-6 h-16 w-auto rounded-xl" />
            <h1 className="text-2xl font-bold text-foreground">
              {sessionExpired ? "Session expired" : "LuarGuard Panel"}
            </h1>
            <p className="mt-2 text-sm text-muted-foreground">
              {sessionExpired
                ? "Your session expired. Please log in again."
                : "Enter your dashboard key to authenticate."}
            </p>
          </div>
          
          <div className="space-y-4">
            <Input
              placeholder="Dashboard Key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
              className="font-mono bg-black/20 border-white/10 h-12"
            />
            <Button 
              className="w-full h-12 bg-primary text-primary-foreground hover:bg-primary/90 font-medium" 
              disabled={!key.trim() || loginLoading} 
              onClick={handleLogin}
            >
              {loginLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Authenticate"}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (role === "admin") {
    return null;
  }

  return <BuyerDashboard token={token} onSignOut={handleSignOut} />;
}

function BuyerDashboard({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const [profile, setProfile] = useState<BuyerMeResponse | null>(null);
  const [script, setScript] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [logs, setLogs] = useState<{ id: number; event: string; description: string; created_at: string }[]>([]);
  const [ffaScripts, setFfaScripts] = useState<FfaScript[]>([]);
  const [ffaScriptInput, setFfaScriptInput] = useState("");
  const [ffaLoading, setFfaLoading] = useState(false);
  const [ffaCreating, setFfaCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await fetchBuyerMe(token);
      setProfile(data);
      setScript(data.panel?.lua_script ?? "");
    } catch (err: any) {
      toast.error("Failed to load profile", { description: err?.message });
    }
  }, [token]);

  const loadLogs = useCallback(async () => {
    if (!profile?.panel?.id) return;
    try {
      const res = await fetch(`/api/dashboard/me/panel/logs`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      setLogs(data.logs ?? []);
    } catch (err: any) {
      toast.error("Failed to load logs", { description: err?.message });
    }
  }, [token, profile?.panel?.id]);

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [load]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const saveScript = async () => {
    if (!profile?.panel) return;
    setSaving(true);
    try {
      await saveBuyerPanelScript(token, script);
      toast.success("Script saved", { description: profile.panel.name });
    } catch (err: any) {
      toast.error("Save failed", { description: err?.message });
    } finally {
      setSaving(false);
    }
  };

  const loadFfaScripts = useCallback(async () => {
    setFfaLoading(true);
    try {
      const data = await listFfaScripts(token);
      setFfaScripts(data.scripts ?? []);
    } catch (err: any) {
      toast.error("Failed to load FFA scripts", { description: err?.message });
    } finally {
      setFfaLoading(false);
    }
  }, [token]);

  const createFfa = async () => {
    if (!ffaScriptInput.trim()) return;
    setFfaCreating(true);
    try {
      const data = await createFfaScript(token, ffaScriptInput);
      setFfaScripts((prev) => [data.script, ...prev]);
      setFfaScriptInput("");
      toast.success("FFA script created", { description: `Hash: ${data.script.hash.slice(0, 8)}...` });
    } catch (err: any) {
      toast.error("Failed to create FFA script", { description: err?.message });
    } finally {
      setFfaCreating(false);
    }
  };

  const toggleFfa = async (script: FfaScript) => {
    try {
      if (script.status === "active") {
        await killFfaScript(token, script.id);
        setFfaScripts((prev) => prev.map((s) => (s.id === script.id ? { ...s, status: "killed" } : s)));
        toast.success("FFA script disabled");
      } else {
        await activateFfaScript(token, script.id);
        setFfaScripts((prev) => prev.map((s) => (s.id === script.id ? { ...s, status: "active" } : s)));
        toast.success("FFA script activated");
      }
    } catch (err: any) {
      toast.error("Failed to toggle FFA script", { description: err?.message });
    }
  };

  useEffect(() => {
    loadFfaScripts();
  }, [loadFfaScripts]);

  const panel = profile?.panel;
  const ffaEnabled = profile?.plan !== "free";

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      <header className="glass-panel border-x-0 border-t-0 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <img src={logoAsset.url} alt="LuarGuard" className="h-8 w-auto rounded-md" />
            <div className="h-6 w-px bg-white/10 hidden sm:block"></div>
            <div className="hidden sm:flex items-center gap-3">
              <span className="font-semibold text-sm text-foreground">Dashboard</span>
              {profile?.plan && (
                <Badge variant="outline" className="bg-primary/10 text-primary border-primary/20 text-xs py-0 h-5">
                  {profile.plan.toUpperCase()}
                </Badge>
              )}
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={onSignOut} className="text-muted-foreground hover:text-foreground">
            <LogOut className="h-4 w-4 mr-2" /> Sign out
          </Button>
        </div>
      </header>

      <div className="flex-1 p-6 max-w-5xl mx-auto w-full space-y-8 mt-4 mb-20">
        {loading ? (
          <div className="flex items-center justify-center py-32">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : (
          <>
            {profile?.key && (
              <div className="glass-card-no-hover rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-foreground">Access Key</h2>
                  <p className="text-sm text-muted-foreground mt-1">Current license status and plan allocation.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Badge variant={profile.key.status === "active" ? "default" : "secondary"} className={profile.key.status === "active" ? "bg-primary text-primary-foreground" : "bg-white/10 text-foreground border-transparent"}>
                    {profile.key.status.toUpperCase()}
                  </Badge>
                  <Badge variant="outline" className="border-white/10 text-muted-foreground">
                    Expires: {profile.key.expires_at ? new Date(profile.key.expires_at).toLocaleDateString() : "Never"}
                  </Badge>
                </div>
              </div>
            )}

            {panel ? (
              <div className="glass-card-no-hover rounded-xl overflow-hidden flex flex-col">
                <div className="p-6 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-foreground">Panel Editor: {panel.name}</h2>
                    <p className="text-sm text-muted-foreground mt-1">Modify the primary Lua payload for your key.</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">ID #{panel.id}</span>
                    <Badge variant="outline" className="border-white/10 text-muted-foreground bg-black/20">
                      {panel.status}
                    </Badge>
                  </div>
                </div>
                <div className="p-6 bg-black/20 space-y-4">
                  <textarea
                    value={script}
                    onChange={(e) => setScript(e.target.value)}
                    className="w-full h-80 rounded-lg border border-white/10 bg-[#0a0a0a] p-4 font-mono text-sm text-foreground focus:ring-1 focus:ring-primary focus:outline-none transition-shadow"
                    placeholder="-- Raw Lua code for your panel payload"
                    spellCheck={false}
                  />
                  <div className="flex justify-end">
                    <Button 
                      onClick={saveScript} 
                      disabled={saving}
                      className="bg-primary text-primary-foreground hover:bg-primary/90 px-6"
                    >
                      {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : "Save Payload"}
                    </Button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="glass-card-no-hover rounded-xl p-12 text-center">
                <p className="text-muted-foreground">No panel is assigned to your key yet.</p>
                <p className="text-sm text-muted-foreground mt-2">Use the Discord bot to assign a panel.</p>
              </div>
            )}

            <div className="glass-card-no-hover rounded-xl overflow-hidden">
              <div className="p-6 border-b border-white/5">
                <h2 className="text-lg font-bold text-foreground">Free-For-All (FFA) Scripts</h2>
                <p className="text-sm text-muted-foreground mt-1">Deploy public scripts without HWID or key requirements.</p>
              </div>
              <div className="p-6 bg-black/10 space-y-6">
                {!ffaEnabled ? (
                  <div className="rounded-lg border border-white/10 bg-black/20 p-6 text-center">
                    <p className="text-sm text-muted-foreground">FFA scripts are not available on the free plan.</p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-4">
                      <textarea
                        value={ffaScriptInput}
                        onChange={(e) => setFfaScriptInput(e.target.value)}
                        className="w-full h-32 rounded-lg border border-white/10 bg-[#0a0a0a] p-4 font-mono text-sm text-foreground focus:ring-1 focus:ring-primary focus:outline-none transition-shadow"
                        placeholder="-- Raw Lua code for new FFA script"
                        spellCheck={false}
                      />
                      <div className="flex justify-end">
                        <Button 
                          onClick={createFfa} 
                          disabled={ffaCreating || !ffaScriptInput.trim()}
                          className="bg-primary text-primary-foreground hover:bg-primary/90 px-6"
                        >
                          {ffaCreating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : "Deploy FFA Script"}
                        </Button>
                      </div>
                    </div>
                    
                    {ffaLoading ? (
                      <div className="flex items-center justify-center py-8">
                        <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      </div>
                    ) : ffaScripts.length === 0 ? (
                      <div className="rounded-lg border border-white/10 bg-black/20 p-8 text-center">
                        <p className="text-sm text-muted-foreground">No active FFA scripts.</p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {ffaScripts.map((s) => (
                          <div key={s.id} className="rounded-lg border border-white/10 bg-black/20 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-3">
                                <Badge variant={s.status === "active" ? "default" : "secondary"} className={s.status === "active" ? "bg-primary text-primary-foreground" : "bg-white/10 text-foreground border-transparent"}>
                                  {s.status.toUpperCase()}
                                </Badge>
                                <span className="font-mono text-xs text-muted-foreground bg-black/30 px-2 py-1 rounded">
                                  {s.hash.slice(0, 12)}
                                </span>
                              </div>
                              <Button size="sm" variant="outline" className="border-white/10 hover:bg-white/5 h-8 w-8 p-0" onClick={() => toggleFfa(s)}>
                                {s.status === "active" ? <PowerOff className="h-4 w-4 text-destructive" /> : <Power className="h-4 w-4 text-primary" />}
                              </Button>
                            </div>
                            <div className="flex items-center gap-2 bg-[#0a0a0a] rounded-md border border-white/5 p-1 pl-3">
                              <code className="text-xs font-mono text-muted-foreground truncate flex-1">{s.loader_script}</code>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                                onClick={() => navigator.clipboard.writeText(s.loader_script).then(() => toast.success("Copied to clipboard"))}
                              >
                                <Copy className="h-3 w-3" />
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="glass-card-no-hover rounded-xl overflow-hidden">
              <div className="p-6 border-b border-white/5">
                <h2 className="text-lg font-bold text-foreground">Execution History</h2>
                <p className="text-sm text-muted-foreground mt-1">Recent events and panel accesses.</p>
              </div>
              <div className="p-0">
                {logs.length === 0 ? (
                  <div className="p-12 text-center bg-black/10">
                    <p className="text-sm text-muted-foreground">No logs recorded yet.</p>
                  </div>
                ) : (
                  <div className="max-h-96 overflow-y-auto divide-y divide-white/5 bg-black/10">
                    {logs.map((l) => (
                      <div key={l.id} className="p-4 flex flex-col sm:flex-row sm:items-start gap-4 hover:bg-white/[0.02] transition-colors">
                        <div className="flex items-center gap-3 sm:w-48 shrink-0">
                          <Badge variant="outline" className="border-white/10 text-xs whitespace-nowrap bg-black/20">
                            {l.event.toUpperCase()}
                          </Badge>
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground break-words">{l.description}</p>
                          <p className="text-xs text-muted-foreground mt-1">{new Date(l.created_at).toLocaleString()}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}