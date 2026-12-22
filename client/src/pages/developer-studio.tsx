import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Code2,
  Database,
  Gauge,
  LayoutDashboard,
  Loader2,
  MonitorSmartphone,
  Palette,
  RefreshCcw,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";

type UiConfig = {
  primaryHsl: string;
  sidebarTitle: string;
  sidebarSubtitle: string;
  density: "comfortable" | "compact";
  themeRadius: "soft" | "standard" | "sharp";
  fontScale: "small" | "normal" | "large";
  tableMode: "comfortable" | "compact";
  pageWidth: "fluid" | "contained";
  animationLevel: "full" | "reduced";
  receiptBrandLock: boolean;
  developerModeEnabled: boolean;
  handoffNotes: string;
};

type Readiness = {
  environment: string;
  hasPublicUrl: boolean;
  hasReceiptSecret: boolean;
  uiConfigured: boolean;
  recommendations: string[];
};

type ProjectSnapshot = {
  generatedAt: string;
  packageName: string;
  version: string;
  sourceFiles: number;
  pages: number;
  components: number;
  serverFiles: number;
  migrations: number;
  routeCount: number;
  scripts: string[];
  uiSettings: Array<{ key: string; value: string }>;
  checks: Array<{ label: string; status: "good" | "warning" | "danger"; detail: string }>;
};

const DEFAULT_CONFIG: UiConfig = {
  primaryHsl: "142 76% 36%",
  sidebarTitle: "Jallow's Fruits",
  sidebarSubtitle: "Fresh Produce Importers & Distributors",
  density: "comfortable",
  themeRadius: "soft",
  fontScale: "normal",
  tableMode: "comfortable",
  pageWidth: "fluid",
  animationLevel: "full",
  receiptBrandLock: true,
  developerModeEnabled: true,
  handoffNotes: "",
};

const PRESETS = [
  { name: "Jallow green", value: "142 76% 36%" },
  { name: "Fresh lime", value: "84 81% 38%" },
  { name: "Premium gold", value: "38 92% 42%" },
  { name: "Ocean blue", value: "197 84% 38%" },
  { name: "Executive purple", value: "262 83% 58%" },
  { name: "Modern charcoal", value: "222 47% 22%" },
];

function statusVariant(status?: "good" | "warning" | "danger") {
  if (status === "danger") return "destructive";
  if (status === "warning") return "secondary";
  return "default";
}

function readinessScore(readiness?: Readiness, snapshot?: ProjectSnapshot) {
  let score = 100;
  if (!readiness?.hasPublicUrl) score -= 20;
  if (!readiness?.hasReceiptSecret) score -= 25;
  if (!readiness?.uiConfigured) score -= 10;
  const danger = snapshot?.checks.filter((item) => item.status === "danger").length || 0;
  const warnings = snapshot?.checks.filter((item) => item.status === "warning").length || 0;
  score -= danger * 20 + warnings * 8;
  return Math.max(0, Math.min(100, score));
}

export default function DeveloperStudioPage() {
  const { toast } = useToast();
  const { isBackDesk, isDeveloper } = useAuth();
  const canUse = isBackDesk || isDeveloper;

  const { data: config, isLoading } = useQuery<UiConfig>({ queryKey: ["/api/ui-config"] });
  const { data: readiness, isFetching: readinessLoading } = useQuery<Readiness>({
    queryKey: ["/api/developer/project-readiness"],
    enabled: canUse,
  });
  const { data: snapshot, isFetching: snapshotLoading } = useQuery<ProjectSnapshot>({
    queryKey: ["/api/developer/project-snapshot"],
    enabled: canUse,
  });

  const [form, setForm] = useState<UiConfig>(DEFAULT_CONFIG);

  useEffect(() => {
    if (config) setForm({ ...DEFAULT_CONFIG, ...config });
  }, [config]);

  const previewStyle = useMemo(() => ({
    ["--primary" as string]: form.primaryHsl,
    ["--ring" as string]: form.primaryHsl,
    ["--sidebar-primary" as string]: form.primaryHsl,
  }), [form.primaryHsl]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/developer/ui-config", form);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ui-config"] });
      queryClient.invalidateQueries({ queryKey: ["/api/developer/project-readiness"] });
      queryClient.invalidateQueries({ queryKey: ["/api/developer/project-snapshot"] });
      toast({ title: "Developer Studio saved", description: "UI settings and handoff notes were updated." });
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Failed to save Developer Studio", description: error.message });
    },
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/developer/ui-config/reset", {});
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/ui-config"] });
      queryClient.invalidateQueries({ queryKey: ["/api/developer/project-readiness"] });
      queryClient.invalidateQueries({ queryKey: ["/api/developer/project-snapshot"] });
      toast({ title: "Developer Studio reset", description: "Default Jallow's Fruits UI settings were restored." });
    },
    onError: (error: any) => {
      toast({ variant: "destructive", title: "Reset failed", description: error.message });
    },
  });

  const score = readinessScore(readiness, snapshot);
  const activeWarnings = readiness?.recommendations?.length || 0;

  if (!canUse) {
    return (
      <Alert variant="destructive">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Developer access required</AlertTitle>
        <AlertDescription>This page is only for Back Desk / Owner and Developer accounts.</AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Developer Studio"
        description="Advanced but safe UI customization, readiness intelligence, and professional handoff tools."
        actions={[
          { label: "Reset Defaults", onClick: () => resetMutation.mutate(), icon: resetMutation.isPending ? Loader2 : RotateCcw, variant: "outline" },
          { label: "Save Changes", onClick: () => updateMutation.mutate(), icon: updateMutation.isPending ? Loader2 : CheckCircle2 },
        ]}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4" /> Access Profile</CardTitle></CardHeader>
          <CardContent><Badge>{isBackDesk ? "Back Desk / Owner" : "Developer"}</Badge><p className="mt-2 text-xs text-muted-foreground">Admin users cannot open this area.</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Gauge className="h-4 w-4" /> Readiness Score</CardTitle></CardHeader>
          <CardContent><div className="flex items-center gap-3"><span className="text-2xl font-bold">{score}%</span><Progress value={score} className="h-2" /></div><p className="mt-2 text-xs text-muted-foreground">Live production safety estimate.</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Activity className="h-4 w-4" /> Checks</CardTitle></CardHeader>
          <CardContent><Badge variant={activeWarnings ? "secondary" : "default"}>{activeWarnings} warning{activeWarnings === 1 ? "" : "s"}</Badge><p className="mt-2 text-xs text-muted-foreground">Environment and configuration checks.</p></CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="flex items-center gap-2 text-sm"><Database className="h-4 w-4" /> Project Size</CardTitle></CardHeader>
          <CardContent><Badge variant="outline">{snapshot?.sourceFiles ?? "..."} files</Badge><p className="mt-2 text-xs text-muted-foreground">Pages, components, server, and migrations.</p></CardContent>
        </Card>
      </div>

      <Tabs defaultValue="appearance" className="space-y-4">
        <TabsList className="grid h-auto w-full grid-cols-2 gap-2 sm:grid-cols-4 lg:w-auto lg:inline-grid">
          <TabsTrigger value="appearance">Appearance</TabsTrigger>
          <TabsTrigger value="layout">Layout</TabsTrigger>
          <TabsTrigger value="health">Health</TabsTrigger>
          <TabsTrigger value="handoff">Handoff</TabsTrigger>
        </TabsList>

        <TabsContent value="appearance" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Palette className="h-5 w-5" /> Brand & Color Controls</CardTitle>
                <CardDescription>Change app branding safely without editing source code.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                {isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>App / sidebar title</Label>
                    <Input value={form.sidebarTitle} onChange={(e) => setForm({ ...form, sidebarTitle: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label>Subtitle</Label>
                    <Input value={form.sidebarSubtitle} onChange={(e) => setForm({ ...form, sidebarSubtitle: e.target.value })} />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Primary color HSL</Label>
                    <Input value={form.primaryHsl} onChange={(e) => setForm({ ...form, primaryHsl: e.target.value })} placeholder="142 76% 36%" />
                    <p className="text-xs text-muted-foreground">Format: hue saturation lightness, for example 142 76% 36%.</p>
                  </div>
                  <div className="space-y-2">
                    <Label>Color preset</Label>
                    <Select onValueChange={(value) => setForm({ ...form, primaryHsl: value })}>
                      <SelectTrigger><SelectValue placeholder="Choose preset" /></SelectTrigger>
                      <SelectContent>{PRESETS.map((p) => <SelectItem key={p.value} value={p.value}>{p.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <div>
                    <Label>Lock receipt brand to Jallow&apos;s Fruits</Label>
                    <p className="text-xs text-muted-foreground">Prevents old external branding from appearing on receipts.</p>
                  </div>
                  <Switch checked={form.receiptBrandLock} onCheckedChange={(checked) => setForm({ ...form, receiptBrandLock: checked })} />
                </div>
              </CardContent>
            </Card>

            <Card style={previewStyle}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><MonitorSmartphone className="h-5 w-5" /> Live UI Preview</CardTitle>
                <CardDescription>Preview how the system brand and controls will feel.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="rounded-xl border bg-card p-4 shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold">JF</div>
                    <div>
                      <p className="font-semibold">{form.sidebarTitle}</p>
                      <p className="text-xs text-muted-foreground">{form.sidebarSubtitle}</p>
                    </div>
                  </div>
                  <Separator className="my-4" />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Button>Primary action</Button>
                    <Button variant="outline">Secondary action</Button>
                  </div>
                </div>
                <Alert>
                  <Sparkles className="h-4 w-4" />
                  <AlertTitle>Safe developer workflow</AlertTitle>
                  <AlertDescription>Use this page for UI branding and layout changes. Use code changes only for deeper features.</AlertDescription>
                </Alert>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="layout" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><SlidersHorizontal className="h-5 w-5" /> Global Layout Tuning</CardTitle>
              <CardDescription>Control spacing, table density, page width, radius, and motion across the app.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-2">
                <Label>Layout density</Label>
                <Select value={form.density} onValueChange={(value: UiConfig["density"]) => setForm({ ...form, density: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="comfortable">Comfortable</SelectItem><SelectItem value="compact">Compact</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Table mode</Label>
                <Select value={form.tableMode} onValueChange={(value: UiConfig["tableMode"]) => setForm({ ...form, tableMode: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="comfortable">Comfortable</SelectItem><SelectItem value="compact">Compact / data-heavy</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Page width</Label>
                <Select value={form.pageWidth} onValueChange={(value: UiConfig["pageWidth"]) => setForm({ ...form, pageWidth: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="fluid">Fluid</SelectItem><SelectItem value="contained">Contained / centered</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Corner radius</Label>
                <Select value={form.themeRadius} onValueChange={(value: UiConfig["themeRadius"]) => setForm({ ...form, themeRadius: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="soft">Soft</SelectItem><SelectItem value="standard">Standard</SelectItem><SelectItem value="sharp">Sharp</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Font scale</Label>
                <Select value={form.fontScale} onValueChange={(value: UiConfig["fontScale"]) => setForm({ ...form, fontScale: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="small">Small</SelectItem><SelectItem value="normal">Normal</SelectItem><SelectItem value="large">Large</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Motion</Label>
                <Select value={form.animationLevel} onValueChange={(value: UiConfig["animationLevel"]) => setForm({ ...form, animationLevel: value })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="full">Full</SelectItem><SelectItem value="reduced">Reduced</SelectItem></SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="health" className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><Wrench className="h-5 w-5" /> Production Readiness</CardTitle>
                <CardDescription>Environment and deployment warnings.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {readinessLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
                {(readiness?.recommendations || []).map((item) => (
                  <div key={item} className="flex gap-3 rounded-lg border p-3 text-sm">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                    <span>{item}</span>
                  </div>
                ))}
                {!readiness?.recommendations?.length && <p className="text-sm text-muted-foreground">No readiness warnings found.</p>}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <CardTitle className="flex items-center gap-2"><LayoutDashboard className="h-5 w-5" /> Project Snapshot</CardTitle>
                    <CardDescription>Fast developer map of the project structure.</CardDescription>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => queryClient.invalidateQueries({ queryKey: ["/api/developer/project-snapshot"] })}>
                    {snapshotLoading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCcw className="mr-2 h-4 w-4" />}
                    Refresh
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Pages</p><p className="text-xl font-bold">{snapshot?.pages ?? "..."}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Components</p><p className="text-xl font-bold">{snapshot?.components ?? "..."}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Server files</p><p className="text-xl font-bold">{snapshot?.serverFiles ?? "..."}</p></div>
                  <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">Migrations</p><p className="text-xl font-bold">{snapshot?.migrations ?? "..."}</p></div>
                </div>
                <div className="space-y-2">
                  {(snapshot?.checks || []).map((check) => (
                    <div key={check.label} className="flex items-start justify-between gap-3 rounded-lg border p-3 text-sm">
                      <div><p className="font-medium">{check.label}</p><p className="text-xs text-muted-foreground">{check.detail}</p></div>
                      <Badge variant={statusVariant(check.status)}>{check.status}</Badge>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="handoff" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Code2 className="h-5 w-5" /> Developer Handoff Notes</CardTitle>
              <CardDescription>Keep safe notes for the next developer or future UI maintenance work.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Textarea
                rows={8}
                value={form.handoffNotes}
                onChange={(e) => setForm({ ...form, handoffNotes: e.target.value })}
                placeholder="Example: Client prefers green branding, compact tables for reports, do not change receipt brand..."
              />
              <div className="rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
                Recommended handoff process: run <code>npm run check</code>, run <code>npm run build</code>, confirm receipt sharing domain, confirm database migrations, then deploy.
              </div>
              <Button onClick={() => updateMutation.mutate()} disabled={updateMutation.isPending} className="w-full sm:w-auto">
                {updateMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save handoff notes
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
