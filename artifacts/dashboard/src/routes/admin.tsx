import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, KeyRound, Loader2, LogOut, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  fetchMe,
  logout,
  listAdminKeys,
  createAdminKey,
  revokeAdminKey,
  listAdminPanels,
  updateAdminPanelScript,
  listBotGuilds,
  leaveBotGuild,
  getToken,
  clearToken,
  type DashboardKey,
  type BotGuild,
  type Panel,
} from "@/lib/api";
import logoAsset from "@/assets/luarguard-logo.png.asset.json";

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin — LuarGuard" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AdminPage,
});

const PLAN_OPTIONS = [
  { value: "free", label: "Free (75 keys)" },
  { value: "basic", label: "Basic (300 keys)" },
  { value: "pro", label: "Pro (700 keys)" },
  { value: "premium", label: "Premium (1250 keys)" },
  { value: "enterprise", label: "Enterprise (unlimited)" },
];

function AdminPage() {
  const navigate = useNavigate();
  const [token, setToken] = useState<string | null>(getToken());
  const [role, setRole] = useState<"admin" | "buyer" | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = getToken();
    if (!t) {
      navigate({ to: "/dashboard" });
      return;
    }
    setToken(t);
    fetchMe(t)
      .then((data) => {
        setRole(data.role);
        if (data.role !== "admin") {
          navigate({ to: "/dashboard" });
        }
      })
      .catch(() => {
        clearToken();
        navigate({ to: "/dashboard" });
      })
      .finally(() => setLoading(false));
  }, [navigate]);

  const handleSignOut = () => {
    if (token) logout(token).catch(() => {});
    clearToken();
    navigate({ to: "/dashboard" });
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (role !== "admin") return null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/60 bg-card/40 backdrop-blur">
        <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src={logoAsset.url} alt="LuarGuard" className="h-8 w-8 logo-glow-sm" />
            <div className="font-semibold text-sm brand-serif">LuarGuard Dashboard</div>
          </div>
          <Button variant="ghost" size="sm" onClick={handleSignOut}>
            <LogOut className="h-4 w-4 mr-2" /> Lock
          </Button>
        </div>
      </header>

      <div className="max-w-7xl mx-auto p-4 md:p-6 space-y-6">
        <PanelsPanel token={token!} />
        <KeysPanel token={token!} />
        <GuildsPanel token={token!} />
      </div>
    </div>
  );
}

function PanelsPanel({ token }: { token: string }) {
  const [panels, setPanels] = useState<Panel[]>([]);
  const [guilds, setGuilds] = useState<BotGuild[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, g] = await Promise.all([listAdminPanels(token), listBotGuilds(token)]);
      setPanels(p.panels ?? []);
      setGuilds(g.guilds ?? []);
    } catch (err: any) {
      toast.error("Failed to load panels", { description: err?.message });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const guildName = (guildId: string | null) => {
    if (!guildId) return "No server";
    const g = guilds.find((x) => x.id === guildId);
    return g?.name ?? guildId;
  };

  const save = async (panel: Panel) => {
    const script = edits[panel.id];
    if (script === undefined) return;
    setSavingId(panel.id);
    try {
      await updateAdminPanelScript(token, panel.id, script);
      setPanels((prev) => prev.map((p) => (p.id === panel.id ? { ...p, lua_script: script } : p)));
      toast.success("Panel script saved", { description: panel.name });
    } catch (err: any) {
      toast.error("Save failed", { description: err?.message });
    } finally {
      setSavingId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Panels ({panels.length})</CardTitle>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {panels.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {loading ? "Loading…" : "No panels in servers linked to your key yet. Use /panel in Discord first."}
          </p>
        ) : (
          <div className="space-y-4">
            {panels.map((panel) => (
              <div key={panel.id} className="rounded-md border border-border p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-medium">{panel.name}</div>
                    <div className="text-xs text-muted-foreground">
                      Server: {guildName(panel.guild_id)} · ID #{panel.id} · Status <Badge variant="outline">{panel.status}</Badge>
                    </div>
                  </div>
                </div>
                <textarea
                  value={edits[panel.id] ?? panel.lua_script ?? ""}
                  onChange={(e) => setEdits((prev) => ({ ...prev, [panel.id]: e.target.value }))}
                  className="w-full h-48 rounded-md border border-input bg-muted px-3 py-2 font-mono text-xs text-foreground"
                  placeholder="-- raw Lua code for this panel"
                />
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    onClick={() => save(panel)}
                    disabled={savingId === panel.id || edits[panel.id] === undefined}
                  >
                    {savingId === panel.id ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : "Save script"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function KeysPanel({ token }: { token: string }) {
  const [keys, setKeys] = useState<DashboardKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [plan, setPlan] = useState<string>("free");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listAdminKeys(token);
      setKeys(res.keys ?? []);
    } catch (err: any) {
      toast.error("Failed to load keys", { description: err?.message });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setCreating(true);
    try {
      const res = await createAdminKey(token, null, plan);
      toast.success("Key created", { description: `${res.key.key} (${res.plan.label})` });
      setKeys((k) => [res.key, ...k]);
    } catch (err: any) {
      toast.error("Create failed", { description: err?.message });
    } finally {
      setCreating(false);
    }
  };

  const remove = async (id: number) => {
    try {
      await revokeAdminKey(token, id);
      setKeys((k) => k.filter((x) => x.id !== id));
      toast("Key revoked");
    } catch (err: any) {
      toast.error("Revoke failed", { description: err?.message });
    }
  };

  const copy = (v: string) => {
    navigator.clipboard.writeText(v);
    toast("Copied");
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" /> Generate dashboard key
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-[280px_auto]">
          <div>
            <Label className="text-xs">Plan</Label>
            <Select value={plan} onValueChange={setPlan}>
              <SelectTrigger>
                <SelectValue placeholder="Select plan" />
              </SelectTrigger>
              <SelectContent>
                {PLAN_OPTIONS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>
                    {p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-end">
            <Button onClick={create} disabled={creating} className="w-full md:w-auto">
              {creating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Plus className="h-4 w-4 mr-2" />}
              Generate
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Existing keys ({keys.length})</CardTitle>
          <Button size="sm" variant="outline" onClick={load} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </CardHeader>
        <CardContent>
          {keys.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {loading ? "Loading…" : "No dashboard keys yet. Generate one above."}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Plan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Used</TableHead>
                  <TableHead>Created</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {keys.map((k) => (
                  <TableRow key={k.id}>
                    <TableCell className="font-mono text-xs">
                      <button
                        onClick={() => copy(k.key)}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        <Copy className="h-3 w-3" />
                        {k.key.slice(0, 8)}…{k.key.slice(-4)}
                      </button>
                    </TableCell>
                    <TableCell>
                      <Badge variant={k.role === "admin" ? "default" : "secondary"}>{k.role}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{k.plan}</Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant={k.status === "active" ? "default" : "outline"}>{k.status}</Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {k.used_at ? (
                        <span className="text-destructive" title={k.used_by_guild_id ?? undefined}>
                          {new Date(k.used_at).toLocaleString()}
                        </span>
                      ) : (
                        <span className="text-emerald-400">unused</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {k.created_at ? new Date(k.created_at).toLocaleString() : "—"}
                    </TableCell>
                    <TableCell>
                      <Button size="icon" variant="ghost" onClick={() => remove(k.id)}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function GuildsPanel({ token }: { token: string }) {
  const [guilds, setGuilds] = useState<BotGuild[]>([]);
  const [loading, setLoading] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await listBotGuilds(token);
      setGuilds(res.guilds ?? []);
    } catch (err: any) {
      toast.error("Failed to load guilds", { description: err?.message });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const leave = async (guildId: string) => {
    setLeaving(guildId);
    try {
      await leaveBotGuild(token, guildId);
      toast.success("Bot left server");
      setGuilds((g) => g.filter((x) => x.id !== guildId));
    } catch (err: any) {
      toast.error("Leave failed", { description: err?.message });
    } finally {
      setLeaving(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-base">Bot servers ({guilds.length})</CardTitle>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {guilds.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {loading ? "Loading…" : "Bot is not in any Discord servers yet."}
          </p>
        ) : (
          <div className="space-y-3">
            {guilds.map((g) => (
              <div
                key={g.id}
                className="flex items-center justify-between gap-4 rounded-md border border-border p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {g.icon_url ? (
                    <img src={g.icon_url} alt="" className="h-10 w-10 rounded-full" />
                  ) : (
                    <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center text-xs font-bold">
                      {g.name.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="font-medium truncate">{g.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {g.member_count.toLocaleString()} members · ID {g.id}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Joined {g.joined_at ? new Date(g.joined_at).toLocaleString() : "—"}
                      {g.last_valid_login_at
                        ? ` · Last login ${new Date(g.last_valid_login_at).toLocaleString()}`
                        : " · No valid login yet"}
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => leave(g.id)}
                  disabled={leaving === g.id}
                >
                  {leaving === g.id ? <Loader2 className="h-4 w-4 animate-spin" /> : "Leave"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
