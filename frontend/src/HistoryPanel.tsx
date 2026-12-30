import { useState } from 'react';
import { CheckCircle2, Clock, ExternalLink, History, RefreshCw, XCircle } from 'lucide-react';
import { CopyButton } from './CopyButton';

export type HistoryEntry = {
  hash: string;
  createdAt: string;
  recipient: string;
  asset: string;
  amount: string;
  status: string;
};

type Filter = 'all' | 'confirmed' | 'pending' | 'reverted';

export function HistoryPanel({
  history,
  apiBase,
  token,
  signOut,
  onReload,
  message,
  setMessage,
}: {
  history: HistoryEntry[];
  apiBase: string;
  token: string;
  signOut: () => void;
  onReload: () => void;
  message: string;
  setMessage: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const [checkingHash, setCheckingHash] = useState<string | null>(null);

  async function refresh(hash: string) {
    setCheckingHash(hash);
    try {
      const res = await fetch(apiBase + '/api/tx/' + hash, {
        headers: { Authorization: 'Bearer ' + token },
        redirect: 'error',
      });
      if (res.status === 401) return signOut();
      const data = await res.json();
      if (data.hash === hash && data.status) onReload();
      setMessage(data.error || data.message || 'Still pending.');
    } catch {
      setMessage('Cannot check this transaction yet.');
    } finally {
      setCheckingHash(null);
    }
  }

  const visible = filter === 'all' ? history : history.filter((row) => row.status === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs sm:text-sm text-text-secondary">
          Latest 50 transfers submitted from this wallet.
        </p>

        {history.length > 0 && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter history by status">
            {(['all', 'confirmed', 'pending', 'reverted'] as const).map((item) => {
              const count =
                item === 'all'
                  ? history.length
                  : history.filter((row) => row.status === item).length;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={filter === item}
                  onClick={() => setFilter(item)}
                  className={`pressable px-2.5 py-1.5 rounded-md text-xs font-medium capitalize border ${
                    filter === item
                      ? 'bg-accent text-white dark:text-slate-950 border-accent'
                      : 'bg-surface border-surface-border text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {item} ({count})
                </button>
              );
            })}
          </div>
        )}
      </div>

      {message && (
        <p className="text-sm font-medium text-text-primary px-3 py-2 rounded-lg bg-surface-muted border border-surface-border" role="status">
          {message}
        </p>
      )}

      {history.length === 0 ? (
        <div role="status" className="ui-panel p-8 text-center space-y-1.5">
          <History className="w-8 h-8 mx-auto text-text-secondary" aria-hidden="true" />
          <p className="text-sm font-medium text-text-primary">No transfers yet</p>
          <p className="text-xs text-text-secondary">
            Confirmed and pending Sepolia broadcasts from this wallet will appear here.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <p role="status" className="text-sm text-text-secondary py-6 text-center">
          No {filter} transfers found.
        </p>
      ) : (
        <ul className="divide-y divide-surface-border border border-surface-border rounded-lg">
          {visible.map((row, idx) => {
            const tone =
              row.status === 'confirmed'
                ? 'verdict-pass border'
                : row.status === 'reverted'
                  ? 'verdict-block border'
                  : 'verdict-warn border';
            return (
              <li
                key={row.hash}
                className="anim-row p-4 space-y-2.5"
                style={{ animationDelay: `${Math.min(idx * 40, 240)}ms` }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-base tabular-nums text-text-primary">
                    {row.amount} {row.asset}
                  </strong>
                  <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-semibold capitalize ${tone}`}>
                    {row.status === 'confirmed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : row.status === 'reverted' ? (
                      <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    {row.status}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs sm:text-sm font-mono text-text-secondary break-all">
                    To: {row.recipient}
                  </p>
                  <span className="text-xs text-text-secondary">
                    {new Date(row.createdAt).toLocaleString()}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    className="btn-secondary min-h-[36px] px-3 py-1.5 text-xs"
                    href={'https://sepolia.etherscan.io/tx/' + row.hash}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Etherscan
                    <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                  <CopyButton value={row.hash} label="transaction hash" />
                  {row.status === 'pending' && (
                    <button
                      type="button"
                      disabled={checkingHash === row.hash}
                      className="btn-ghost min-h-[36px] px-3 py-1.5 text-xs"
                      onClick={() => void refresh(row.hash)}
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${checkingHash === row.hash ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      {checkingHash === row.hash ? 'Checking…' : 'Check status'}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
