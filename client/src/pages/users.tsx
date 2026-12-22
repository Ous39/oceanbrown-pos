import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { format } from "date-fns";
import {
  Users,
  Plus,
  Pencil,
  Loader2,
  Shield,
  ShieldOff,
  UserCheck,
  UserX,
  Eye,
  KeyRound,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { PageHeader } from "@/components/page-header";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import type { User, ActivityLog } from "@shared/schema";

type UserWithoutSensitive = Omit<User, "password" | "twoFactorSecret" | "twoFactorBackupCodes"> & { shopName?: string | null };

type BranchOption = { id: number; name: string; code: string; isActive?: boolean };

type AccountLimits = {
  isOwner: boolean;
  totalUserLimit: number | null;
  usersCreatedByMe: number;
  canCreateAdmins: boolean;
  adminAccountLimit: number | null;
  adminAccountsCreatedByMe: number;
};

const userSchema = z.object({
  email: z.string().email("Invalid email address"),
  password: z.string().min(6, "Password must be at least 6 characters").optional().or(z.literal("")),
  firstName: z.string().min(1, "First name is required"),
  lastName: z.string().min(1, "Last name is required"),
  role: z.enum(["admin", "employee", "back_desk", "developer"]),
  shopId: z.union([z.coerce.number(), z.literal("none"), z.literal("")]).optional(),
  phone: z.string().optional(),
});

type UserForm = z.infer<typeof userSchema>;

export default function UsersPage() {
  const { user: currentUser, isBackDesk, isDeveloper } = useAuth();
  const { toast } = useToast();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserWithoutSensitive | null>(null);
  const [toggleUserId, setToggleUserId] = useState<number | null>(null);
  const [reset2faUserId, setReset2faUserId] = useState<number | null>(null);
  const [viewingActivityUserId, setViewingActivityUserId] = useState<number | null>(null);

  const { data: users = [], isLoading } = useQuery<UserWithoutSensitive[]>({
    queryKey: ["/api/users"],
  });

  const { data: branches = [] } = useQuery<BranchOption[]>({
    queryKey: ["/api/shops"],
  });

  const { data: accountLimits } = useQuery<AccountLimits>({
    queryKey: ["/api/admin/account-limits"],
  });

  const { data: userActivity = [], isLoading: isLoadingActivity } = useQuery<ActivityLog[]>({
    queryKey: ["/api/users", viewingActivityUserId, "activity"],
    queryFn: async () => {
      if (!viewingActivityUserId) return [];
      const res = await fetch(`/api/users/${viewingActivityUserId}/activity`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch activity");
      return res.json();
    },
    enabled: !!viewingActivityUserId,
  });

  const form = useForm<UserForm>({
    resolver: zodResolver(userSchema),
    defaultValues: {
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      role: "employee",
      shopId: "none",
      phone: "",
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: UserForm) => {
      const res = await apiRequest("POST", "/api/users", data);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setIsDialogOpen(false);
      form.reset();
      toast({ title: "User created successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to create user",
        description: error.message,
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: number; data: UserForm }) => {
      const updateData = { ...data };
      if (!updateData.password) {
        delete updateData.password;
      }
      const res = await apiRequest("PATCH", `/api/users/${id}`, updateData);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setIsDialogOpen(false);
      setEditingUser(null);
      form.reset();
      toast({ title: "User updated successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to update user",
        description: error.message,
      });
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("POST", `/api/users/${id}/toggle-active`);
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setToggleUserId(null);
      toast({ 
        title: data.isActive ? "User activated" : "User deactivated" 
      });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to toggle user status",
        description: error.message,
      });
    },
  });

  const reset2faMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest("POST", `/api/users/${id}/reset-2fa`);
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/users"] });
      setReset2faUserId(null);
      toast({ title: "Two-factor authentication reset successfully" });
    },
    onError: (error: any) => {
      toast({
        variant: "destructive",
        title: "Failed to reset 2FA",
        description: error.message,
      });
    },
  });

  const handleOpenCreate = () => {
    setEditingUser(null);
    form.reset({
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      role: "employee",
      shopId: "none",
      phone: "",
    });
    setIsDialogOpen(true);
  };

  const handleOpenEdit = (user: UserWithoutSensitive) => {
    setEditingUser(user);
    form.reset({
      email: user.email,
      password: "",
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role as "admin" | "employee" | "back_desk" | "developer",
      shopId: (user as any).shopId || "none",
      phone: user.phone || "",
    });
    setIsDialogOpen(true);
  };

  const onSubmit = (data: UserForm) => {
    if (!isBackDesk && (data.role === "back_desk" || data.role === "developer")) {
      toast({
        variant: "destructive",
        title: "Not allowed",
        description: "You are not allowed to create this role.",
      });
      return;
    }

    if (!isBackDesk && data.role === "admin" && !accountLimits?.canCreateAdmins) {
      toast({
        variant: "destructive",
        title: "Not allowed",
        description: "Your account is not allowed to create Administrator accounts.",
      });
      return;
    }

    if (editingUser) {
      updateMutation.mutate({ id: editingUser.id, data });
    } else {
      if (!data.password) {
        toast({
          variant: "destructive",
          title: "Password required",
          description: "Please enter a password for the new user",
        });
        return;
      }
      createMutation.mutate(data);
    }
  };

  const activeUsers = users.filter((u) => u.isActive);
  const adminCount = users.filter((u) => u.role === "admin" || u.role === "back_desk" || u.role === "developer").length;
  const developerCount = users.filter((u) => u.role === "developer").length;

  const getRoleLabel = (role: string) => role === "back_desk" ? "Back Desk" : role === "developer" ? "Developer" : role === "admin" ? "Admin" : "Employee";

  const getActivityBadge = (action: string) => {
    if (action.includes("create") || action.includes("add")) {
      return "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400";
    }
    if (action.includes("update") || action.includes("edit")) {
      return "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400";
    }
    if (action.includes("delete") || action.includes("remove") || action.includes("deactivate")) {
      return "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400";
    }
    if (action.includes("login") || action.includes("logged")) {
      return "bg-purple-100 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400";
    }
    return "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-400";
  };

  const viewingUser = users.find((u) => u.id === viewingActivityUserId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="User Management"
        description="Add and manage user accounts"
        action={{
          label: "Add User",
          onClick: handleOpenCreate,
          icon: Plus,
        }}
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Users</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="text-total-users">
              {users.length}
            </div>
            <p className="text-xs text-muted-foreground">{activeUsers.length} active</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Administrators</CardTitle>
            <Shield className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="text-admin-count">
              {adminCount}
            </div>
            <p className="text-xs text-muted-foreground">Includes admins/developers</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Employees</CardTitle>
            <UserCheck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold" data-testid="text-employee-count">
              {users.length - adminCount}
            </div>
            <p className="text-xs text-muted-foreground">With limited access</p>
          </CardContent>
        </Card>
        {!isBackDesk && accountLimits && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
              <CardTitle className="text-sm font-medium">Account Limit</CardTitle>
              <Shield className="h-4 w-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">
                {accountLimits.usersCreatedByMe}/{accountLimits.totalUserLimit ?? "∞"}
              </div>
              <p className="text-xs text-muted-foreground">
                Admin accounts: {accountLimits.canCreateAdmins ? `${accountLimits.adminAccountsCreatedByMe}/${accountLimits.adminAccountLimit ?? "∞"}` : "Not enabled"}
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>All Users</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
          ) : users.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Users className="h-12 w-12 mx-auto mb-4 opacity-50" />
              <p>No users found</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Branch</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>2FA</TableHead>
                    <TableHead>Last Login</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow key={user.id} data-testid={`row-user-${user.id}`}>
                      <TableCell className="font-medium">
                        {user.firstName} {user.lastName}
                        {user.id === currentUser?.id && (
                          <Badge variant="outline" className="ml-2 text-xs">You</Badge>
                        )}
                      </TableCell>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>
                        <Badge variant={user.role === "admin" || user.role === "back_desk" || user.role === "developer" ? "default" : "secondary"}>
                          {user.role === "back_desk" || user.role === "admin" || user.role === "developer" ? (
                            <><Shield className="h-3 w-3 mr-1" /> {getRoleLabel(user.role)}</>
                          ) : (
                            <><ShieldOff className="h-3 w-3 mr-1" /> Employee</>
                          )}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{(user as any).shopName || "General"}</Badge>
                      </TableCell>
                      <TableCell>
                        {user.isActive ? (
                          <Badge className="bg-green-600">Active</Badge>
                        ) : (
                          <Badge variant="destructive">Inactive</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {user.twoFactorEnabled ? (
                          <Badge variant="outline" className="text-green-600 border-green-600">
                            Enabled
                          </Badge>
                        ) : (
                          <span className="text-muted-foreground text-sm">Disabled</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {user.lastLogin ? (
                          <span className="text-sm">
                            {format(new Date(user.lastLogin), "MMM d, h:mm a")}
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-sm">Never</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setViewingActivityUserId(user.id)}
                            title="View Activity"
                            data-testid={`button-activity-${user.id}`}
                          >
                            <Activity className="h-4 w-4" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => handleOpenEdit(user)}
                            title="Edit"
                            data-testid={`button-edit-${user.id}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {user.id !== currentUser?.id && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => setToggleUserId(user.id)}
                                title={user.isActive ? "Deactivate" : "Activate"}
                                data-testid={`button-toggle-${user.id}`}
                              >
                                {user.isActive ? (
                                  <UserX className="h-4 w-4 text-destructive" />
                                ) : (
                                  <UserCheck className="h-4 w-4 text-green-600" />
                                )}
                              </Button>
                              {user.twoFactorEnabled && (
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  onClick={() => setReset2faUserId(user.id)}
                                  title="Reset 2FA"
                                  data-testid={`button-reset2fa-${user.id}`}
                                >
                                  <KeyRound className="h-4 w-4 text-orange-500" />
                                </Button>
                              )}
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingUser ? "Edit User" : "Add New User"}
            </DialogTitle>
            <DialogDescription>
              {editingUser 
                ? "Update user information. Leave password blank to keep current password."
                : "Create a new user account."}
            </DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="firstName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>First Name</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="John"
                          data-testid="input-firstName"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="lastName"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Last Name</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Doe"
                          data-testid="input-lastName"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="john@example.com"
                        data-testid="input-email"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>
                      Password {editingUser && "(leave blank to keep current)"}
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder={editingUser ? "••••••••" : "Enter password"}
                        data-testid="input-password"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="phone"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Phone (Optional)</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="+220 1234567"
                        data-testid="input-phone"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="role"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Role</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger data-testid="select-role">
                          <SelectValue placeholder="Select role" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {isBackDesk && <SelectItem value="back_desk">Owner / System Controller</SelectItem>}
                        {isBackDesk && <SelectItem value="developer">Developer / UI Maintainer</SelectItem>}
                        {(isBackDesk || accountLimits?.canCreateAdmins || editingUser?.role === "admin") && <SelectItem value="admin">Administrator</SelectItem>}
                        <SelectItem value="employee">Employee</SelectItem>
                      </SelectContent>
                    </Select>
                    <FormMessage />
                    {!isBackDesk && !accountLimits?.canCreateAdmins && (
                      <p className="text-xs text-muted-foreground">Your account can create employee accounts only.</p>
                    )}
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="shopId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Shop / Branch</FormLabel>
                    <Select onValueChange={field.onChange} value={String(field.value || "none")}>
                      <FormControl>
                        <SelectTrigger data-testid="select-user-branch">
                          <SelectValue placeholder="General / no branch" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="none">General / no branch</SelectItem>
                        {branches.map((branch) => (
                          <SelectItem key={branch.id} value={String(branch.id)}>
                            {branch.name} ({branch.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={createMutation.isPending || updateMutation.isPending}
                  data-testid="button-save-user"
                >
                  {(createMutation.isPending || updateMutation.isPending) && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  {editingUser ? "Update" : "Create User"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={toggleUserId !== null} onOpenChange={() => setToggleUserId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {users.find((u) => u.id === toggleUserId)?.isActive
                ? "Deactivate User"
                : "Activate User"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {users.find((u) => u.id === toggleUserId)?.isActive
                ? "This user will no longer be able to log in. You can reactivate them later."
                : "This user will be able to log in and access the system again."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => toggleUserId && toggleActiveMutation.mutate(toggleUserId)}
              className={
                users.find((u) => u.id === toggleUserId)?.isActive
                  ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  : ""
              }
            >
              {users.find((u) => u.id === toggleUserId)?.isActive ? "Deactivate" : "Activate"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={reset2faUserId !== null} onOpenChange={() => setReset2faUserId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset Two-Factor Authentication</AlertDialogTitle>
            <AlertDialogDescription>
              This will disable 2FA for this user. They will need to set it up again if they want to use it.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => reset2faUserId && reset2faMutation.mutate(reset2faUserId)}
            >
              Reset 2FA
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={viewingActivityUserId !== null} onOpenChange={() => setViewingActivityUserId(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              Activity Log - {viewingUser?.firstName} {viewingUser?.lastName}
            </DialogTitle>
            <DialogDescription>
              Recent actions performed by this user
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="h-[400px] pr-4">
            {isLoadingActivity ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
              </div>
            ) : userActivity.length === 0 ? (
              <div className="text-center py-8 text-muted-foreground">
                <Activity className="h-12 w-12 mx-auto mb-4 opacity-50" />
                <p>No activity recorded for this user</p>
              </div>
            ) : (
              <div className="space-y-3">
                {userActivity.map((log) => (
                  <div
                    key={log.id}
                    className="flex items-start gap-3 p-3 rounded-lg border bg-card"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className={getActivityBadge(log.action)}>
                          {log.action}
                        </Badge>
                        <span className="text-sm text-muted-foreground">
                          {log.entityType}
                        </span>
                      </div>
                      {log.details && (
                        <p className="text-sm text-muted-foreground">{log.details}</p>
                      )}
                      <p className="text-xs text-muted-foreground mt-1">
                        {format(new Date(log.createdAt), "MMM d, yyyy 'at' h:mm a")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ScrollArea>
        </DialogContent>
      </Dialog>
    </div>
  );
}
