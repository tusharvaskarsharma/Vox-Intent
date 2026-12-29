import { Mic, Shield, Info, CheckCircle2, AlertTriangle, XCircle, Edit3, Lock, Activity, AlertCircle, FileText } from 'lucide-react';
import type { Intent, TransactionPreview, ComparisonResult } from './intent-comparison';

export function Plan({intent,preview,comparison,lastAnalyzedText,requestText,isStale,focusInputForModification}:{
  intent:Intent|null;preview:TransactionPreview|null;comparison:ComparisonResult;
  lastAnalyzedText:string;requestText:string;isStale:boolean;focusInputForModification:()=>void
}){
  return <>
        {/* Feature 2: “What you said vs. what executes” Panel */}
        {intent && !isStale && (
          <section className="glass-card p-6 animate-card border-accent/20">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Info className="w-5 h-5 text-accent" />
                <h2 className="text-lg font-semibold">What You Said vs. What Executes</h2>
              </div>
              <div className="flex items-center gap-2">
                {comparison.hasMismatch ? (
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-warn/10 border border-warn/30 text-warn flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Discrepancy Detected
                  </span>
                ) : (
                  <span className="px-3 py-1 rounded-full text-xs font-bold bg-success/10 border border-success/30 text-success flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Request matches
                  </span>
                )}
              </div>
            </div>

            {/* Mismatch warnings banner */}
            {comparison.discrepancies.length > 0 && (
              <div className="mb-4 p-4 rounded-xl bg-warn/10 border border-warn/30 text-warn text-sm">
                <div className="font-semibold flex items-center gap-2 mb-1">
                  <AlertCircle className="w-4 h-4" />
                  Review these differences
                </div>
                <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm pl-2">
                  {comparison.discrepancies.map((d, i) => (
                    <li key={i}>{d}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Side-by-Side Comparison Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left Column: What You Said */}
              <div className="glass-panel p-4 border-l-4 border-l-accent/70">
                <div className="text-xs text-text-secondary font-semibold uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Mic className="w-3.5 h-3.5 text-accent" />
                  Your request
                </div>
                <blockquote className="font-mono text-sm sm:text-base text-text-primary bg-surface/60 border border-surface-border p-3 rounded-lg mb-3 italic break-words">
                  &ldquo;{lastAnalyzedText || requestText}&rdquo;
                </blockquote>
                <div className="space-y-2 text-xs">
                  {comparison.comparisons.map((c, idx) => (
                    <div key={idx} className="flex justify-between items-center py-1 border-b border-surface-border/40">
                      <span className="text-text-secondary font-medium">{c.field}</span>
                      <span className="font-mono font-semibold text-text-primary truncate max-w-[180px]">{c.voiceValue}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right Column: What Executes */}
              <div className="glass-panel p-4 border-l-4 border-l-success">
                <div className="text-xs text-text-secondary font-semibold uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-success" />
                  Interpreted request
                </div>
                <div className="font-mono text-sm sm:text-base text-text-primary bg-surface/60 border border-surface-border p-3 rounded-lg mb-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-accent">{intent.action.toUpperCase()}</span>
                    <span className="text-xs text-text-secondary">{(intent.confidence * 100).toFixed(0)}% confidence</span>
                  </div>
                </div>
                <div className="space-y-2 text-xs">
                  {comparison.comparisons.map((c, idx) => (
                    <div key={idx} className="flex justify-between items-center py-1 border-b border-surface-border/40">
                      <span className="text-text-secondary font-medium">{c.field}</span>
                      <span className={`font-mono font-semibold truncate max-w-[180px] ${c.isMatch ? 'text-success' : 'text-warn'}`}>
                        {c.executedValue}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-3 text-center text-xs text-text-secondary italic">
              Check the amount, asset and full address before confirming. A matching transcript alone cannot establish that a transfer is safe.
            </div>
          </section>
        )}

        {/* Feature 1: Plan Card (for Send Intent) */}
        {intent && intent.action !== 'balance' && preview && !isStale && (
          <section className="glass-card p-6 lg:p-8 animate-card relative overflow-hidden border-accent/30 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-6">
              <div className="flex items-center gap-2">
                <FileText className="w-6 h-6 text-accent" />
                <div>
                  <h2 className="text-xl font-bold tracking-tight">Execution Plan</h2>
                  <p className="text-xs text-text-secondary">Comprehensive review of verified facts and estimated runtime costs</p>
                </div>
              </div>

              {/* Quick Voice Modification Trigger */}
              <button
                type="button"
                onClick={focusInputForModification}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-surface border border-surface-border hover:border-accent hover:text-accent transition-colors self-start sm:self-auto cursor-pointer"
                title="Edit or revise this request"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Modify Plan</span>
              </button>
            </div>

            {/* Section A: Confirmed Facts */}
            <div className="mb-6">
              <div className="flex items-center gap-2 mb-3">
                <Lock className="w-4 h-4 text-success" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-success">Confirmed Execution Facts</h3>
                <span className="text-xs text-text-secondary">(Immutable on-chain parameters)</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 glass-panel p-4">
                <div className="flex justify-between items-center py-1.5 border-b border-surface-border/40">
                  <span className="text-xs text-text-secondary">Action</span>
                  <span className="font-mono text-sm font-bold text-text-primary uppercase">{intent.action}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-surface-border/40">
                  <span className="text-xs text-text-secondary">Asset</span>
                  <span className="font-mono text-sm font-bold text-accent">{preview.asset || (intent.action === 'send_usdc' ? 'USDC' : 'ETH')}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-surface-border/40">
                  <span className="text-xs text-text-secondary">Transfer Amount</span>
                  <span className="font-mono text-base font-bold text-text-primary">
                    {preview.amount || preview.amountEth} {preview.asset || (intent.action === 'send_usdc' ? 'USDC' : 'ETH')}
                  </span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-surface-border/40">
                  <span className="text-xs text-text-secondary">Network</span>
                  <span className="font-mono text-sm font-medium text-text-primary">{preview.network} (Chain ID: 11155111)</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-surface-border/40">
                  <span className="text-xs text-text-secondary">Resolved Contact</span>
                  <span className="font-mono text-sm font-bold text-text-primary">{intent.recipient}</span>
                </div>
                <div className="flex justify-between items-center py-1.5 border-b border-surface-border/40">
                  <span className="text-xs text-text-secondary">Sender Account</span>
                  <span className="font-mono text-xs text-text-secondary truncate max-w-[200px]" title={preview.sender}>
                    {preview.sender || 'Sender account'}
                  </span>
                </div>

                <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between py-1.5 gap-1">
                  <span className="text-xs text-text-secondary shrink-0">Recipient Address (Resolved)</span>
                  <span className="font-mono text-xs font-semibold text-accent bg-accent/10 px-2.5 py-1 rounded-md break-all">
                    {preview.recipient}
                  </span>
                </div>

                {preview.contractAddress && (
                  <div className="md:col-span-2 flex flex-col sm:flex-row sm:items-center justify-between py-1.5 gap-1 border-t border-surface-border/40 pt-2">
                    <span className="text-xs text-text-secondary shrink-0">USDC Contract Address</span>
                    <span className="font-mono text-xs text-text-secondary bg-surface/50 border border-surface-border px-2.5 py-1 rounded-md break-all">
                      {preview.contractAddress}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Section B: Estimated Runtime Parameters */}
            <div>
              <div className="flex items-center gap-2 mb-3">
                <Activity className="w-4 h-4 text-accent" />
                <h3 className="text-sm font-bold uppercase tracking-wider text-accent">Estimated Runtime Parameters</h3>
                <span className="text-xs text-text-secondary">(Dynamic network estimates; subject to live block conditions)</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 glass-panel p-4">
                <div className="p-3 rounded-lg bg-surface/40 border border-surface-border">
                  <div className="text-xs text-text-secondary font-medium mb-1">Gas limit (10% buffer)</div>
                  <div className="font-mono text-base font-bold text-text-primary">
                    {preview.gasLimit ?? preview.estimatedGas} <span className="text-xs font-sans text-text-secondary font-normal">units</span>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-surface/40 border border-surface-border">
                  <div className="text-xs text-text-secondary font-medium mb-1">Maximum fee per gas</div>
                  <div className="font-mono text-base font-bold text-text-primary">
                    <details><summary className="cursor-pointer text-sm">Advanced</summary>{preview.maxFeePerGas || 'unknown'} wei</details>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-surface/40 border border-surface-border">
                  <div className="text-xs text-text-secondary font-medium mb-1">Maximum ETH debit including gas</div>
                  <div className="font-mono text-base font-bold text-accent">
                    {preview.totalCostEth} <span className="text-xs font-sans text-text-secondary font-normal">ETH</span>
                  </div>
                </div>

                <div className="md:col-span-3 p-3 rounded-lg bg-surface/40 border border-surface-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-text-secondary font-medium">EVM Simulation Status:</span>
                    <span className={`font-mono text-sm font-bold ${preview.simulationStatus === 'success' ? 'text-success' : 'text-danger'}`}>
                      {preview.simulationStatus.toUpperCase()}
                    </span>
                  </div>
                  {preview.simulationStatus === 'success' ? (
                    <span className="text-xs text-success flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Revert simulation passed cleanly
                    </span>
                  ) : (
                    <span className="text-xs text-danger flex items-center gap-1">
                      <XCircle className="w-3.5 h-3.5" /> {preview.failureReason || 'Simulation reverted'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}

  </>
}
