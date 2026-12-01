import { useRef, useState } from 'react';
import { ArrowRight, KeyRound, Lock, Shield } from 'lucide-react';
import { normalizeReferralInput, verifyReferralCode } from '../auth/referralCodes';

interface ReferralGateScreenProps {
  onVerified: () => void;
}

export function ReferralGateScreen({ onVerified }: ReferralGateScreenProps) {
  const [code, setCode] = useState('');
  const [checking, setChecking] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [interacted, setInteracted] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (val: string) => {
    const cleaned = normalizeReferralInput(val);
    setCode(cleaned);
    if (errorMessage) {
      setErrorMessage(null);
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setInteracted(true);

    if (!/^\d{6}$/.test(code)) {
      setErrorMessage('Please enter a complete 6-digit referral code.');
      inputRef.current?.focus();
      return;
    }

    setChecking(true);
    setErrorMessage(null);
    try {
      const ok = await verifyReferralCode(code);
      if (ok) {
        onVerified();
      } else {
        setErrorMessage('Invalid referral code. Check the 6 digits and try again.');
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    } finally {
      setChecking(false);
    }
  };

  const showError = Boolean(errorMessage);
  const digits = Array.from({ length: 6 }, (_, i) => code[i] ?? '');

  return (
    <div className="min-h-screen flex flex-col justify-between bg-slate-950 text-slate-100 px-4 py-8">
      <header className="mx-auto w-full max-w-md flex items-center justify-between text-xs text-slate-400">
        <div className="flex items-center gap-2 font-semibold text-slate-200">
          <Shield className="h-4 w-4 text-amber-400" />
          <span>Brevitech Sanitise</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-800 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300">
          <Lock className="h-3 w-3 text-amber-400" />
          Private Beta
        </span>
      </header>

      <main className="mx-auto w-full max-w-md my-auto py-8">
        <section className="rounded-3xl border border-slate-800 bg-slate-900/90 p-7 sm:p-8 shadow-2xl space-y-6">
          <div className="space-y-2 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800 border border-slate-700 text-amber-400">
              <KeyRound className="h-6 w-6" />
            </div>
            <h1 className="text-xl font-bold tracking-tight text-white">
              Enter 6-Digit Referral Code
            </h1>
            <p className="text-xs leading-relaxed text-slate-400">
              Access to Brevitech AI Based Classification Redactor is restricted to invited users.
              All document redaction runs locally in your browser once unlocked.
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-5">
            <div className="space-y-2">
              <label
                htmlFor="referral-code-input"
                className="block text-xs font-medium text-slate-300"
              >
                6-digit access code
              </label>
              <p id="referral-hint" className="text-[11px] text-slate-400">
                Enter or paste the 6 numeric digits provided to you.
              </p>

              {/* Accessible single numeric input overlaid cleanly with visual 6-slot guides */}
              <div className="relative">
                <input
                  ref={inputRef}
                  id="referral-code-input"
                  name="referralCode"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  autoFocus
                  required
                  value={code}
                  onChange={(e) => handleChange(e.target.value)}
                  onBlur={() => setInteracted(true)}
                  aria-invalid={showError || (interacted && code.length > 0 && code.length < 6) ? 'true' : 'false'}
                  aria-describedby={showError ? 'referral-hint referral-error' : 'referral-hint'}
                  placeholder="000000"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/90 px-4 py-3.5 text-center font-mono text-2xl tracking-[0.55em] text-white placeholder:text-slate-700 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                />
              </div>

              {/* Subtle digit indicator pills */}
              <div aria-hidden="true" className="grid grid-cols-6 gap-2 pt-1">
                {digits.map((d, idx) => (
                  <div
                    key={idx}
                    className={`h-1 rounded-full transition-colors ${
                      d ? 'bg-amber-400' : 'bg-slate-800'
                    }`}
                  />
                ))}
              </div>
            </div>

            <div role="status" aria-live="polite" className="min-h-5 text-center">
              {errorMessage && (
                <p id="referral-error" className="text-xs font-medium text-rose-400">
                  {errorMessage}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={checking}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-amber-400 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:opacity-60"
            >
              <span>{checking ? 'Verifying...' : 'Unlock Redactor'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </section>
      </main>

      <footer className="text-center text-[11px] text-slate-500">
        Client-side verification · Zero tracking · Nullify 68M local browser inference
      </footer>
    </div>
  );
}
