import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff, Loader2, Shield } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/store/useAuthStore';
import { AuthShell } from './AuthShell';

const registerSchema = z.object({
  fullName: z.string().min(2, 'Enter your full name'),
  email: z.string().email('Enter a valid email address'),
  workspaceSlug: z
    .string()
    .min(3, 'Workspace slug must be at least 3 characters')
    .regex(/^[a-z0-9-]+$/, 'Only lowercase letters, numbers, and hyphens'),
  password: z.string().min(8, 'Master password must be at least 8 characters'),
  acceptTerms: z.boolean().refine((v) => v, 'Please accept the workspace terms'),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

function getPasswordStrength(password: string): { score: number; label: string; tone: string } {
  if (!password) return { score: 0, label: 'Entropy: Pending input', tone: 'text-muted-foreground' };
  let score = 0;
  if (password.length >= 8) score++;
  if (/[A-Z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  if (score <= 1) return { score, label: 'Entropy: Weak (add caps/symbols)', tone: 'text-destructive' };
  if (score === 2) return { score, label: 'Entropy: Moderate', tone: 'text-warning' };
  if (score === 3) return { score, label: 'Entropy: Strong', tone: 'text-primary' };
  return { score, label: 'Entropy: Maximum strength', tone: 'text-success' };
}

export function RegisterPage() {
  const navigate = useNavigate();
  const registerAccount = useAuthStore((s) => s.register);
  const [showPassword, setShowPassword] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      workspaceSlug: '',
      password: '',
      acceptTerms: false,
    },
  });

  const passwordVal = watch('password');
  const acceptTerms = watch('acceptTerms');
  const strength = getPasswordStrength(passwordVal);

  function handleNameChange(value: string) {
    setValue('fullName', value, { shouldValidate: true });
    const slug = value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    setValue('workspaceSlug', slug ? `${slug}-space` : '');
  }

  async function onSubmit(data: RegisterFormValues) {
    setRegisterError(null);
    try {
      await registerAccount({
        email: data.email.trim(),
        password: data.password,
        name: data.fullName.trim(),
        workspace_name: `${data.fullName.trim()}'s Workspace`,
        workspace_slug: data.workspaceSlug.trim(),
      });
      toast.success('Workspace provisioned');
      navigate('/onboarding', { replace: true });
    } catch (error) {
      setRegisterError(
        error instanceof Error ? error.message : 'Unable to register account',
      );
    }
  }

  return (
    <AuthShell>
      <div className="space-y-5">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-primary-muted/60 px-2.5 py-0.5">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            <span className="text-[11px] font-medium uppercase tracking-wider text-primary">
              Workspace Provisioning
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.015em] text-foreground">
            Create your Kairo workspace
          </h1>
          <p className="text-[13px] text-secondary-foreground">
            Start organizing your memories, knowledge base, and encrypted Gemini access.
          </p>
        </div>

        {registerError && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
          >
            {registerError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="fullName">Full Name</Label>
            <Input
              id="fullName"
              placeholder="Alex Mercer"
              value={watch('fullName')}
              onChange={(e) => handleNameChange(e.target.value)}
            />
            {errors.fullName && (
              <p className="text-xs text-destructive">{errors.fullName.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email">Work Email</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="alex@company.com"
              {...register('email')}
            />
            {errors.email && (
              <p className="text-xs text-destructive">{errors.email.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="workspaceSlug">Workspace URL Slug</Label>
            <div className="flex h-9 items-center rounded-lg border border-border bg-sidebar px-3 focus-within:border-primary">
              <span className="font-mono text-[11px] text-muted-foreground select-none">
                kairo.ai/
              </span>
              <input
                id="workspaceSlug"
                placeholder="my-workspace"
                className="flex-1 bg-transparent font-mono text-xs text-primary focus:outline-none placeholder:text-muted-foreground"
                {...register('workspaceSlug')}
              />
            </div>
            {errors.workspaceSlug && (
              <p className="text-xs text-destructive">{errors.workspaceSlug.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Master Password</Label>
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="font-mono text-[11px] text-primary hover:underline inline-flex items-center gap-1"
              >
                {showPassword ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                <span>{showPassword ? 'Hide' : 'Show'}</span>
              </button>
            </div>
            <Input
              id="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Minimum 8 characters"
              {...register('password')}
            />
            <div className="grid grid-cols-4 gap-1.5 pt-1">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className={cn(
                    'h-1 rounded-full transition-colors duration-200',
                    idx < strength.score ? 'bg-primary' : 'bg-surface-elevated'
                  )}
                />
              ))}
            </div>
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className={strength.tone}>{strength.label}</span>
              <span className="flex items-center gap-1 text-muted-foreground">
                <Shield className="h-3 w-3 text-primary" />
                Argon2id
              </span>
            </div>
            {errors.password && (
              <p className="text-xs text-destructive">{errors.password.message}</p>
            )}
          </div>

          <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
            <Checkbox
              checked={acceptTerms}
              onCheckedChange={(checked) =>
                setValue('acceptTerms', Boolean(checked), { shouldValidate: true })
              }
              className="mt-0.5"
            />
            <span className="text-xs leading-relaxed text-secondary-foreground">
              I agree to Kairo&apos;s workspace security policy and isolated data storage terms.
            </span>
          </label>
          {errors.acceptTerms && (
            <p className="text-xs text-destructive">{errors.acceptTerms.message}</p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Provisioning Workspace...</span>
              </>
            ) : (
              <>
                <span>Create Workspace</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>
        </form>

        <div className="flex items-center justify-between rounded-xl border border-border-subtle bg-surface/60 px-4 py-3 text-[13px]">
          <span className="text-secondary-foreground">Already have a workspace?</span>
          <Link to="/login" className="font-medium text-primary hover:underline">
            Sign in →
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
