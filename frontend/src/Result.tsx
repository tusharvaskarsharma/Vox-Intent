import { AlertTriangle, CheckCircle2, Clock, ExternalLink, XCircle } from 'lucide-react';
import { CopyButton } from './CopyButton';
import type { BalanceVerificationDetails, VerificationChecklistItem } from './intent-comparison';

export interface ExecuteResponse {
  success?: boolean;
  pending?: boolean;
  hash?: string;
  error?: string;
  message?: string;
  checklist?: VerificationChecklistItem[];
  balanceVerification?: BalanceVerificationDetails;
}

export function Result({ result }: { result: ExecuteResponse }) {
  const { pending, success, hash, error, checklist, balanceVerification: details } = result;

  const statusTone = pending
    ? 'verdict-warn'
    : success
      ? 'verdict-pass'
      : 'verdict-block';

  return (
    <section aria-live="polite" className="ui-card anim-panel p-5 sm:p-6 space-y-4">
      <div className={`rounded-lg border p-4 flex items-start gap-3 ${statusTone}`}>
        {pending ? (
          <Clock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        ) : success ? (
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        ) : (
          <XCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">
            {pending
              ? 'Waiting for confirmation'
              : success
                ? 'Transfer confirmed'
                : 'Transfer update'}
          </h2>
          <p className="text-sm mt-1">
            {error ||
              (pending
                ? 'Broadcast status is pending. Keep the hash and do not send again.'
                : result.message)}
          </p>
        </div>
      </div>

      {hash && (
        <div className="ui-panel px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs text-text-secondary">Transaction hash</p>
            <a
              className="inline-flex items-center gap-1.5 font-mono text-xs sm:text-sm text-accent hover:underline break-all mt-0.5"
              href={'https://sepolia.etherscan.io/tx/' + hash}
              target="_blank"
              rel="noreferrer"
            >
              <span>{hash}</span>
              <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            </a>
          </div>
          <CopyButton value={hash} label="transaction hash" />
        </div>
      )}

      {details?.status === 'mismatch' && (
        <p role="alert" className="p-3 rounded-lg verdict-warn border text-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>The balance changes differ from the expected amounts. Review other wallet activity.</span>
        </p>
      )}

      {checklist && checklist.length > 0 && (
        <ul className="divide-y divide-surface-border border border-surface-border rounded-lg px-4 text-sm">
          {checklist.map((item, idx) => (
            <li
              key={item.id}
              className="anim-row py-2.5 flex items-center justify-between gap-3"
              style={{ animationDelay: `${Math.min(idx * 45, 225)}ms` }}
            >
              <span className="text-text-primary">{item.label}</span>
              <span
                className={`px-2 py-0.5 rounded text-xs font-semibold capitalize ${
                  item.status === 'passed'
                    ? 'verdict-pass border'
                    : item.status === 'failed'
                      ? 'verdict-block border'
                      : 'verdict-warn border'
                }`}
              >
                {item.status}
              </span>
            </li>
          ))}
        </ul>
      )}

      {details && (
        <details className="ui-panel px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium text-text-primary">
            Advanced · fees and raw units
          </summary>
          {checklist?.map((item) => (
            <p className="text-xs text-text-secondary break-all mt-2.5" key={item.id}>
              <strong className="text-text-primary">{item.label}:</strong> {item.description}
            </p>
          ))}
          <dl className="mt-4 space-y-1.5 text-xs">
            {Object.entries(details)
              .filter(([key]) => key !== 'details')
              .map(([key, value]) => (
                <div key={key} className="flex flex-wrap justify-between gap-2 py-1 border-t border-surface-border">
                  <dt className="text-text-secondary capitalize">
                    {key.replace(/([A-Z])/g, ' $1')}
                  </dt>
                  <dd className="font-mono break-all text-text-primary">{value}</dd>
                </div>
              ))}
          </dl>
        </details>
      )}
    </section>
  );
}
