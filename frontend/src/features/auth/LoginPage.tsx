import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, Shield } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthStore } from '@/store/useAuthStore';
import { AuthShell } from './AuthShell';

const loginSchema = z.object({
  email: z.string().email('Enter a valid workspace email address'),
  password: z.string().min(1, 'Password is required'),
  remember: z.boolean().optional(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const login = useAuthStore((s) => s.login);
  const [showPassword, setShowPassword] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      remember: true,
    },
  });

  const rememberValue = watch('remember');

  async function onSubmit(data: LoginFormValues) {
    setAuthError(null);
    try {
      await login(
        {
          email: data.email.trim(),
          password: data.password,
        },
        Boolean(data.remember),
      );
      toast.success('Signed in to Kairo Workspace');
      const redirectTo = searchParams.get('redirect');
      navigate(
        redirectTo && redirectTo.startsWith('/') ? redirectTo : '/dashboard',
        { replace: true },
      );
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Unable to sign in with these credentials',
      );
    }
  }

  return (
    <AuthShell>
      <div className="space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-sm bg-surface px-2.5 py-1 border border-border-subtle">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            <span className="font-mono text-[11px] uppercase tracking-wider text-primary">
              Kairo Gateway
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.015em] text-foreground">
            Welcome back
          </h1>
          <p className="text-sm text-secondary-foreground">
            Sign in to access your encrypted workspace, memories, and live Gemini models.
          </p>
        </div>

        {authError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
          >
            {authError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="email">Work email</Label>
              <span className="font-mono text-[11px] text-muted-foreground">JWT Auth</span>
            </div>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                className="pl-9"
                {...register('email')}
              />
            </div>
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <span className="font-mono text-[11px] text-muted-foreground">Argon2id</span>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                id="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="••••••••••••"
                className="pl-9 pr-10"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1.5 flex h-6 w-6 items-center justify-center rounded text-secondary-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff className="h-4 w-4 cursor-pointer text-primary" /> : <Eye className="h-4 w-4 cursor-pointer text-primary" />}
              </button>
            </div>
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password.message}</p>
            )}
          </div>

          <div className="flex items-center justify-between pt-0.5">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <Checkbox
                checked={Boolean(rememberValue)}
                onCheckedChange={(checked) => setValue('remember', Boolean(checked))}
              />
              <span className="text-[13px] text-secondary-foreground">Keep session active</span>
            </label>
            <Link
              to="/forgot-password"
              className="text-[13px] font-medium text-primary hover:text-primary-hover transition-colors"
            >
              Forgot password?
            </Link>
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Entering Workspace...</span>
              </>
            ) : (
              <>
                <span>Sign In to Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        <div className="rounded-xl border border-border-subtle bg-surface/60 p-4 space-y-2.5">
          <div className="flex items-center justify-between text-[13px]">
            <span className="text-secondary-foreground">New to Kairo?</span>
            <Link
              to="/register"
              className="font-medium text-primary hover:text-primary-hover transition-colors"
            >
              Create workspace →
            </Link>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-secondary-foreground">
            <Shield className="h-3.5 w-3.5 text-primary shrink-0" />
            <span>Protected by encrypted provider credentials &amp; scoped workspaces</span>
          </div>
        </div>
      </div>
    </AuthShell>
  );
}
