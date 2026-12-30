import { AlertCircle, CheckCircle2, Edit3, FileText, ShieldAlert } from 'lucide-react';
import { CopyButton } from './CopyButton';
import type { ComparisonResult, Intent, TransactionPreview } from './intent-comparison';

export function Plan({
  intent,
  preview,
  comparison,
  lastAnalyzedText,
  requestText,
  isStale,
  focusInputForModification,
}: {
  intent: Intent | null;
  preview: TransactionPreview | null;
  comparison: ComparisonResult;
  lastAnalyzedText: string;
  requestText: string;
  isStale: boolean;
  focusInputForModification: () => void;
}) {
  if (!intent || isStale) return null;

  const asset = preview?.asset || (intent.action === 'send_usdc' ? 'USDC' : 'ETH');
  const amount = preview?.amount || preview?.amountEth || intent.amount || '';
  const spokenText = lastAnalyzedText || requestText;

  return (
    <div className="space-y-4">
      <section aria-labelledby="comparison-heading" className="ui-card anim-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="comparison-heading" className="text-lg font-semibold text-text-primary">
              Request review
            </h2>
            <p className="text-xs text-text-secondary">
              Compare your phrase against what the server parsed ({(intent.confidence * 100).toFixed(0)}% confidence).
            </p>
          </div>

          {comparison.hasMismatch ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold verdict-warn border">
              <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Needs review
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold verdict-pass border">
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
              Request matches
            </span>
          )}
        </div>

        <div className="ui-panel px-4 py-3 text-sm">
          <span className="text-xs text-text-secondary block mb-1">Your request</span>
          <p className="font-mono text-text-primary break-words">&ldquo;{spokenText}&rdquo;</p>
        </div>

        {comparison.discrepancies.length > 0 && (
          <div role="alert" className="p-3.5 rounded-lg verdict-warn border text-sm space-y-1">
            <p className="font-semibold flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
              Review these differences before continuing
            </p>
            <ul className="list-disc list-inside text-xs space-y-0.5">
              {comparison.discrepancies.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm border-collapse">
            <thead>
              <tr className="border-b border-surface-border text-text-secondary">
                <th className="py-2 pr-3 font-medium">Field</th>
                <th className="py-2 pr-3 font-medium">You said</th>
                <th className="py-2 font-medium">Interpreted</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-surface-border">
              {comparison.comparisons.map((row) => (
                <tr key={row.field}>
                  <td className="py-2.5 pr-3 font-medium text-text-secondary whitespace-nowrap">
                    {row.field}
                  </td>
                  <td className="py-2.5 pr-3 font-mono text-text-primary break-words">
                    {row.voiceValue}
                  </td>
                  <td
                    className={`py-2.5 font-mono font-semibold break-words ${
                      row.isMatch ? 'text-success' : 'text-warn'
                    }`}
                  >
                    {row.executedValue}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-text-secondary">
          Verify the amount, asset, and full address below. A matching transcript alone does not make a transfer safe.
        </p>
      </section>

      {intent.action !== 'balance' && preview && (
        <section
          aria-labelledby="plan-heading"
          className="ui-card anim-panel p-5 sm:p-6 space-y-5"
          style={{ animationDelay: '60ms' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-5 h-5 text-accent" aria-hidden="true" />
              <div>
                <h2 id="plan-heading" className="text-lg font-semibold text-text-primary">
                  Execution plan
                </h2>
                <p className="text-xs text-text-secondary">
                  Confirmed transaction parameters and estimated Sepolia gas costs.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={focusInputForModification}
              className="btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              Modify request
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="ui-panel p-3.5">
              <p className="text-xs text-text-secondary">Amount &amp; asset</p>
              <p className="text-lg font-bold tabular-nums text-text-primary mt-0.5">
                {amount} {asset}
              </p>
            </div>
            <div className="ui-panel p-3.5">
              <p className="text-xs text-text-secondary">Recipient contact</p>
              <p className="text-lg font-bold text-text-primary mt-0.5">{intent.recipient}</p>
            </div>
          </div>

          <dl className="divide-y divide-surface-border text-sm border border-surface-border rounded-lg px-4">
            <div className="py-3 flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">Resolved recipient address</dt>
              <dd className="flex items-center gap-2 min-w-0">
                <span className="font-mono text-xs sm:text-sm text-text-primary break-all">
                  {preview.recipient}
                </span>
                <CopyButton value={preview.recipient} label="recipient address" />
              </dd>
            </div>

            {preview.sender && (
              <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">Sender account</dt>
                <dd className="font-mono text-xs sm:text-sm text-text-primary break-all">
                  {preview.sender}
                </dd>
              </div>
            )}

            <div className="py-3 flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">Network</dt>
              <dd className="font-mono text-text-primary">{preview.network} (Chain ID 11155111)</dd>
            </div>

            {preview.contractAddress && (
              <div className="py-3 flex flex-wrap items-center justify-between gap-2">
                <dt className="text-text-secondary">USDC contract</dt>
                <dd className="font-mono text-xs sm:text-sm text-text-primary break-all">
                  {preview.contractAddress}
                </dd>
              </div>
            )}

            <div className="py-3 flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">Gas limit (10% buffer)</dt>
              <dd className="font-mono tabular-nums text-text-primary">
                {preview.gasLimit ?? preview.estimatedGas} units
              </dd>
            </div>

            <div className="py-3 flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">Maximum ETH debit (incl. gas)</dt>
              <dd className="font-mono font-semibold tabular-nums text-text-primary">
                {preview.totalCostEth} ETH
              </dd>
            </div>

            <div className="py-3 flex flex-wrap items-center justify-between gap-2">
              <dt className="text-text-secondary">EVM simulation</dt>
              <dd
                className={`font-semibold inline-flex items-center gap-1.5 ${
                  preview.simulationStatus === 'success' ? 'text-success' : 'text-danger'
                }`}
              >
                {preview.simulationStatus === 'success' ? (
                  <>
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    Passed
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                    {preview.failureReason || 'Simulation reverted'}
                  </>
                )}
              </dd>
            </div>
          </dl>

          <details className="ui-panel px-4 py-3 text-xs sm:text-sm">
            <summary className="cursor-pointer font-medium text-text-primary">
              Advanced · gas price cap and raw estimate
            </summary>
            <dl className="mt-3 space-y-1.5 text-xs">
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-text-secondary">Raw gas estimate</dt>
                <dd className="font-mono tabular-nums">{preview.estimatedGas} units</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-2">
                <dt className="text-text-secondary">Max fee per gas</dt>
                <dd className="font-mono tabular-nums">{preview.maxFeePerGas || 'unknown'} wei</dd>
              </div>
            </dl>
          </details>
        </section>
      )}
    </div>
  );
}
