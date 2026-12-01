import { useState } from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, MailCheck, ShieldAlert } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuthStore } from '@/store/useAuthStore';
import { AuthShell } from './AuthShell';

const forgotSchema = z.object({
  email: z.string().email('Enter the email associated with your workspace'),
});

type ForgotFormValues = z.infer<typeof forgotSchema>;

export function ForgotPasswordPage() {
  const forgotPassword = useAuthStore((s) => s.forgotPassword);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [devResetToken, setDevResetToken] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotSchema),
  });

  async function onSubmit(data: ForgotFormValues) {
    setErrorMsg(null);
    try {
      const response = await forgotPassword(data.email.trim());
      setSentTo(data.email.trim());
      setDevResetToken(response.reset_token ?? null);
      toast.success(response.message);
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'Unable to process recovery request',
      );
    }
  }

  const resetPath = devResetToken
    ? `/reset-password?token=${encodeURIComponent(devResetToken)}`
    : '/reset-password';

  return (
    <AuthShell>
      <div className="space-y-6">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary-foreground hover:text-primary transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to login</span>
        </Link>

        <div className="space-y-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-border bg-surface-elevated">
            <ShieldAlert className="h-5 w-5 text-primary" />
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-primary">
            <span>Recovery Protocol</span>
            <span className="text-muted-foreground">•</span>
            <span className="text-secondary-foreground">Auth-Flow</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-[-0.015em] text-foreground">
            Reset your password
          </h1>
          <p className="text-sm text-secondary-foreground">
            Enter the email associated with your Kairo workspace to request a password reset token.
          </p>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-[13px] text-destructive"
          >
            {errorMsg}
          </div>
        )}

        {sentTo ? (
          <div className="rounded-xl border border-primary/40 bg-primary-muted/40 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <MailCheck className="h-5 w-5 text-primary mt-0.5 shrink-0" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">Recovery Request Accepted</p>
                <p className="text-[13px] text-secondary-foreground">
                  If an account exists for <span className="font-mono text-foreground">{sentTo}</span>, a password reset link has been issued.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" asChild>
                <Link to={resetPath}>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Open Reset Password Form</span>
                </Link>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setSentTo(null);
                  setDevResetToken(null);
                  reset();
                }}
              >
                Try another email
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="recovery-email">Workspace Email</Label>
              <Input
                id="recovery-email"
                type="email"
                placeholder="you@company.com"
                {...register('email')}
              />
              {errors.email && (
                <p className="text-xs text-destructive">{errors.email.message}</p>
              )}
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Issuing Recovery Link...</span>
                </>
              ) : (
                <>
                  <span>Send Recovery Link</span>
                  <ArrowRight className="h-4 w-4" />
                </>
              )}
            </Button>
          </form>
        )}
      </div>
    </AuthShell>
  );
}
