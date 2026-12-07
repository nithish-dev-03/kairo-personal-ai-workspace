import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LockOpen, Network, ShieldCheck, Sparkles } from 'lucide-react';
import { FadeContent } from '@/components/reactbits/FadeContent';

interface AuthShellProps {
  children: ReactNode;
}

/**
 * Split-screen Auth layout mirroring the Stitch Login / Sign Up / Forgot Password screens.
 */
export function AuthShell({ children }: AuthShellProps) {
  return (
    <div className="relative min-h-dvh w-full flex flex-col lg:flex-row bg-transparent text-foreground selection:bg-primary-muted selection:text-primary">
      {/* Left Form Column */}
      <div className="w-full lg:w-1/2 flex flex-col justify-between min-h-dvh bg-background/55 backdrop-blur-xl px-4 sm:px-6 lg:px-10 py-5 sm:py-6 z-10">
        <div className="flex items-center justify-between">
          <Link to="/login" className="flex items-center gap-2.5 group">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-surface">
              <Network className="h-4 w-4 text-primary transition-transform duration-300 group-hover:rotate-45" />
            </div>
            <span className="text-[15px] font-medium tracking-tight text-foreground">
              Kairo
            </span>
          </Link>

          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-primary" />
            <span className="font-mono text-[11px] text-secondary-foreground">
              KAIRO WORKSPACE
            </span>
          </div>
        </div>

        <main className="mx-auto my-auto w-full max-w-[420px] py-8">
          <FadeContent yOffset={8}>{children}</FadeContent>
        </main>

        <footer className="flex flex-wrap items-center justify-between gap-2 pt-4 text-[11px] text-secondary-foreground">
          <span>© 2026 Kairo Workspace</span>
          <div className="flex items-center gap-4">
            <Link to="/register" className="hover:text-foreground transition-colors">
              Create account
            </Link>
            <Link to="/forgot-password" className="hover:text-foreground transition-colors">
              Reset password
            </Link>
          </div>
        </footer>
      </div>

      {/* Right Ambient Showcase Panel */}
      <aside className="hidden lg:flex lg:w-1/2 min-h-screen bg-surface-lowest relative overflow-hidden flex-col justify-between p-10 border-l border-border-subtle">
        <div className="kairo-dot-grid absolute inset-0 opacity-60 pointer-events-none" />
        <div className="pointer-events-none absolute -right-24 -top-20 h-96 w-96 rounded-full bg-[#38bdf8]/12 blur-[130px]" />
        <div className="pointer-events-none absolute bottom-10 left-10 h-72 w-72 rounded-full bg-[#8b5cf6]/12 blur-[120px]" />

        <div className="relative z-10 flex justify-end">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface glass-control px-3 py-1">
            <LockOpen className="h-3.5 w-3.5 text-info" />
            <span className="font-mono text-[11px] uppercase tracking-wider text-secondary-foreground">
              Workspace Ready
            </span>
          </div>
        </div>

        <div className="relative z-10 mx-auto my-auto w-full max-w-[500px]">
          {/* Vector Context Graph Illustration */}
          <div className="relative mb-10 flex h-52 w-full items-center justify-center rounded-2xl border border-border-subtle bg-sidebar glass-surface p-4">
            <svg
              className="h-full w-full"
              fill="none"
              viewBox="0 0 400 200"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <line stroke="rgba(255, 255, 255, 0.18)" strokeDasharray="3 3" strokeWidth="1.25" x1="70" y1="100" x2="155" y2="52" />
              <line stroke="rgba(56, 189, 248, 0.35)" strokeWidth="1.25" x1="70" y1="100" x2="155" y2="148" />
              <line stroke="rgba(255, 255, 255, 0.22)" strokeWidth="1.25" x1="155" y1="52" x2="245" y2="82" />
              <line stroke="#34D399" strokeWidth="1.4" x1="155" y1="148" x2="245" y2="82" />
              <line stroke="#8B5CF6" strokeWidth="1.75" x1="245" y1="82" x2="330" y2="105" />
              <circle cx="70" cy="100" fill="rgba(56, 189, 248, 0.25)" stroke="#38BDF8" strokeWidth="1.5" r="5" />
              <circle cx="155" cy="52" fill="#34D399" r="4" />
              <circle cx="155" cy="148" fill="#A0A6B8" r="5" />
              <circle cx="245" cy="82" fill="#8B5CF6" r="6.5" />
              <circle cx="330" cy="105" fill="#38BDF8" r="4.5" />
            </svg>

            <div className="absolute bottom-3.5 left-4 flex items-center gap-2 rounded-lg border border-border bg-surface-elevated glass-control px-2.5 py-1.5">
              <Network className="h-3.5 w-3.5 text-primary" />
              <span className="font-mono text-[11px] text-foreground">
                Context graph converged
              </span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="inline-flex items-center gap-1.5 rounded-sm bg-primary-muted px-2.5 py-1">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span className="text-[11px] font-medium uppercase tracking-wider text-primary">
                Personal AI Workspace
              </span>
            </div>
            <h2 className="text-[30px] font-semibold leading-[38px] tracking-[-0.02em] text-foreground">
              Deterministic speed for personal cognition.
            </h2>
            <p className="text-base leading-relaxed text-secondary-foreground">
              Ambient intelligence designed to quietly orchestrate memories, knowledge bases,
              tasks, and multi-agent workflows without visual friction.
            </p>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between pt-6">
          <div className="flex items-center gap-2">
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary-muted">
              <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            </div>
            <span className="text-xs text-secondary-foreground">
              Local-first UI · Ready for FastAPI
            </span>
          </div>
          <span className="font-mono text-[11px] text-muted-foreground">
            KAIRO // CLIENT v0.1
          </span>
        </div>
      </aside>
    </div>
  );
}
