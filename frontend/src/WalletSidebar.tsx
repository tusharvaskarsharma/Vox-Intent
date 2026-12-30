import { ArrowRight, ShieldCheck, Users, Wallet } from 'lucide-react';
import type { Contact } from './ContactsPanel';
import type { WalletBalance } from './BalanceCard';

export function WalletSidebar({
  walletBalance,
  contacts,
  isProcessing,
  isExecuting,
  onCheckBalance,
  onPickContact,
  onOpenContacts,
}: {
  walletBalance: WalletBalance | null;
  contacts: Contact[];
  isProcessing: boolean;
  isExecuting: boolean;
  onCheckBalance: () => void;
  onPickContact: (name: string) => void;
  onOpenContacts: () => void;
}) {
  return (
    <aside aria-label="Wallet summary and shortcuts" className="space-y-4">
      <section className="ui-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-primary">Wallet snapshot</h2>
          </div>
          <span className="text-xs font-mono text-text-secondary">Chain 11155111</span>
        </div>

        {walletBalance ? (
          <div className="grid grid-cols-2 gap-2.5">
            <div className="ui-panel p-3">
              <span className="text-xs text-text-secondary block">ETH</span>
              <strong className="text-base tabular-nums text-text-primary">
                {walletBalance.balanceEth}
              </strong>
            </div>
            <div className="ui-panel p-3">
              <span className="text-xs text-text-secondary block">USDC</span>
              <strong className="text-base tabular-nums text-text-primary">
                {walletBalance.balanceUsdc}
              </strong>
            </div>
          </div>
        ) : (
          <p className="text-xs text-text-secondary leading-relaxed">
            Fetch live Sepolia ETH, USDC, and remaining daily UTC allowance without creating a transaction.
          </p>
        )}

        <button
          type="button"
          className="btn-secondary w-full min-h-[40px] text-xs"
          disabled={isProcessing || isExecuting}
          onClick={onCheckBalance}
        >
          <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
          {walletBalance ? 'Refresh balance' : 'Check Sepolia balance'}
        </button>
      </section>

      <section className="ui-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-text-primary">Quick recipients</h2>
          </div>
          <button
            type="button"
            onClick={onOpenContacts}
            className="text-xs font-medium text-accent hover:underline cursor-pointer"
          >
            Manage ({contacts.length})
          </button>
        </div>

        {contacts.length === 0 ? (
          <p className="text-xs text-text-secondary">
            No contacts yet. Add verified Sepolia recipients under Contacts before sending.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {contacts.slice(0, 4).map((c) => (
              <li key={c._id ?? c.name}>
                <button
                  type="button"
                  disabled={isProcessing || isExecuting}
                  onClick={() => onPickContact(c.name)}
                  className="pressable w-full text-left ui-panel px-3 py-2 flex items-center justify-between gap-2 hover:border-accent cursor-pointer disabled:opacity-50"
                >
                  <div className="min-w-0">
                    <span className="text-sm font-medium text-text-primary block truncate">
                      {c.name}
                    </span>
                    <span className="text-xs font-mono text-text-secondary block truncate">
                      {c.walletAddress}
                    </span>
                  </div>
                  <ArrowRight className="w-3.5 h-3.5 text-text-secondary shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="ui-card p-5 space-y-2.5">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-success" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-text-primary">Safety guardrails</h2>
        </div>
        <ul className="text-xs text-text-secondary space-y-1.5 list-disc list-inside">
          <li>Only saved address-book contacts can receive transfers.</li>
          <li>Transfers exceeding 50% of balance or daily UTC limits are blocked.</li>
          <li>Every send requires preview, simulation pass, and password re-entry.</li>
        </ul>
      </section>
    </aside>
  );
}
