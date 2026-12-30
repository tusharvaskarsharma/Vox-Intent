import { useState, type RefObject } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, Eye, EyeOff, Shield, ShieldAlert } from 'lucide-react';
import { IconSwap } from './IconSwap';
import type { Intent, RiskResult, TransactionPreview } from './intent-comparison';

export function AuthorizationCard({
  risk,
  isStale,
  canConfirm,
  hasExecutionResult,
  intent,
  preview,
  approvalToken,
  passwordRef,
  isExecuting,
  onExecute,
  onModify,
}: {
  risk: RiskResult | null;
  isStale: boolean;
  canConfirm: boolean;
  hasExecutionResult: boolean;
  intent: Intent | null;
  preview: TransactionPreview | null;
  approvalToken: string | null;
  passwordRef: RefObject<HTMLInputElement | null>;
  isExecuting: boolean;
  onExecute: () => void;
  onModify: () => void;
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <>
      {risk && !isStale && (
        <section
          aria-labelledby="firewall-heading"
          className="ui-card anim-panel p-5 sm:p-6 space-y-3"
          style={{ animationDelay: '100ms' }}
        >
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-accent" aria-hidden="true" />
            <h2 id="firewall-heading" className="text-lg font-semibold text-text-primary">
              Security firewall verdict
            </h2>
          </div>

          <div
            className={`rounded-lg border p-4 flex items-start gap-3 ${
              risk.verdict === 'PASS'
                ? 'verdict-pass'
                : risk.verdict === 'WARN'
                  ? 'verdict-warn'
                  : 'verdict-block'
            }`}
          >
            {risk.verdict === 'PASS' ? (
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            ) : risk.verdict === 'WARN' ? (
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            )}

            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-bold text-base">{risk.verdict}</h3>
                <span className="text-xs font-medium px-2 py-0.5 rounded bg-surface/60 border border-current/20">
                  {risk.verdict === 'PASS'
                    ? 'Ready to authorize'
                    : risk.verdict === 'WARN'
                      ? 'Blocked · Warning'
                      : 'Blocked · Policy violation'}
                </span>
              </div>
              <p className="text-sm mt-1">
                {risk.verdict === 'PASS'
                  ? 'All policy checks and balance bounds passed.'
                  : 'The deterministic firewall blocked this transfer:'}
              </p>
              {risk.reasons.length > 0 && (
                <ul className="mt-2.5 list-disc list-inside space-y-1 text-sm">
                  {risk.reasons.map((reason, idx) => (
                    <li key={idx}>{reason}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {canConfirm && !hasExecutionResult && intent && preview && (
        <section
          aria-labelledby="authorize-heading"
          className="ui-card anim-panel p-5 sm:p-6 border-2 border-accent/40 space-y-4"
          style={{ animationDelay: '140ms' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="authorize-heading" className="text-lg font-bold text-text-primary">
                Authorize &amp; send on Sepolia
              </h2>
              <p className="text-xs sm:text-sm text-text-secondary mt-1">
                Confirm the destination address and re-enter your operator password to sign.
              </p>
            </div>

            <button
              type="button"
              onClick={onModify}
              className="btn-ghost min-h-[38px] px-3 py-1.5 text-xs"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              Change request
            </button>
          </div>

          <div className="ui-panel px-3.5 py-2.5">
            <span className="text-xs text-text-secondary block">Destination address</span>
            <strong className="font-mono text-xs sm:text-sm text-text-primary break-all">
              {preview.recipient}
            </strong>
          </div>

          <div>
            <label htmlFor="execute-password" className="block text-sm font-medium text-text-primary">
              Operator password
            </label>
            <div className="relative mt-1.5">
              <input
                id="execute-password"
                key={approvalToken}
                ref={passwordRef}
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                maxLength={256}
                className="input-field pr-11"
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
          </div>

          <button
            type="button"
            className="pressable w-full min-h-[48px] px-5 py-3 rounded-lg font-semibold text-base bg-success hover:opacity-90 text-white dark:text-slate-950 disabled:opacity-50 disabled:pointer-events-none inline-flex items-center justify-center gap-2 cursor-pointer"
            onClick={onExecute}
            disabled={isExecuting}
          >
            <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
            <span>
              {isExecuting
                ? 'Signing & broadcasting on Sepolia…'
                : `Confirm & Send ${
                    intent.action === 'send_usdc'
                      ? preview.amount || preview.amountEth
                      : preview.amountEth
                  } ${intent.action === 'send_usdc' ? 'USDC' : 'ETH'}`}
            </span>
          </button>
        </section>
      )}
    </>
  );
}
