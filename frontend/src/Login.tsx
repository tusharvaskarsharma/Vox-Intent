import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Lock, Mic, Moon, ShieldCheck, Sun } from 'lucide-react';
import { IconSwap } from './IconSwap';

export function Login({
  apiBase,
  onLogin,
  isDarkMode,
  onToggleTheme,
}: {
  apiBase: string;
  onLogin: (token: string, expires: number) => void;
  isDarkMode: boolean;
  onToggleTheme: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12">
      <aside className="lg:col-span-5 bg-slate-950 text-slate-100 p-6 sm:p-10 lg:p-12 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-800">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt=""
              className="w-9 h-9 rounded-lg object-contain border border-slate-700"
            />
            <div>
              <span className="font-bold text-base tracking-tight text-white block">VoxIntent</span>
              <span className="text-xs text-slate-400">Sepolia testnet console</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="lg:hidden pressable inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-lg text-slate-300 hover:bg-slate-800"
            aria-label={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            <IconSwap
              active={isDarkMode}
              activeIcon={<Sun className="w-4 h-4" />}
              inactiveIcon={<Moon className="w-4 h-4" />}
            />
          </button>
        </div>

        <div className="my-8 lg:my-0 space-y-6 max-w-md">
          <h1 className="anim-hero text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
            Voice-guided Sepolia transfers with deterministic verification.
          </h1>
          <p className="anim-hero text-sm text-slate-300 leading-relaxed" style={{ animationDelay: '90ms' }}>
            Dictate or type a command, review the parsed transfer side by side, and verify every transaction against firewall rules before signing.
          </p>

          <ul className="anim-hero space-y-3 text-sm text-slate-300 pt-2" style={{ animationDelay: '180ms' }}>
            <li className="flex items-start gap-2.5">
              <Mic className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Voice dictation never triggers a broadcast without explicit confirmation.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Address-book resolution, EVM simulation, and daily UTC spend caps.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Step-up password verification required on every transfer and contact edit.</span>
            </li>
          </ul>
        </div>

        <p className="text-xs text-slate-400">
          Single-operator testnet console · Sessions expire after 15 minutes.
        </p>
      </aside>

      <main className="lg:col-span-7 flex flex-col justify-between p-6 sm:p-10">
        <div className="hidden lg:flex justify-end">
          <button
            type="button"
            onClick={onToggleTheme}
            className="btn-secondary min-h-[40px] px-3 py-1.5 text-xs"
            aria-label={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {isDarkMode ? (
              <>
                <Sun className="w-4 h-4" aria-hidden="true" />
                Light mode
              </>
            ) : (
              <>
                <Moon className="w-4 h-4" aria-hidden="true" />
                Dark mode
              </>
            )}
          </button>
        </div>

        <div className="w-full max-w-md mx-auto my-auto py-4">
          <section className="ui-card anim-panel p-6 sm:p-8 space-y-6" style={{ animationDelay: '80ms' }}>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-surface-muted border border-surface-border text-text-secondary mb-3">
                <Lock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                Operator authentication
              </div>
              <h2 className="font-bold text-2xl tracking-tight text-text-primary">Sign in</h2>
              <p className="text-sm text-text-secondary mt-1">
                Enter your operator password to open the wallet workspace.
              </p>
            </div>

            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (busy) return;
                const form = event.currentTarget;
                const password = new FormData(form).get('password');
                form.reset();
                setShowPassword(false);
                setError('');
                setBusy(true);
                try {
                  const url = new URL(apiBase, window.location.origin);
                  if (
                    url.protocol !== 'https:' &&
                    !['localhost', '127.0.0.1'].includes(url.hostname)
                  ) {
                    throw Error();
                  }
                  const res = await fetch(apiBase + '/api/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ password }),
                    redirect: 'error',
                  });
                  const data = await res.json();
                  if (res.ok && data.token) {
                    onLogin(data.token, data.expiresAt);
                  } else {
                    setError(
                      res.status === 429
                        ? 'Too many attempts. Try again in a minute.'
                        : 'Sign-in failed. Check your password.'
                    );
                  }
                } catch {
                  setError('Cannot reach the wallet service. Check your connection.');
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label htmlFor="login-password" className="block text-sm font-medium text-text-primary">
                Operator password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  className="input-field pr-11"
                  required
                  maxLength={256}
                  autoComplete="current-password"
                  aria-describedby="login-password-help"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="pressable absolute right-1.5 top-1/2 -translate-y-1/2 p-2 rounded-md text-text-secondary hover:text-text-primary"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  <IconSwap
                    active={showPassword}
                    activeIcon={<EyeOff className="w-4 h-4" />}
                    inactiveIcon={<Eye className="w-4 h-4" />}
                  />
                </button>
              </div>
              <p id="login-password-help" className="text-xs text-text-secondary mt-2">
                Set in the backend with <code className="font-mono">npm run setup-password</code>. Never enter a wallet key.
              </p>

              {error && (
                <p
                  role="alert"
                  className="mt-4 p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-sm font-medium"
                >
                  {error}
                </p>
              )}

              <button disabled={busy} className="btn-primary mt-5 w-full">
                {busy ? 'Signing in…' : 'Sign in to console'}
              </button>
            </form>
          </section>
        </div>

        <div className="text-center text-xs text-text-secondary">
          Sepolia chain ID 11155111 · No browser storage used for tokens
        </div>
      </main>
    </div>
  );
}
