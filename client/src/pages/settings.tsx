import { useEffect, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Settings, Save, User, Lock, Bell, Database, Loader2, ShieldCheck, Copy, Check, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/page-header";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@/components/ui/alert";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import type { Setting } from "@shared/schema";

interface TwoFactorSetupData {
  secret: string;
  qrCodeUrl: string;
  backupCodes: string[];
}

interface TwoFactorStatus {
  enabled: boolean;
  hasBackupCodes: boolean;
  backupCodesRemaining: number;
}

const sanitizeLegacyReceiptValue = (value: string | undefined, fallback: string, legacyPattern = /oceanbrown/i) => {
  const normalized = (value || "").trim();
  if (!normalized || legacyPattern.test(normalized)) return fallback;
  return normalized;
};

export default function SettingsPage() {
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const { toast } = useToast();

  const [profileData, setProfileData] = useState({
    firstName: user?.firstName || "",
    lastName: user?.lastName || "",
    email: user?.email || "",
    phone: user?.phone || "",
  });

  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: "",
  });

  const [businessReceiptData, setBusinessReceiptData] = useState({
    business_name: "Jallow's Fruits",
    business_phone: "+220 2636118",
    business_phone_secondary: "7053641",
    business_email: "",
    business_address: "Serekunda, The Gambia",
    business_tagline: "Quality Fresh Produce",
    receipt_footer_line1: "Thank you for your business!",
    receipt_footer_line2: "Fresh Produce Importers & Distributors",
  });

  const [setupDialogOpen, setSetupDialogOpen] = useState(false);
  const [disableDialogOpen, setDisableDialogOpen] = useState(false);
  const [setupData, setSetupData] = useState<TwoFactorSetupData | null>(null);
  const [verificationCode, setVerificationCode] = useState("");
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [copiedCodes, setCopiedCodes] = useState(false);

  const { data: settings = [] } = useQuery<Setting[]>({
    queryKey: ["/api/settings"],
  });

  const { data: twoFactorStatus, refetch: refetchStatus } = useQuery<TwoFactorStatus>({
    queryKey: ["/api/auth/2fa/status"],
  });

  useEffect(() => {
    if (!settings.length) return;
    const map = new Map(settings.map((item) => [item.key, item.value]));
    setBusinessReceiptData((prev) => ({
      ...prev,
      business_name: sanitizeLegacyReceiptValue(map.get("business_name"), prev.business_name),
      business_phone: sanitizeLegacyReceiptValue(map.get("business_phone"), prev.business_phone, /^$/),
      business_phone_secondary: sanitizeLegacyReceiptValue(map.get("business_phone_secondary"), prev.business_phone_secondary, /^$/),
      business_email: sanitizeLegacyReceiptValue(map.get("business_email"), prev.business_email, /^$/),
      business_address: sanitizeLegacyReceiptValue(map.get("business_address"), prev.business_address, /^$/),
      business_tagline: sanitizeLegacyReceiptValue(map.get("business_tagline"), prev.business_tagline),
      receipt_footer_line1: sanitizeLegacyReceiptValue(map.get("receipt_footer_line1"), prev.receipt_footer_line1),
      receipt_footer_line2: sanitizeLegacyReceiptValue(map.get("receipt_footer_line2"), prev.receipt_footer_line2),
    }));
  }, [settings]);

  const updateProfileMutation = useMutation({
    mutationFn: async (data: typeof profileData) => {
      const res = await apiRequest("PATCH", "/api/auth/profile", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/auth/me"] });
      toast({ title: "Profile updated successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to update profile",
        description: error.message,
      });
    },
  });

  const updatePasswordMutation = useMutation({
    mutationFn: async (data: typeof passwordData) => {
      const res = await apiRequest("PATCH", "/api/auth/password", data);
      return res.json();
    },
    onSuccess: () => {
      setPasswordData({ currentPassword: "", newPassword: "", confirmPassword: "" });
      toast({ title: "Password updated successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to update password",
        description: error.message,
      });
    },
  });

  const setup2FAMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/2fa/setup");
      return res.json();
    },
    onSuccess: (data) => {
      setSetupData(data);
      setSetupDialogOpen(true);
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to setup 2FA",
        description: error.message,
      });
    },
  });

  const verify2FAMutation = useMutation({
    mutationFn: async (code: string) => {
      const res = await apiRequest("POST", "/api/auth/2fa/verify", { code });
      return res.json();
    },
    onSuccess: () => {
      setSetupDialogOpen(false);
      setSetupData(null);
      setVerificationCode("");
      refetchStatus();
      toast({ title: "Two-factor authentication enabled successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Verification failed",
        description: error.message,
      });
    },
  });

  const disable2FAMutation = useMutation({
    mutationFn: async ({ password, code }: { password: string; code: string }) => {
      const res = await apiRequest("POST", "/api/auth/2fa/disable", { password, code });
      return res.json();
    },
    onSuccess: () => {
      setDisableDialogOpen(false);
      setDisablePassword("");
      setDisableCode("");
      refetchStatus();
      toast({ title: "Two-factor authentication disabled" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to disable 2FA",
        description: error.message,
      });
    },
  });

  const saveBusinessReceiptMutation = useMutation({
    mutationFn: async () => {
      const entries = Object.entries(businessReceiptData);
      await Promise.all(
        entries.map(([key, value]) =>
          apiRequest("POST", "/api/settings", { key, value, description: "Business receipt setting" })
        )
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/settings"] });
      toast({ title: "Receipt settings saved" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to save receipt settings",
        description: error.message,
      });
    },
  });

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      toast({
        variant: "destructive",
        title: "Passwords do not match",
      });
      return;
    }
    updatePasswordMutation.mutate(passwordData);
  };

  const handleCopyBackupCodes = () => {
    if (setupData?.backupCodes) {
      navigator.clipboard.writeText(setupData.backupCodes.join("\n"));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" description="Manage your account and preferences" />

      <Tabs defaultValue="profile" className="space-y-6">
        <TabsList>
          <TabsTrigger value="profile" data-testid="tab-profile">
            <User className="h-4 w-4 mr-2" />
            Profile
          </TabsTrigger>
          <TabsTrigger value="security" data-testid="tab-security">
            <Lock className="h-4 w-4 mr-2" />
            Security
          </TabsTrigger>
          <TabsTrigger value="preferences" data-testid="tab-preferences">
            <Settings className="h-4 w-4 mr-2" />
            Preferences
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <Card>
            <CardHeader>
              <CardTitle>Profile Information</CardTitle>
              <CardDescription>Update your personal information</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="firstName">First Name</Label>
                  <Input
                    id="firstName"
                    value={profileData.firstName}
                    onChange={(e) =>
                      setProfileData({ ...profileData, firstName: e.target.value })
                    }
                    data-testid="input-first-name"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="lastName">Last Name</Label>
                  <Input
                    id="lastName"
                    value={profileData.lastName}
                    onChange={(e) =>
                      setProfileData({ ...profileData, lastName: e.target.value })
                    }
                    data-testid="input-last-name"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  value={profileData.email}
                  onChange={(e) =>
                    setProfileData({ ...profileData, email: e.target.value })
                  }
                  data-testid="input-email"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="phone">Phone</Label>
                <Input
                  id="phone"
                  value={profileData.phone}
                  onChange={(e) =>
                    setProfileData({ ...profileData, phone: e.target.value })
                  }
                  data-testid="input-phone"
                />
              </div>
              <Button
                onClick={() => updateProfileMutation.mutate(profileData)}
                disabled={updateProfileMutation.isPending}
                data-testid="button-save-profile"
              >
                {updateProfileMutation.isPending && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                Save Changes
              </Button>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Change Password</CardTitle>
              <CardDescription>Update your account password</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handlePasswordSubmit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="currentPassword">Current Password</Label>
                  <Input
                    id="currentPassword"
                    type="password"
                    value={passwordData.currentPassword}
                    onChange={(e) =>
                      setPasswordData({ ...passwordData, currentPassword: e.target.value })
                    }
                    data-testid="input-current-password"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPassword">New Password</Label>
                  <Input
                    id="newPassword"
                    type="password"
                    value={passwordData.newPassword}
                    onChange={(e) =>
                      setPasswordData({ ...passwordData, newPassword: e.target.value })
                    }
                    data-testid="input-new-password"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="confirmPassword">Confirm New Password</Label>
                  <Input
                    id="confirmPassword"
                    type="password"
                    value={passwordData.confirmPassword}
                    onChange={(e) =>
                      setPasswordData({ ...passwordData, confirmPassword: e.target.value })
                    }
                    data-testid="input-confirm-password"
                  />
                </div>
                <Button
                  type="submit"
                  disabled={updatePasswordMutation.isPending}
                  data-testid="button-save-password"
                >
                  {updatePasswordMutation.isPending && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  Update Password
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5" />
                Two-Factor Authentication
              </CardTitle>
              <CardDescription>
                Add an extra layer of security to your account using an authenticator app
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Label>Status</Label>
                    {twoFactorStatus?.enabled ? (
                      <span className="inline-flex items-center rounded-full bg-green-100 dark:bg-green-900/30 px-2.5 py-0.5 text-xs font-medium text-green-800 dark:text-green-400">
                        Enabled
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-yellow-100 dark:bg-yellow-900/30 px-2.5 py-0.5 text-xs font-medium text-yellow-800 dark:text-yellow-400">
                        Disabled
                      </span>
                    )}
                  </div>
                  {twoFactorStatus?.enabled && (
                    <p className="text-sm text-muted-foreground">
                      {twoFactorStatus.backupCodesRemaining} backup codes remaining
                    </p>
                  )}
                </div>
                {twoFactorStatus?.enabled ? (
                  <Button
                    variant="destructive"
                    onClick={() => setDisableDialogOpen(true)}
                    data-testid="button-disable-2fa"
                  >
                    Disable 2FA
                  </Button>
                ) : (
                  <Button
                    onClick={() => setup2FAMutation.mutate()}
                    disabled={setup2FAMutation.isPending}
                    data-testid="button-enable-2fa"
                  >
                    {setup2FAMutation.isPending && (
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    )}
                    Enable 2FA
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="preferences" className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Appearance</CardTitle>
              <CardDescription>Customize how the app looks</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label>Dark Mode</Label>
                  <p className="text-sm text-muted-foreground">
                    Switch between light and dark themes
                  </p>
                </div>
                <Switch
                  checked={theme === "dark"}
                  onCheckedChange={(checked) => setTheme(checked ? "dark" : "light")}
                  data-testid="switch-dark-mode"
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Receipt & Business Details</CardTitle>
              <CardDescription>These details appear on the 88mm receipt, PDF, and receipt image.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Business Name</Label>
                  <Input value={businessReceiptData.business_name} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, business_name: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Tagline</Label>
                  <Input value={businessReceiptData.business_tagline} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, business_tagline: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Main Phone</Label>
                  <Input value={businessReceiptData.business_phone} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, business_phone: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Secondary Phone</Label>
                  <Input value={businessReceiptData.business_phone_secondary} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, business_phone_secondary: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input value={businessReceiptData.business_email} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, business_email: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label>Address</Label>
                  <Input value={businessReceiptData.business_address} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, business_address: e.target.value })} />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Receipt Footer Line 1</Label>
                <Input value={businessReceiptData.receipt_footer_line1} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, receipt_footer_line1: e.target.value })} />
              </div>
              <div className="space-y-2">
                <Label>Receipt Footer Line 2</Label>
                <Textarea value={businessReceiptData.receipt_footer_line2} onChange={(e) => setBusinessReceiptData({ ...businessReceiptData, receipt_footer_line2: e.target.value })} rows={2} />
              </div>
              <Button onClick={() => saveBusinessReceiptMutation.mutate()} disabled={saveBusinessReceiptMutation.isPending}>
                {saveBusinessReceiptMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Receipt Details
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={setupDialogOpen} onOpenChange={setSetupDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Setup Two-Factor Authentication</DialogTitle>
            <DialogDescription>
              Scan the QR code with your authenticator app (Google Authenticator, Authy, etc.)
            </DialogDescription>
          </DialogHeader>

          {setupData && (
            <div className="space-y-6">
              <div className="flex justify-center">
                <img
                  src={setupData.qrCodeUrl}
                  alt="2FA QR Code"
                  className="w-48 h-48 border rounded-lg"
                />
              </div>

              <div className="space-y-2">
                <Label className="text-sm">Manual Entry Code</Label>
                <code className="block p-2 bg-muted rounded text-center text-sm font-mono break-all">
                  {setupData.secret}
                </code>
              </div>

              <Alert>
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Save your backup codes</AlertTitle>
                <AlertDescription>
                  Store these codes in a safe place. You can use them to access your account if you lose your authenticator.
                </AlertDescription>
              </Alert>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label className="text-sm">Backup Codes</Label>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleCopyBackupCodes}
                  >
                    {copiedCodes ? (
                      <>
                        <Check className="h-4 w-4 mr-1" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4 mr-1" />
                        Copy All
                      </>
                    )}
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2 p-3 bg-muted rounded-lg">
                  {setupData.backupCodes.map((code, i) => (
                    <code key={i} className="text-sm font-mono text-center">
                      {code}
                    </code>
                  ))}
                </div>
              </div>

              <Separator />

              <div className="space-y-2">
                <Label>Enter code from authenticator</Label>
                <div className="flex justify-center">
                  <InputOTP
                    maxLength={6}
                    value={verificationCode}
                    onChange={setVerificationCode}
                    data-testid="input-setup-2fa-code"
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                      <InputOTPSlot index={3} />
                      <InputOTPSlot index={4} />
                      <InputOTPSlot index={5} />
                    </InputOTPGroup>
                  </InputOTP>
                </div>
              </div>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setSetupDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => verify2FAMutation.mutate(verificationCode)}
              disabled={verify2FAMutation.isPending || verificationCode.length !== 6}
              data-testid="button-confirm-2fa-setup"
            >
              {verify2FAMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Verify & Enable
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={disableDialogOpen} onOpenChange={setDisableDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Disable Two-Factor Authentication</DialogTitle>
            <DialogDescription>
              Enter your password and a verification code to disable 2FA
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="disable-password">Password</Label>
              <Input
                id="disable-password"
                type="password"
                value={disablePassword}
                onChange={(e) => setDisablePassword(e.target.value)}
                data-testid="input-disable-2fa-password"
              />
            </div>

            <div className="space-y-2">
              <Label>Verification Code</Label>
              <div className="flex justify-center">
                <InputOTP
                  maxLength={6}
                  value={disableCode}
                  onChange={setDisableCode}
                  data-testid="input-disable-2fa-code"
                >
                  <InputOTPGroup>
                    <InputOTPSlot index={0} />
                    <InputOTPSlot index={1} />
                    <InputOTPSlot index={2} />
                    <InputOTPSlot index={3} />
                    <InputOTPSlot index={4} />
                    <InputOTPSlot index={5} />
                  </InputOTPGroup>
                </InputOTP>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDisableDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => disable2FAMutation.mutate({ password: disablePassword, code: disableCode })}
              disabled={disable2FAMutation.isPending || !disablePassword || disableCode.length !== 6}
              data-testid="button-confirm-disable-2fa"
            >
              {disable2FAMutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              Disable 2FA
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
