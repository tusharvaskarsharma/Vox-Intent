import { Wallet } from 'lucide-react';
import { CopyButton } from './CopyButton';

export interface WalletBalance {
  walletAddress: string;
  balanceEth: string;
  balanceUsdc: string;
  remaining: { ETH: string; USDC: string };
  network: string;
}

export function BalanceCard({ walletBalance }: { walletBalance: WalletBalance }) {
  return (
    <section aria-labelledby="balance-heading" className="ui-card anim-panel p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Wallet className="w-5 h-5 text-accent" aria-hidden="true" />
          <div>
            <h2 id="balance-heading" className="text-lg font-semibold text-text-primary">
              Wallet balance
            </h2>
            <p className="text-xs text-text-secondary">
              Read-only check on {walletBalance.network} testnet. No transaction was created.
            </p>
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-md text-xs font-medium bg-surface-muted border border-surface-border text-text-secondary">
          Read-only
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="ui-panel p-4">
          <p className="text-xs text-text-secondary font-medium">Sepolia ETH</p>
          <p className="text-2xl font-bold tabular-nums text-text-primary mt-1">
            {walletBalance.balanceEth} <span className="text-sm font-medium text-text-secondary">ETH</span>
          </p>
          <p className="text-xs text-text-secondary mt-2 tabular-nums">
            Remaining today (UTC): {walletBalance.remaining.ETH} ETH
          </p>
        </div>

        <div className="ui-panel p-4">
          <p className="text-xs text-text-secondary font-medium">Sepolia USDC</p>
          <p className="text-2xl font-bold tabular-nums text-text-primary mt-1">
            {walletBalance.balanceUsdc} <span className="text-sm font-medium text-text-secondary">USDC</span>
          </p>
          <p className="text-xs text-text-secondary mt-2 tabular-nums">
            Remaining today (UTC): {walletBalance.remaining.USDC} USDC
          </p>
        </div>
      </div>

      <div className="ui-panel px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-text-secondary">Wallet address</p>
          <p className="font-mono text-xs sm:text-sm text-text-primary break-all mt-0.5">
            {walletBalance.walletAddress}
          </p>
        </div>
        <CopyButton value={walletBalance.walletAddress} label="wallet address" />
      </div>
    </section>
  );
}
