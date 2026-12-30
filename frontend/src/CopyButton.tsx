import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { IconSwap } from './IconSwap';

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      className="btn-ghost text-xs px-2.5 min-h-[36px] shrink-0"
      aria-label={copied ? `${label} copied` : `Copy ${label}`}
      title={copied ? 'Copied' : `Copy ${label}`}
    >
      <IconSwap
        active={copied}
        activeIcon={<Check className="w-3.5 h-3.5 text-success" />}
        inactiveIcon={<Copy className="w-3.5 h-3.5" />}
      />
      <span className={copied ? 'text-success font-medium' : undefined}>
        {copied ? 'Copied' : 'Copy'}
      </span>
    </button>
  );
}
