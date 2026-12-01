import { useEffect } from 'react';
import { ArrowRight, CheckCircle2, Shield } from 'lucide-react';

interface LandingTransitionProps {
  onComplete: () => void;
}

export function LandingTransition({ onComplete }: LandingTransitionProps) {
  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const delayMs = prefersReduced ? 650 : 2100;
    const timer = window.setTimeout(onComplete, delayMs);
    return () => window.clearTimeout(timer);
  }, [onComplete]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-white px-6 overflow-hidden">
      <div className="bt-landing-stage relative flex flex-col items-center text-center max-w-md space-y-6">
        {/* Animated Shield Emblem */}
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="bt-landing-ring absolute h-28 w-28 rounded-full border border-emerald-400/40"
          />
          <div className="bt-landing-emblem relative flex h-20 w-20 items-center justify-center rounded-3xl bg-slate-900 border border-slate-700 shadow-2xl">
            <Shield className="h-10 w-10 text-emerald-400" />
            <span className="bt-landing-check absolute -bottom-1.5 -right-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-slate-950 shadow-lg">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </div>
        </div>

        <div className="bt-landing-copy space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-400">
            Access Granted
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
            Brevitech Sanitise
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Initializing local browser-only Nullify 68M redaction workspace...
          </p>
        </div>

        {/* Clean visual sweep bar */}
        <div
          aria-hidden="true"
          className="h-1 w-56 overflow-hidden rounded-full bg-slate-800"
        >
          <div className="bt-landing-bar h-full w-full origin-left rounded-full bg-gradient-to-r from-emerald-400 to-amber-300" />
        </div>

        <button
          type="button"
          onClick={onComplete}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-900/80 px-4 py-2 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          Continue now
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
