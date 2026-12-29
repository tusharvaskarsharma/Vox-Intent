import { useCallback, useState, useEffect, useRef } from 'react';
import { Directory } from './Directory';
import { Result, type ExecuteResponse } from './Result';
import { useReceipt } from './useReceipt';
import { abortSpeech, listenOnce } from './speech';
import { Login } from './Login';
import gsap from 'gsap';
import { Sun, Moon, Mic, Send, Shield, Info, CheckCircle2, AlertTriangle, XCircle, ShieldAlert, Wallet, RefreshCw, Edit3 } from 'lucide-react';
import { Plan } from './Plan';
import './index.css';
import {
  type Intent,
  type TransactionPreview,
  type RiskResult,
  detectMismatches,
  isConfirmationAllowed
} from './intent-comparison';

declare global {
  interface Window {
    SpeechRecognition: any;
    webkitSpeechRecognition: any;
  }
}

type Verdict = 'PASS' | 'WARN' | 'BLOCK';

interface WalletBalance {
  walletAddress: string;
  balanceEth: string;
  balanceUsdc:string;
  remaining:{ETH:string;USDC:string};
  network: string;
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

function App() {
  const [session,setSession]=useState<{token:string;expires:number}|null>(null);
  useEffect(()=>{
    if (!session) return;
    const timer=window.setTimeout(()=>setSession(null),Math.max(0,session.expires-Date.now()));
    return ()=>clearTimeout(timer);
  },[session]);
  const signOut=useCallback(()=>setSession(null),[]);
  if (!session) return <Login apiBase={apiBase} onLogin={(token,expires)=>setSession({token,expires})}/>;
  return <WalletApp accessToken={session.token} signOut={signOut} expires={session.expires} />;
}

function expired(time:number) {return Date.now()>=time}

function Countdown({expires}:{expires:number}){
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>setNow(Date.now()),1000);return ()=>clearInterval(id)},[]);
  const left=Math.max(0,Math.ceil((expires-now)/1000));
  return <p className={left<60?'text-warn text-sm':'text-text-secondary text-sm'}>Session expires in {Math.floor(left/60)}:{String(left%60).padStart(2,'0')}</p>;
}

function WalletApp({accessToken,signOut,expires}:{accessToken:string;signOut:()=>void;expires:number}) {
  const passwordRef=useRef<HTMLInputElement>(null);
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const theme = localStorage.getItem('theme');
    return theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
  });
  const [expiresAt, setExpiresAt] = useState(0);
  const analyzedRef = useRef(false);
  const textRef = useRef('');
  const headers = {
    'Content-Type': 'application/json',
    Authorization: 'Bearer ' + accessToken
  };

  const [requestText, setRequestText] = useState("");
  const [lastAnalyzedText, setLastAnalyzedText] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [intent, setIntent] = useState<Intent | null>(null);
  const [walletBalance, setWalletBalance] = useState<WalletBalance | null>(null);
  const [preview, setPreview] = useState<TransactionPreview | null>(null);
  const [risk, setRisk] = useState<RiskResult | null>(null);
  const [approvalToken, setApprovalToken] = useState<string | null>(null);
  const [isStale, setIsStale] = useState(false);

  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult,setExecutionResult]=useState<ExecuteResponse|null>(null);
  const [page,setPage]=useState<'Wallet'|'Contacts'|'History'>('Wallet');

  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const cardsContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const simulateIdRef = useRef<number>(0);

  /**
   * SECURITY INVARIANT:
   * Any modification (typing, voice dictation, quick-edit) immediately invalidates
   * any pending preview and approval token. In-flight requests are also invalidated.
   * Stale results or previous approval tokens can NEVER be executed.
   */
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

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
  }, [isDarkMode]);

  useEffect(() => () => abortSpeech(recognitionRef), []);

  useEffect(() => {
    if (!approvalToken || isExecuting) return;
    const timeout = window.setTimeout(() => {
      setApprovalToken(null);
      setErrorMsg('Approval expired. Analyze the request again before confirming.');
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [approvalToken, expiresAt, isExecuting]);

  useReceipt(apiBase,accessToken,executionResult,setExecutionResult,signOut);

  const toggleTheme = () => {
    localStorage.setItem('theme', isDarkMode ? 'light' : 'dark');
    setIsDarkMode(!isDarkMode);
  };

  // GSAP animation for dynamically appearing cards
  useEffect(() => {
    if (cardsContainerRef.current) {
      const cards = cardsContainerRef.current.querySelectorAll('.animate-card');
      const newCards = Array.from(cards).filter(card => !card.classList.contains('animated'));

      if (newCards.length > 0) {
        gsap.fromTo(newCards,
          { opacity: 0, y: 30, scale: 0.98 },
          {
            opacity: 1,
            y: 0,
            scale: 1,
            duration: 0.5,
            stagger: 0.08,
            ease: 'power3.out',
            onComplete: () => {
              newCards.forEach(c => c.classList.add('animated'));
            }
          }
        );
      }
    }
  }, [intent, walletBalance, preview, risk, executionResult, isStale]);

  const toggleListening = () => {
    if (isListening) {
      abortSpeech(recognitionRef);
      setIsListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setErrorMsg("Your browser does not support the Web Speech API. Please try a browser like Chrome.");
      return;
    }

    handleTextChange(textRef.current);
    setIsListening(true);
    setErrorMsg(null);
    listenOnce(new SpeechRecognition(),recognitionRef,transcript=>{
      handleTextChange(transcript);
      void handleSimulate(transcript);
    },()=>setIsListening(false),setErrorMsg);
  };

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

    // Reset animated classes for clean GSAP transitions
    if (cardsContainerRef.current) {
      const cards = cardsContainerRef.current.querySelectorAll('.animate-card');
      cards.forEach(c => c.classList.remove('animated'));
    }

    try {
      const response = await fetch(`${apiBase}/api/process`, {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({ text: text.trim() })
      });

      let data: ApiResponse = {};
      try {
        data = await response.json();
      } catch {
        if (!response.ok) throw new Error(`Server error: ${response.status} ${response.statusText}`);
        throw new Error('Received invalid non-JSON response from server');
      }

      // If user modified text or started another simulation while in-flight, discard stale response
      if (currentSimulateId !== simulateIdRef.current) {
        return;
      }

      if (response.status===401) return signOut();
      if (!response.ok) {
        if(data.suggestion)throw new Error('Unknown contact. Did you mean '+data.suggestion+'? Enter the full name and analyze again.');
        if(data.error==='Unknown recipient')throw new Error('Contact not found. Check the spelling or add it under Contacts.');
        throw new Error(data.details || data.error || 'Please repeat the amount, asset and contact.');
      }

      if (data.intent) setIntent(data.intent);
      if (data.balance) setWalletBalance(data.balance);
      if (data.preview) {
        // Ensure recipient address is populated
        const previewWithRecipient = {
          ...data.preview,
          recipient: data.preview.recipient || data.resolvedAddress || ''
        };
        setPreview(previewWithRecipient);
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

  /**
   * Executes the transaction with the backend.
   * Only permitted when isConfirmationAllowed(...) is true.
   */
  const handleExecute = async () => {
    if (isExecuting || !canConfirm || expired(expiresAt)) {
      setErrorMsg("Confirmation blocked: Invalidation, firewall policy, or simulation check not satisfied.");
      return;
    }

    abortSpeech(recognitionRef);
    setIsListening(false);
    const password=passwordRef.current?.value;
    if(!password){setErrorMsg('Re-enter your password to send.');return}
    passwordRef.current!.value='';
    setIsExecuting(true);
    try {
      const response = await fetch(`${apiBase}/api/execute`, {
        method: 'POST',
        headers,
        redirect: 'error',
        body: JSON.stringify({
          intent,
          password,confirmed: true,
          approvalToken
        })
      });

      let data: ExecuteResponse = {};
      try {
        data = await response.json();
      } catch {
        if (!response.ok) throw new Error(`Server error: ${response.status} ${response.statusText}`);
        throw new Error('Received invalid non-JSON response from server');
      }

      if (response.status===401) return signOut();
      if (!response.ok) {
        setExecutionResult({ success: false, error: data.error || 'Execution rejected.', hash: data.hash });
        return;
      }
      const verifiedStatus = data.balanceVerification?.status;
      if (!data.hash || (!data.pending && (data.success !== true ||
          !verifiedStatus || !['passed', 'inconclusive', 'mismatch'].includes(verifiedStatus)))) {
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
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  };

  const getVerdictIcon = (verdict: Verdict) => {
    if (verdict === 'PASS') return <CheckCircle2 className="w-9 h-9 text-success" />;
    if (verdict === 'WARN') return <AlertTriangle className="w-9 h-9 text-warn" />;
    return <ShieldAlert className="w-9 h-9 text-danger" />;
  };

  // Run mismatch detection between transcribed voice input and backend validated intent
  const comparison = detectMismatches(lastAnalyzedText || requestText, intent, preview);

  const canConfirm = !isListening && !comparison.hasMismatch && isConfirmationAllowed(intent, preview, risk, approvalToken, isStale);

  return (
    <div className="w-full max-w-4xl mx-auto pb-24 perspective-container px-4 sm:px-6">
      {/* Header */}
      <header className="flex flex-wrap gap-2 items-center justify-between py-4 mb-3 border-b border-surface-border">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="VoxIntent Logo"
            className="w-10 h-10 rounded-xl object-contain shadow-lg shadow-accent/25 border border-white/10"
          />
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-text-primary">VoxIntent</h1>
            <p className="text-xs text-text-secondary">Voice wallet</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="px-3 py-1.5 rounded-full bg-accent/10 border border-accent/20 flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-accent animate-pulse"></div>
            <span className="text-xs font-mono font-medium text-accent">Sepolia</span>
          </div>
          <button
            onClick={toggleTheme}
            className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            aria-label="Toggle theme"
          >
            {isDarkMode ? <Sun className="w-5 h-5 text-text-secondary" /> : <Moon className="w-5 h-5 text-text-secondary" />}
          </button>
        </div>
      </header>

      <Countdown expires={expires}/>
      <nav className="flex items-center gap-1 mb-5 border-b border-surface-border text-sm" aria-label="Wallet views">
        {(['Wallet','Contacts','History'] as const).map(item=><button key={item}
          className={'flex-1 py-3 rounded-t-xl '+(page===item?'bg-accent/10 text-accent font-semibold':'')}
          disabled={isExecuting} aria-pressed={page===item} onClick={()=>{
            if(page===item)return;
            abortSpeech(recognitionRef);setIsListening(false);
            if(!executionResult)handleTextChange(textRef.current);
            setPage(item);
          }}>{item}</button>)}
      </nav>
      {/* Main Workflow Container */}
      <div className="space-y-6 preserve-3d" ref={cardsContainerRef}>

        {page!=='Wallet'?<Directory onPick={name=>{handleTextChange('Send 0.01 ETH to '+name);setPage('Wallet')}} signOut={signOut} key={page} page={page} token={accessToken} apiBase={apiBase}
          onChange={()=>{if(!executionResult)handleTextChange(textRef.current)}}/>:<>
        {/* Feature 3: Request Panel with Voice Modification & Invalidation */}
        <section className="glass-card p-6 lg:p-8 animate-card">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Mic className="w-5 h-5 text-accent" />
              <h2 className="text-lg font-semibold">Voice or text</h2>
            </div>
            {isStale && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-warn/10 text-warn border border-warn/20 animate-pulse">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                Modified — Revalidation Required
              </span>
            )}
          </div>

          <button className="text-sm text-accent mb-4" disabled={isExecuting} onClick={()=>{
            void fetch(apiBase+'/api/logout',{method:'POST',headers,redirect:'error'}).catch(()=>{});
            signOut();
          }}>Sign out</button>
          <div className="flex flex-wrap gap-3 mb-3 text-sm text-accent">
            {['Check my balance','Send 0.01 ETH to Rahul','Pay 1 USDC to Alice'].map(text=><button key={text} disabled={isProcessing||isExecuting||isListening} onClick={()=>handleTextChange(text)}>{text}</button>)}
          </div>
          <div className="relative">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <input
                  ref={inputRef}
                  maxLength={500}
                  type="text"
                  className="input-field pl-12 h-14 text-base sm:text-lg font-medium shadow-inner"
                  value={requestText}
                  onChange={(e) => handleTextChange(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleSimulate()}
                  placeholder="e.g. Send 0.05 ETH to Rahul, Send 25 USDC to Alice, or Check my balance"
                  disabled={isProcessing || isExecuting}
                />
                <button
                  type="button"
                  onClick={toggleListening}
                  className={`absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-accent ${
                    isListening
                      ? 'text-danger bg-danger/10 animate-pulse'
                      : 'text-text-secondary hover:bg-surface-border cursor-pointer'
                  }`}
                  title="Speak one sentence. Your request will be analyzed automatically."
                  aria-label={isListening ? "Stop listening" : "Start dictating"}
                  disabled={isProcessing || isExecuting}
                >
                  <Mic className={`w-5 h-5 ${isListening ? 'opacity-100' : 'opacity-70'}`} />
                </button>
              </div>
              <button
                className="btn-primary flex items-center justify-center gap-2 h-14 px-8 text-base font-semibold"
                onClick={()=>void handleSimulate()}
                disabled={isProcessing || isExecuting || !requestText.trim()}
              >
                {isProcessing ? (
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                ) : (
                  <>
                    <Send className="w-5 h-5" />
                      <span>{isStale ? "Re-validate" : "Analyze"}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Stale Invalidation Notice */}
          {isStale && (
            <div className="mt-3 p-3 rounded-xl bg-accent/5 border border-accent/20 flex items-center justify-between text-xs sm:text-sm text-text-secondary">
              <span className="flex items-center gap-2">
                <Info className="w-4 h-4 text-accent shrink-0" />
                Review the revised request before continuing.
              </span>
              <button
                onClick={()=>void handleSimulate()}
                disabled={isProcessing || isExecuting || !requestText.trim()}
                className="font-semibold text-accent hover:underline ml-2 shrink-0 cursor-pointer"
              >
                Re-validate Now
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="mt-4 p-4 rounded-xl bg-danger/10 border border-danger/20 flex items-start gap-3">
              <XCircle className="w-5 h-5 text-danger shrink-0 mt-0.5" />
              <p className="text-danger text-sm font-medium">{errorMsg}</p>
            </div>
          )}
        </section>

        <Plan intent={intent} preview={preview} comparison={comparison} lastAnalyzedText={lastAnalyzedText}
          requestText={requestText} isStale={isStale} focusInputForModification={focusInputForModification}/>

        {/* Feature 1 (Part B): Wallet Balance Plan (Read-Only; No Execution) */}
        {walletBalance && !isStale && (
          <section className="glass-card p-6 lg:p-8 animate-card border-accent/30 relative overflow-hidden">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Wallet className="w-6 h-6 text-accent" />
                <div>
                  <h2 className="text-xl font-bold tracking-tight">Wallet Balance (Sepolia)</h2>
                  <p className="text-xs text-text-secondary">Read-only balance query. No transaction or approval token is generated.</p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-accent/10 border border-accent/20 text-accent">
                Read-Only
              </span>
            </div>

            <div className="glass-panel p-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4 mb-4">
              <div className="flex justify-between items-center py-2 border-b border-surface-border/50">
                <span className="text-sm text-text-secondary">Network</span>
                <span className="font-mono text-sm font-medium uppercase">{walletBalance.network} Testnet</span>
              </div>
              <div className="flex justify-between items-center py-2 border-b border-surface-border/50">
                <span className="text-sm text-text-secondary">Available Balance</span>
                <span className="font-mono text-lg font-bold text-accent">
                  {walletBalance.balanceEth} ETH / {walletBalance.balanceUsdc} USDC
                </span>
              </div>
              <div className="md:col-span-2 flex flex-col md:flex-row md:justify-between md:items-center py-2 gap-2">
                <span className="text-sm text-text-secondary shrink-0">Account Address</span>
                <span className="font-mono text-sm text-text-primary bg-surface/50 border border-surface-border px-3 py-1.5 rounded-lg break-all">
                  {walletBalance.walletAddress}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-accent/5 border border-accent/20 text-center text-xs text-text-secondary">
              Remaining today (UTC) {walletBalance.remaining.ETH} ETH / {walletBalance.remaining.USDC} USDC
            </div>
          </section>
        )}

        {/* Security Firewall Verdict Panel */}
        {risk && !isStale && (
          <section className="glass-card p-6 animate-card">
            <div className="flex items-center gap-2 mb-4">
              <Shield className="w-5 h-5 text-accent" />
              <h2 className="text-lg font-semibold">Security Firewall Verdict</h2>
            </div>

            <div className={`rounded-xl border p-5 flex flex-col sm:flex-row gap-5 items-start sm:items-center shadow-inner ${
              risk.verdict === 'PASS' ? 'verdict-pass' :
              risk.verdict === 'WARN' ? 'verdict-warn' : 'verdict-block'
            }`}>
              <div className="shrink-0">
                {getVerdictIcon(risk.verdict)}
              </div>

              <div className="flex-1">
                <div className="flex items-center gap-2 mb-1">
                  <h3 className="text-xl font-bold tracking-tight">{risk.verdict}</h3>
                  <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-surface/40">
                    {risk.verdict === 'PASS' ? 'Safe to Authorize' : risk.verdict === 'WARN' ? 'Execution Blocked: Warning' : 'Execution Blocked: Policy Violation'}
                  </span>
                </div>
                <div className="text-sm opacity-90 font-medium">
                  {risk.verdict === 'PASS'
                    ? 'All security constraints and balance bounds satisfied.'
                    : 'The deterministic firewall flagged this transaction:'}
                </div>

                {risk.reasons.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {risk.reasons.map((reason, idx) => (
                      <li key={idx} className="flex items-start gap-2 text-sm">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-current shrink-0 opacity-70"></span>
                        <span className="opacity-90">{reason}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        )}

        {/* Transaction Authorization Panel */}
        {canConfirm && !executionResult && intent && preview && (
          <section className="glass-card p-6 border-accent/40 animate-card shadow-[0_0_30px_rgba(59,130,246,0.15)] relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-success via-accent to-success"></div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
              <div>
                <h2 className="text-lg font-bold">Transaction Authorization</h2>
                <p className="text-sm text-text-secondary">
                  Check the destination before signing on Sepolia.
                  <strong className="block mt-2 font-mono break-all">{preview.recipient}</strong>
                </p>
              </div>

              <button
                type="button"
                onClick={focusInputForModification}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-text-secondary hover:text-accent transition-colors self-start sm:self-auto cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Need to change anything?</span>
              </button>
            </div>

              <label>Operator password<input key={approvalToken} ref={passwordRef} type="password" autoComplete="off" maxLength={256} className="input-field my-3" /></label>
              <button
              className="w-full bg-success hover:bg-success/90 text-white shadow-lg shadow-success/30 hover:shadow-success/40 py-4 rounded-xl font-bold text-lg transition-all duration-300 hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-3 cursor-pointer"
              onClick={handleExecute}
              disabled={isExecuting}
            >
              {isExecuting ? (
                <>
                  <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                  <span>Signing & Broadcasting on Sepolia...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-6 h-6" />
                  <span>
                    Confirm & Send {intent?.action === 'send_usdc' ? (preview.amount || preview.amountEth) : preview.amountEth} {intent?.action === 'send_usdc' ? 'USDC' : 'ETH'}
                  </span>
                </>
              )}
            </button>
          </section>
        )}

        {executionResult && <Result result={executionResult}/>}
        </>}
      </div>
    </div>
  );
}

export default App;
