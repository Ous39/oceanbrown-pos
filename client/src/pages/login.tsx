import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Loader2, ShieldCheck, ArrowLeft } from "lucide-react";
import jallowsLogo from "@assets/jallows-fruits_logo_1770217997132.png";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { ThemeToggle } from "@/components/theme-toggle";

const loginSchema = z.object({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginForm = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const [, setLocation] = useLocation();
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [twoFactorCode, setTwoFactorCode] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const { user, login, verifyTwoFactor, twoFactorPending, clearTwoFactorPending } = useAuth();
  const { toast } = useToast();

  // Redirect to dashboard if already logged in (user exists and no 2FA pending)
  useEffect(() => {
    if (user && !twoFactorPending) {
      setLocation("/dashboard", { replace: true });
    }
  }, [user, twoFactorPending, setLocation]);

  // Debug logging to understand state changes
  useEffect(() => {
  }, [user, twoFactorPending]);

  const form = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (data: LoginForm) => {
    setIsLoading(true);
    try {
      const result = await login(data.email, data.password);

      // If login succeeds without 2FA, the useEffect will handle the redirect
      if (!result.requiresTwoFactor) {
        // The useEffect will handle this based on user state change
      } else {
        // Don't set location here - just let the component re-render to show 2FA screen
      }
    } catch (error: any) {
      console.error("Login error:", error);
      // Clean the error message to remove JSON string if present
      let errorMessage = error.message || "Invalid email or password";

      // Check if error message contains JSON string like: 401: {"message":"Invalid email or password"}
      if (errorMessage.includes('{') && errorMessage.includes('}')) {
        try {
          // Try to extract and parse the JSON part
          const jsonStart = errorMessage.indexOf('{');
          const jsonEnd = errorMessage.lastIndexOf('}') + 1;
          const jsonString = errorMessage.substring(jsonStart, jsonEnd);

          if (jsonString) {
            const parsedError = JSON.parse(jsonString);
            errorMessage = parsedError.message || errorMessage;

            // Remove the status code prefix if present
            if (errorMessage.startsWith('401: ')) {
              errorMessage = errorMessage.replace('401: ', '');
            }
            if (errorMessage.startsWith('500: ')) {
              errorMessage = errorMessage.replace('500: ', '');
            }
          }
        } catch (parseError) {
          // If parsing fails, try a simpler approach
          const messageMatch = errorMessage.match(/"message"\s*:\s*"([^"]+)"/);
          if (messageMatch && messageMatch[1]) {
            errorMessage = messageMatch[1];
          }
        }
      }

      toast({
        variant: "destructive",
        title: "Login Failed",
        description: errorMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyTwoFactor = async () => {
    if (twoFactorCode.length !== 6) {
      toast({
        variant: "destructive",
        title: "Invalid Code",
        description: "Please enter a 6-digit verification code",
      });
      return;
    }

    setIsVerifying(true);
    try {
      await verifyTwoFactor(twoFactorCode);
      // The useEffect will automatically redirect when user is set and 2FA pending is false
    } catch (error: any) {
      console.error("2FA verification error:", error);
      // Clean the error message for 2FA too
      let errorMessage = error.message || "Invalid verification code";

      if (errorMessage.includes('{') && errorMessage.includes('}')) {
        try {
          const jsonStart = errorMessage.indexOf('{');
          const jsonEnd = errorMessage.lastIndexOf('}') + 1;
          const jsonString = errorMessage.substring(jsonStart, jsonEnd);

          if (jsonString) {
            const parsedError = JSON.parse(jsonString);
            errorMessage = parsedError.message || errorMessage;
          }
        } catch (parseError) {
          const messageMatch = errorMessage.match(/"message"\s*:\s*"([^"]+)"/);
          if (messageMatch && messageMatch[1]) {
            errorMessage = messageMatch[1];
          }
        }
      }

      toast({
        variant: "destructive",
        title: "Verification Failed",
        description: errorMessage,
      });
      setTwoFactorCode("");
    } finally {
      setIsVerifying(false);
    }
  };

  const handleBackToLogin = () => {
    clearTwoFactorPending();
    setTwoFactorCode("");
  };

  // Show 2FA verification screen
  if (twoFactorPending) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>

        <Card className="w-full max-w-md">
          <CardHeader className="text-center">
            <img 
              src={jallowsLogo} 
              alt="Jallow's Fruits" 
              className="mx-auto mb-4 h-20 w-20 rounded-xl object-cover"
            />
            <CardTitle className="text-2xl">Two-Factor Authentication</CardTitle>
            <CardDescription>
              Enter the 6-digit code from your authenticator app or a backup code
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex justify-center">
              <InputOTP
                maxLength={6}
                value={twoFactorCode}
                onChange={setTwoFactorCode}
                data-testid="input-2fa-code"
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

            <Button
              onClick={handleVerifyTwoFactor}
              className="w-full"
              disabled={isVerifying || twoFactorCode.length !== 6}
              data-testid="button-verify-2fa"
            >
              {isVerifying ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Verifying...
                </>
              ) : (
                "Verify"
              )}
            </Button>

            <Button
              variant="ghost"
              onClick={handleBackToLogin}
              className="w-full"
              data-testid="button-back-to-login"
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to Login
            </Button>

            <p className="text-center text-sm text-muted-foreground">
              If you've lost your authenticator, you can use one of your backup codes
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // If user is already logged in but component still showing, force redirect
  if (user && !twoFactorPending) {
    setLocation("/dashboard", { replace: true });
    return null;
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <Card className="w-full max-w-md">
        <CardHeader className="text-center">
          <img 
            src={jallowsLogo} 
            alt="Jallow's Fruits" 
            className="mx-auto mb-4 h-20 w-20 rounded-xl object-cover"
          />
          <CardTitle className="text-2xl">Welcome Back</CardTitle>
          <CardDescription>
            Sign in to Jallow's Fruits Business Manager
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="you@example.com"
                        autoComplete="email"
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
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <Input
                          type={showPassword ? "text" : "password"}
                          placeholder="Enter your password"
                          autoComplete="current-password"
                          data-testid="input-password"
                          {...field}
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="absolute right-0 top-0 h-full px-3 hover:bg-transparent"
                          onClick={() => setShowPassword(!showPassword)}
                          data-testid="button-toggle-password"
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4 text-muted-foreground" />
                          ) : (
                            <Eye className="h-4 w-4 text-muted-foreground" />
                          )}
                        </Button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button
                type="submit"
                className="w-full"
                disabled={isLoading}
                data-testid="button-login"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>
            </form>
          </Form>

          <div className="mt-6 text-center text-sm text-muted-foreground">
            <a href="/" className="hover:text-primary">
              Back to homepage
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
