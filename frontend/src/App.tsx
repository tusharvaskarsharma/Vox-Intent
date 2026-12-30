import { useCallback, useEffect, useRef, useState } from 'react';
import { Info, LogOut, Mic, MicOff, Moon, RefreshCw, Send, Sun, XCircle } from 'lucide-react';
import { AuthorizationCard } from './AuthorizationCard';
import { BalanceCard, type WalletBalance } from './BalanceCard';
import type { Contact } from './ContactsPanel';
import { Directory } from './Directory';
import { IconSwap } from './IconSwap';
import { Login } from './Login';
import { Plan } from './Plan';
import { Result, type ExecuteResponse } from './Result';
import { WalletSidebar } from './WalletSidebar';
import { abortSpeech, listenOnce } from './speech';
import { useReceipt } from './useReceipt';
import {
  type Intent,
  type RiskResult,
  type TransactionPreview,
  detectMismatches,
  isConfirmationAllowed,
} from './intent-comparison';

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

interface ApiResponse {
  intent?: Intent;
  resolvedAddress?: string;
  balance?: WalletBalance;
  preview?: TransactionPreview;
  risk?: RiskResult;
  approvalToken?: string;
  expiresAt?: number;
  details?: string;
  suggestion?: string;
  error?: string;
}

const apiBase = import.meta.env.VITE_API_BASE_URL;

function expired(time: number) {
  return Date.now() >= time;
}

function Countdown({ expires }: { expires: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.ceil((expires - now) / 1000));
  return (
    <span className={`text-xs tabular-nums ${left < 60 ? 'text-amber-300 font-medium' : 'text-slate-400'}`}>
      Session expires in {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  );
}

function App() {
  const [session, setSession] = useState<{ token: string; expires: number } | null>(null);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const theme = localStorage.getItem('theme');
    return theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  const toggleTheme = useCallback(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme-switching', 'true');
    setIsDarkMode((prev) => {
      const next = !prev;
      localStorage.setItem('theme', next ? 'dark' : 'light');
      root.classList.toggle('dark', next);
      return next;
    });
    void window.getComputedStyle(root).color;
    requestAnimationFrame(() => root.removeAttribute('data-theme-switching'));
  }, []);

  useEffect(() => {
    if (!session) return;
    const timer = window.setTimeout(() => setSession(null), Math.max(0, session.expires - Date.now()));
    return () => clearTimeout(timer);
  }, [session]);

  const signOut = useCallback(() => setSession(null), []);

  if (!session) {
    return (
      <Login
        apiBase={apiBase}
        onLogin={(token, expires) => setSession({ token, expires })}
        isDarkMode={isDarkMode}
        onToggleTheme={toggleTheme}
      />
    );
  }

  return (
    <WalletApp
      accessToken={session.token}
      signOut={signOut}
      expires={session.expires}
      isDarkMode={isDarkMode}
      onToggleTheme={toggleTheme}
    />
  );
}

function WalletApp({
  accessToken,
  signOut,
  expires,
  isDarkMode,
  onToggleTheme,
}: {
  accessToken: string;
  signOut: () => void;
  expires: number;
  isDarkMode: boolean;
  onToggleTheme: () => void;
}) {
  const passwordRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<any>(null);
  const analyzedRef = useRef(false);
  const textRef = useRef('');
  const simulateIdRef = useRef(0);

  const [expiresAt, setExpiresAt] = useState(0);
  const [requestText, setRequestText] = useState('');
  const [lastAnalyzedText, setLastAnalyzedText] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [walletBalance, setWalletBalance] = useState<WalletBalance | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactsRev, setContactsRev] = useState(0);
  const [preview, setPreview] = useState<TransactionPreview | null>(null);
  const [risk, setRisk] = useState<RiskResult | null>(null);
  const [approvalToken, setApprovalToken] = useState<string | null>(null);
  const [isStale, setIsStale] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<ExecuteResponse | null>(null);
  const [page, setPage] = useState<'Wallet' | 'Contacts' | 'History'>('Wallet');
  const [isListening, setIsListening] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const tabRefs = useRef<Record<'Wallet' | 'Contacts' | 'History', HTMLButtonElement | null>>({
    Wallet: null,
    Contacts: null,
    History: null,
  });
  const [indicator, setIndicator] = useState({ left: 0, width: 0, ready: false });

  useEffect(() => {
    function measure() {
      const btn = tabRefs.current[page];
      const nav = navRef.current;
      if (!btn || !nav) return;
      setIndicator({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        ready: true,
      });
    }
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [page]);

  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + accessToken,
  };

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(apiBase + '/api/contacts', {
      headers: { Authorization: 'Bearer ' + accessToken },
      signal: ctrl.signal,
      redirect: 'error',
    })
      .then((res) => {
        if (res.status === 401) {
          signOut();
          return null;
        }
        return res.ok ? res.json() : null;
      })
      .then((rows) => {
        if (Array.isArray(rows) && !ctrl.signal.aborted) setContacts(rows);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [accessToken, contactsRev, signOut]);

  const handleTextChange = (newText: string) => {
    textRef.current = newText;
    setRequestText(newText);
    simulateIdRef.current++;
    setIsProcessing(false);
    setErrorMsg(null);
    setApprovalToken(null);
    setPreview(null);
    setIntent(null);
    setRisk(null);
    setWalletBalance(null);
    setExecutionResult(null);
    setIsStale(Boolean(analyzedRef.current && newText.trim()));
  };

  useEffect(() => () => abortSpeech(recognitionRef), []);

  useEffect(() => {
    if (!approvalToken || isExecuting) return;
    const timeout = window.setTimeout(() => {
      setApprovalToken(null);
      setErrorMsg('Approval expired. Analyze the request again before confirming.');
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [approvalToken, expiresAt, isExecuting]);

  useReceipt(apiBase, accessToken, executionResult, setExecutionResult, signOut);

  const handleSimulate = async (text = textRef.current) => {
    if (!text.trim() || isExecuting || isProcessing) return;
    abortSpeech(recognitionRef);
    setIsListening(false);

    const currentSimulateId = ++simulateIdRef.current;
    setIsProcessing(true);
    setErrorMsg(null);
    setIntent(null);
    setWalletBalance(null);
    setPreview(null);
    setRisk(null);
    setApprovalToken(null);
    setExecutionResult(null);
    setIsStale(false);
    analyzedRef.current = true;
    setLastAnalyzedText(text.trim());

    try {
      const response = await fetch(`${apiBase}/api/process`, {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({ text: text.trim() }),
      });

      let data: ApiResponse = {};
      try {
        data = await response.json();
      } catch {
        if (!response.ok) throw new Error(`Server error: ${response.status} ${response.statusText}`);
        throw new Error('Received invalid non-JSON response from server');
      }

      if (currentSimulateId !== simulateIdRef.current) return;
      if (response.status === 401) return signOut();
      if (!response.ok) {
        if (data.suggestion) {
          throw new Error(
            'Unknown contact. Did you mean ' + data.suggestion + '? Enter the full name and analyze again.'
          );
        }
        if (data.error === 'Unknown recipient') {
          throw new Error('Contact not found. Check the spelling or add it under Contacts.');
        }
        throw new Error(data.details || data.error || 'Please repeat the amount, asset and contact.');
      }

      if (data.intent) setIntent(data.intent);
      if (data.balance) setWalletBalance(data.balance);
      if (data.preview) {
        setPreview({
          ...data.preview,
          recipient: data.preview.recipient || data.resolvedAddress || '',
        });
      }
      if (data.risk) setRisk(data.risk);
      if (data.approvalToken && data.expiresAt && !expired(data.expiresAt)) {
        setExpiresAt(data.expiresAt);
        setApprovalToken(data.approvalToken);
      }
    } catch (err) {
      if (currentSimulateId === simulateIdRef.current) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (currentSimulateId === simulateIdRef.current) {
        setIsProcessing(false);
      }
    }
  };

  const toggleListening = () => {
    if (isListening) {
      abortSpeech(recognitionRef);
      setIsListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setErrorMsg('Your browser does not support voice dictation. Type your command below instead.');
      return;
    }

    handleTextChange(textRef.current);
    setIsListening(true);
    setErrorMsg(null);
    listenOnce(
      new SpeechRecognition(),
      recognitionRef,
      (transcript) => {
        handleTextChange(transcript);
        void handleSimulate(transcript);
      },
      () => setIsListening(false),
      setErrorMsg
    );
  };

  const comparison = detectMismatches(lastAnalyzedText || requestText, intent, preview);
  const canConfirm =
    !isListening &&
    !comparison.hasMismatch &&
    isConfirmationAllowed(intent, preview, risk, approvalToken, isStale);

  const handleExecute = async () => {
    if (isExecuting || !canConfirm || expired(expiresAt)) {
      setErrorMsg('Confirmation blocked: Invalidation, firewall policy, or simulation check not satisfied.');
      return;
    }

    abortSpeech(recognitionRef);
    setIsListening(false);
    const password = passwordRef.current?.value;
    if (!password) {
      setErrorMsg('Re-enter your password to send.');
      return;
    }
    passwordRef.current!.value = '';
    setIsExecuting(true);
    try {
      const response = await fetch(`${apiBase}/api/execute`, {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({
          intent,
          password,
          confirmed: true,
          approvalToken,
        }),
      });

      let data: ExecuteResponse = {};
      try {
        data = await response.json();
      } catch {
        if (!response.ok) throw new Error(`Server error: ${response.status} ${response.statusText}`);
        throw new Error('Received invalid non-JSON response from server');
      }

      if (response.status === 401) return signOut();
      if (!response.ok) {
        setExecutionResult({ success: false, error: data.error || 'Execution rejected.', hash: data.hash });
        return;
      }
      const verifiedStatus = data.balanceVerification?.status;
      if (
        !data.hash ||
        (!data.pending &&
          (data.success !== true ||
            !verifiedStatus ||
            !['passed', 'inconclusive', 'mismatch'].includes(verifiedStatus)))
      ) {
        throw new Error('Unrecognized execution response');
      }
      setExecutionResult(data);
    } catch {
      setExecutionResult({ success: false, error: 'Status unknown. Check your wallet before resubmitting.' });
    } finally {
      setApprovalToken(null);
      setIsExecuting(false);
    }
  };

  const focusInputForModification = () => {
    inputRef.current?.focus();
    inputRef.current?.select();
  };

  const firstRecipient = contacts[0]?.name || 'Rahul';
  const secondRecipient = contacts[1]?.name || firstRecipient;
  const samplePrompts = [
    'Check my balance',
    `Send 0.01 ETH to ${firstRecipient}`,
    `Pay 1 USDC to ${secondRecipient}`,
  ];
  const step = executionResult ? 3 : intent && !isStale ? 2 : 1;

  return (
    <div className="min-h-screen flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <header className="bg-slate-950 text-slate-100 border-b border-slate-800">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt=""
              className="w-9 h-9 rounded-lg object-contain border border-slate-700"
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-white">VoxIntent</h1>
                <span className="px-2 py-0.5 rounded text-xs font-mono font-medium bg-slate-800 border border-slate-700 text-sky-300">
                  Sepolia
                </span>
              </div>
              <Countdown expires={expires} />
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="pressable inline-flex items-center justify-center min-h-[40px] min-w-[40px] px-2.5 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
              aria-label={isDarkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              <IconSwap
                active={isDarkMode}
                activeIcon={<Sun className="w-4 h-4" />}
                inactiveIcon={<Moon className="w-4 h-4" />}
              />
            </button>
            <button
              type="button"
              className="pressable inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-medium bg-slate-900 border border-slate-700 text-slate-100 hover:bg-slate-800 cursor-pointer disabled:opacity-50"
              disabled={isExecuting}
              onClick={() => {
                void fetch(apiBase + '/api/logout', { method: 'POST', headers, redirect: 'error' }).catch(() => {});
                signOut();
              }}
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>

        <nav
          ref={navRef}
          aria-label="Wallet views"
          className="relative w-full max-w-6xl mx-auto px-4 sm:px-6 flex gap-1 border-t border-slate-800/80"
        >
          {(['Wallet', 'Contacts', 'History'] as const).map((item) => {
            const active = page === item;
            return (
              <button
                key={item}
                ref={(el) => {
                  tabRefs.current[item] = el;
                }}
                type="button"
                disabled={isExecuting}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  if (active) return;
                  abortSpeech(recognitionRef);
                  setIsListening(false);
                  if (!executionResult) handleTextChange(textRef.current);
                  setPage(item);
                }}
                className={`pressable min-h-[44px] px-4 py-2.5 text-sm font-medium cursor-pointer ${
                  active
                    ? 'text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item}
              </button>
            );
          })}
          {indicator.ready && (
            <span
              aria-hidden="true"
              className="tab-indicator absolute bottom-0 left-0 h-0.5 w-px bg-sky-400 pointer-events-none"
              style={{
                transform: `translateX(${indicator.left}px) scaleX(${indicator.width})`,
              }}
            />
          )}
        </nav>
      </header>

      <main id="main-content" className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 pb-16 flex-1">
        {page !== 'Wallet' ? (
          <div className="max-w-4xl mx-auto">
            <Directory
              key={page}
              page={page}
              token={accessToken}
              apiBase={apiBase}
              signOut={signOut}
              onPick={(name) => {
                handleTextChange('Send 0.01 ETH to ' + name);
                setPage('Wallet');
              }}
              onChange={() => {
                setContactsRev((n) => n + 1);
                if (!executionResult) handleTextChange(textRef.current);
              }}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 space-y-5">
              <section aria-labelledby="composer-heading" className="ui-card p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 id="composer-heading" className="text-lg font-semibold text-text-primary">
                      Command studio
                    </h2>
                    <p className="text-xs text-text-secondary mt-0.5">
                      Speak one sentence or type a transfer request. Every send goes through simulation and password confirmation.
                    </p>
                  </div>

                  <ol aria-label="Transfer workflow steps" className="flex items-center gap-1.5 text-xs">
                    {[
                      { num: 1, label: 'Command' },
                      { num: 2, label: 'Review' },
                      { num: 3, label: 'Receipt' },
                    ].map((s) => (
                      <li
                        key={s.num}
                        className={`px-2 py-1 rounded font-medium ${
                          step === s.num
                            ? 'bg-accent text-white dark:text-slate-950'
                            : step > s.num
                              ? 'verdict-pass border'
                              : 'bg-surface-muted text-text-secondary border border-surface-border'
                        }`}
                      >
                        {s.num}. {s.label}
                      </li>
                    ))}
                  </ol>
                </div>

                <div>
                  <label htmlFor="command-input" className="sr-only">
                    Wallet command
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="command-input"
                      ref={inputRef}
                      maxLength={500}
                      type="text"
                      className="input-field flex-1 min-h-[48px]"
                      value={requestText}
                      onChange={(e) => handleTextChange(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && void handleSimulate()}
                      placeholder={`e.g. Check my balance or Send 0.05 ETH to ${firstRecipient}`}
                      disabled={isProcessing || isExecuting}
                    />

                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={toggleListening}
                        className={`pressable min-h-[48px] px-4 rounded-lg font-medium text-sm border inline-flex items-center justify-center gap-2 cursor-pointer ${
                          isListening
                            ? 'bg-danger text-white dark:text-slate-950 border-danger'
                            : 'bg-surface border-surface-border text-text-primary hover:bg-surface-muted'
                        }`}
                        title="Speak one sentence. Your request will be analyzed automatically."
                        aria-label={isListening ? 'Stop voice dictation' : 'Start voice dictation'}
                        aria-pressed={isListening}
                        disabled={isProcessing || isExecuting}
                      >
                        <IconSwap
                          active={isListening}
                          activeIcon={<MicOff className="w-4 h-4" />}
                          inactiveIcon={<Mic className="w-4 h-4" />}
                        />
                        <span>{isListening ? 'Stop' : 'Speak'}</span>
                      </button>

                      <button
                        type="button"
                        className="btn-primary min-h-[48px] px-5"
                        onClick={() => void handleSimulate()}
                        disabled={isProcessing || isExecuting || !requestText.trim()}
                      >
                        <Send className="w-4 h-4" aria-hidden="true" />
                        <span>{isProcessing ? 'Analyzing…' : isStale ? 'Re-analyze' : 'Analyze'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {isListening && (
                  <p role="status" className="anim-panel flex items-center gap-2.5 text-xs font-medium text-accent bg-accent/10 border border-accent/25 rounded-lg px-3 py-2">
                    <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                      <span className="anim-voice-bar w-0.5 h-full bg-accent rounded-full" />
                      <span className="anim-voice-bar w-0.5 h-full bg-accent rounded-full" style={{ animationDelay: '160ms' }} />
                      <span className="anim-voice-bar w-0.5 h-full bg-accent rounded-full" style={{ animationDelay: '320ms' }} />
                    </span>
                    <span>Listening — speak one sentence in English (auto-analyzes when finished).</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-text-secondary">Quick fill:</span>
                  {samplePrompts.map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      disabled={isProcessing || isExecuting || isListening}
                      onClick={() => {
                        handleTextChange(sample);
                        inputRef.current?.focus();
                      }}
                      className="btn-secondary min-h-[36px] px-3 py-1 text-xs"
                    >
                      {sample}
                    </button>
                  ))}
                </div>

                {isStale && (
                  <div className="ui-panel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                    <span className="inline-flex items-center gap-2 text-text-secondary">
                      <Info className="w-4 h-4 text-accent shrink-0" aria-hidden="true" />
                      <RefreshCw className="w-3.5 h-3.5 text-warn shrink-0" aria-hidden="true" />
                      Command edited. Re-analyze to generate a fresh preview.
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleSimulate()}
                      disabled={isProcessing || isExecuting || !requestText.trim()}
                      className="text-accent font-semibold hover:underline cursor-pointer"
                    >
                      Re-analyze now
                    </button>
                  </div>
                )}

                {errorMsg && (
                  <div role="alert" className="p-3.5 rounded-lg verdict-block border flex items-start gap-2.5 text-sm">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="font-medium">{errorMsg}</p>
                  </div>
                )}
              </section>

              <Plan
                intent={intent}
                preview={preview}
                comparison={comparison}
                lastAnalyzedText={lastAnalyzedText}
                requestText={requestText}
                isStale={isStale}
                focusInputForModification={focusInputForModification}
              />

              {walletBalance && !isStale && <BalanceCard walletBalance={walletBalance} />}

              <AuthorizationCard
                risk={risk}
                isStale={isStale}
                canConfirm={canConfirm}
                hasExecutionResult={Boolean(executionResult)}
                intent={intent}
                preview={preview}
                approvalToken={approvalToken}
                passwordRef={passwordRef}
                isExecuting={isExecuting}
                onExecute={() => void handleExecute()}
                onModify={focusInputForModification}
              />

              {executionResult && <Result result={executionResult} />}
            </div>

            <div className="lg:col-span-4">
              <WalletSidebar
                walletBalance={walletBalance}
                contacts={contacts}
                isProcessing={isProcessing}
                isExecuting={isExecuting}
                onCheckBalance={() => {
                  handleTextChange('Check my balance');
                  void handleSimulate('Check my balance');
                }}
                onPickContact={(name) => {
                  handleTextChange(`Send 0.01 ETH to ${name}`);
                  inputRef.current?.focus();
                }}
                onOpenContacts={() => setPage('Contacts')}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
