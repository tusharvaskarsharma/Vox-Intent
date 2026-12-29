import { checkSpend, limitsFor, SpendError } from './spending';
import { installContacts, ensureNames, suggest, validContact } from './contacts';
import { deployment, assertSafeDriver } from './deployment';
import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import crypto from 'crypto';
import { validateIntent, SendIntent, CONFIDENCE_THRESHOLD } from './intent';
import { extractIntent } from './extractor';
import {
  constructUnsignedTransaction,
  simulateAndPreviewTransaction,
  publicClient,
  getSenderAccount,
  TransactionPreview,
  UnsignedTransaction,
  ExecutionError,
  getSepoliaUsdcAddress,
  erc20Abi,
  assertSepoliaChainId,
  executeAndVerifyTransaction, pollTransaction, transactions
} from './blockchain';
import { evaluateRisk, FirewallConfig } from './firewall';
import { formatEther, parseEther, formatUnits, parseUnits } from 'viem';
import { connectDB, getContactsCollection } from './db';
import { installAuth, report } from './access';

export interface ApprovalTokenData {
  sessionId: string;
  asset?: 'ETH' | 'USDC';
  contact?: string;
  confidence?: number;
  contractAddress?: string;
  sender?: string;
  recipient: string;
  amount: string;
  amountRaw?: string;
  network: string;
  estimatedGas: string;
  maxCostEth?: string;
  gasLimit?: string;
  maxFeePerGas?: string;
  expiresAt: number;
}

/**
 * SINGLE-INSTANCE LIMITATION:
 * Approval tokens are stored in an in-memory Map. This guarantees single-use and
 * atomic deletion within a single Node.js process. In a horizontally scaled / clustered
 * multi-instance production environment, this must be replaced with a distributed,
 * atomic key-value store (e.g. Redis with atomic GETDEL or Lua scripts) with TTL.
 */
export const approvalTokens = new Map<string, ApprovalTokenData>();
// The local wallet has one operator and one current preview.
export function pruneApprovals(){
  for(const [key,item] of approvalTokens) if(item.expiresAt<=Date.now())approvalTokens.delete(key);
}
setInterval(pruneApprovals,30000).unref();

async function snapshot(address:`0x${string}`,usdc:boolean){
  const [eth,token]=await Promise.all([
    publicClient.getBalance({address}),
    usdc ? publicClient.readContract({address:getSepoliaUsdcAddress(),abi:erc20Abi,functionName:'balanceOf',args:[address]}):undefined,
    assertSepoliaChainId()
  ]);
  return {eth,usdc:token};
}
let latestRequest = 0;
let executing = false;


// Only load .env file when NOT running tests, ensuring tests remain self-contained and clean
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const app = express();
const {host,port,allowedOrigins,trustProxy}=deployment(process.env);
app.set('trust proxy',trustProxy);
app.use(helmet());
app.use((req, res, next) => {
  const origin = req.get('Origin');
  if (origin && !allowedOrigins.includes(origin)) {
    return res.status(403).json({ error: 'Not allowed by CORS' });
  }
  next();
});
app.use(cors({ origin: allowedOrigins }));
app.use('/api', (_req,res,next)=>{res.set('Cache-Control','no-store'); next()}, express.json({ limit: '10kb' }));
installAuth(app);
installContacts(app,()=>{latestRequest++;approvalTokens.clear()},()=>executing);
const jsonError: express.ErrorRequestHandler = (err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large.' });
  }
  res.status(400).json({ error: 'Invalid JSON body' });
};
app.use(jsonError);

app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Backend is running' });
});

// Only process.env.NODE_ENV === 'test' may activate test-only rate-limit bypasses
export const isTestMode = () => process.env.NODE_ENV === 'test';

const processLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => (isTestMode() ? 1000 : 30),
  skip: () => isTestMode(),
  message: { error: 'Too many requests, please try again later.' }
});

app.post('/api/process', processLimiter, async (req, res) => {
  try {
    let payload = req.body;

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }

    const bodyKeys = Object.keys(payload);
    if (bodyKeys.length !== 1 || bodyKeys[0] !== 'text') {
      return res.status(400).json({ error: 'Invalid request body. Only "text" field is allowed.' });
    }

    if (typeof payload.text !== 'string' || payload.text.trim() === '') {
      return res.status(400).json({ error: 'Text field must be a non-empty string.' });
    }

    if (payload.text.length > 500) {
      return res.status(400).json({ error: 'Text is too long. Maximum 500 characters allowed.' });
    }

    if (/\b(?:0x)?[a-f0-9]{64}\b/i.test(payload.text) ||
        payload.text.includes(req.get('Authorization')!.slice('Bearer '.length))) {
      return res.status(400).json({ error: 'Remove private credentials from the request.' });
    }
    if (executing) return res.status(409).json({ error: 'A transaction is already in progress.' });
    const requestId = ++latestRequest;
    approvalTokens.clear();

    // 0. Natural Language Intent Extraction
    try {
      payload = await extractIntent(payload.text);
    } catch (err: any) {
      report('wallet request', err);
      return res.status(400).json({ error: 'Failed to extract intent from natural language text', details: /^(Failed to extract intent:|Transfer details differ)/.test(err.message) ? err.message : 'Please repeat the amount, asset and contact.' });
    }

    // 1. Intent Validation
    const validationResult = await validateIntent(payload);
    if (!validationResult.valid) {
      const suggestion = validationResult.error==='Unknown recipient' ? await suggest(payload.recipient) : undefined;
      return res.status(400).json({error:validationResult.error,suggestion});
    }

    const intent = validationResult.intent;
    const resolvedAddress = validationResult.resolvedAddress;

    const account = getSenderAccount();

    const balances=await snapshot(account.address,intent.action==='send_usdc');
    const walletBalanceEth=formatEther(balances.eth);
    if (intent.action === 'balance') {
      const firewallConfig: FirewallConfig = {
        confidenceThreshold: CONFIDENCE_THRESHOLD,
        maxBalancePercentageThreshold: 0.5
      };
      const risk = evaluateRisk(intent, undefined, undefined, walletBalanceEth, firewallConfig);
      return res.json({
        intent,
        balance: {
          walletAddress: account.address,
          balanceEth: walletBalanceEth,
          network: 'sepolia'
        },
        risk
      });
    }

    let preview: TransactionPreview | null = null;
    const isSendAction = intent.action === 'send_eth' || intent.action === 'send_usdc';

    const walletBalanceUsdc=balances.usdc===undefined?undefined:formatUnits(balances.usdc,6);

    // 2 & 3. Recipient Resolution & Transaction Review (Construct & Simulate)
    if (isSendAction && resolvedAddress) {
      try {
        const unsignedTx = await constructUnsignedTransaction(intent, resolvedAddress, balances);
        preview = await simulateAndPreviewTransaction(unsignedTx);
      } catch (err: any) {
      report('wallet request', err);
        const asset = intent.action === 'send_usdc' ? 'USDC' : 'ETH';
        let contractAddress: string | undefined = undefined;
        if (asset === 'USDC') {
          try {
            contractAddress = getSepoliaUsdcAddress();
          } catch {}
        }
        preview = {
          network: 'sepolia',
          asset,
          contractAddress,
          sender: account.address,
          recipient: resolvedAddress,
          amount: intent.amount,
          amountRaw: asset === 'ETH'
            ? (() => { try { return parseEther(intent.amount).toString(); } catch { return '0'; } })()
            : (() => { try { return parseUnits(intent.amount, 6).toString(); } catch { return '0'; } })(),
          amountEth: asset === 'ETH' ? intent.amount : '0',
          estimatedGas: 'unknown',
          gasCostEth: 'unknown',
          totalCostEth: 'unknown',
          simulationStatus: 'failed',
          failureReason: 'Cannot prepare transaction. Check the network, recipient and available funds.'
        };
      }
    }

    // 4. Intent Firewall
    const firewallConfig: FirewallConfig = {
      confidenceThreshold: CONFIDENCE_THRESHOLD,
      maxBalancePercentageThreshold: 0.5
    };

    const risk = evaluateRisk(intent, resolvedAddress, preview || undefined, walletBalanceEth, firewallConfig, walletBalanceUsdc);

    if (preview?.simulationStatus==='success' && risk.verdict==='PASS') {
      try {
        await checkSpend(account.address,preview.asset!,BigInt(preview.amountRaw!));
      } catch(err) {
        if(!(err instanceof SpendError)) throw err;
        risk.verdict='BLOCK';
        risk.reasons.push(err.message);
      }
    }
    if (requestId !== latestRequest) {
      return res.status(409).json({ error: 'A newer request has replaced this preview.' });
    }
    // 5. Display result (return to frontend)
    let approvalToken: string | undefined;
    let expiresAt: number | undefined;
    if (isSendAction && preview && preview.simulationStatus === 'success' && risk.verdict === 'PASS') {
      const asset = intent.action === 'send_usdc' ? 'USDC' : 'ETH';
      approvalToken = crypto.randomUUID();
      expiresAt = Math.min(Date.now() + 5 * 60 * 1000, res.locals.session.expiresAt);
      approvalTokens.set(approvalToken, {
        sessionId: res.locals.session.id,
        contact: intent.recipient,
        confidence: intent.confidence,
        asset,
        contractAddress: preview.contractAddress,
        sender: account.address.toLowerCase(),
        recipient: resolvedAddress!.toLowerCase(),
        amount: intent.amount,
        amountRaw: preview.amountRaw || (asset === 'ETH' ? parseEther(intent.amount).toString() : parseUnits(intent.amount, 6).toString()),
        network: preview.network,
        estimatedGas: preview.estimatedGas,
        maxCostEth: preview.totalCostEth,
        gasLimit: preview.gasLimit,
        maxFeePerGas: preview.maxFeePerGas,
        expiresAt
      });
    }

    return res.json({
      intent,
      resolvedAddress: resolvedAddress || (preview ? preview.recipient : undefined),
      preview: preview || undefined,
      risk,
      expiresAt,
      approvalToken
    });
  } catch (error: any) {
      report('wallet request', error);
    res.status(500).json({ error: 'Unable to process request. Check wallet, database and Sepolia RPC configuration.' });
  }
});

const executeLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: () => (isTestMode() ? 1000 : 5),
  skip: () => isTestMode(),
  message: { error: 'Too many execution requests, please try again later.' }
});

app.post('/api/execute', executeLimiter, async (req, res) => {
  let claimed = false;
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Invalid JSON body' });
    }

    const bodyKeys = Object.keys(req.body);
    const allowedKeys = ['intent', 'confirmed', 'approvalToken'];
    if (bodyKeys.some(key => !allowedKeys.includes(key))) {
      return res.status(400).json({ error: 'Unexpected fields in execution request body.' });
    }

    const { intent: rawIntent, confirmed, approvalToken } = req.body;

    if (confirmed !== true) {
      return res.status(403).json({ error: 'Explicit confirmation is required to execute transaction.' });
    }

    if (!approvalToken) {
      return res.status(403).json({ error: 'Missing approval token.' });
    }

    if (typeof approvalToken !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(approvalToken)) {
      return res.status(400).json({ error: 'Invalid approval token format.' });
    }

    // Synchronously claim and delete token BEFORE any awaited operation to prevent concurrency race
    const tokenData = approvalTokens.get(approvalToken);
    if (!tokenData || tokenData.sessionId !== res.locals.session.id) {
      return res.status(403).json({ error: 'Invalid or reused approval token.' });
    }
    approvalTokens.delete(approvalToken);
    if (executing) return res.status(409).json({ error: 'A transaction is already in progress.' });
    executing = true;
    claimed = true;

    if (Date.now() >= tokenData.expiresAt) {
      return res.status(403).json({ error: 'Expired approval token.' });
    }

    const validationResult = await validateIntent(rawIntent);
    if (!validationResult.valid) {
      return res.status(400).json({ error: validationResult.error });
    }
    if (validationResult.intent.action === 'balance') {
      return res.status(400).json({ error: 'Balance query cannot be executed as a transaction.' });
    }
    if (!validationResult.resolvedAddress) {
      return res.status(400).json({ error: 'Invalid intent or unresolved recipient' });
    }

    const intent = validationResult.intent as SendIntent;
    const resolvedAddress = validationResult.resolvedAddress;

    const tokenAsset = tokenData.asset || 'ETH';
    const expectedAsset = intent.action === 'send_usdc' ? 'USDC' : 'ETH';
    if (tokenAsset !== expectedAsset) {
      return res.status(403).json({ error: 'Mismatched approval token asset.' });
    }

    if ((tokenData.contact !== undefined && tokenData.contact !== intent.recipient) ||
        (tokenData.confidence !== undefined && tokenData.confidence !== intent.confidence) ||
        tokenData.recipient.toLowerCase() !== resolvedAddress.toLowerCase() || tokenData.amount.toString() !== intent.amount.toString()) {
      return res.status(403).json({ error: 'Mismatched approval token details.' });
    }

    const account = getSenderAccount();
    if (tokenData.sender && tokenData.sender.toLowerCase() !== account.address.toLowerCase()) {
      return res.status(403).json({ error: 'Mismatched approval token sender.' });
    }

    if (tokenAsset === 'USDC') {
      const verifiedUsdc = getSepoliaUsdcAddress();
      if (!tokenData.contractAddress || tokenData.contractAddress.toLowerCase() !== verifiedUsdc.toLowerCase()) {
        return res.status(403).json({ error: 'Mismatched approval token contract address.' });
      }
    }

    let balances;
    try {
      balances=await snapshot(account.address,intent.action==='send_usdc');
    } catch(err){
      report('execution snapshot',err);
      return res.status(403).json({error:'Chain mismatch or Sepolia balance unavailable.'});
    }
    const walletBalanceEth=formatEther(balances.eth);
    const walletBalanceUsdc=balances.usdc===undefined?undefined:formatUnits(balances.usdc,6);

    let unsignedTx: UnsignedTransaction;
    let preview: TransactionPreview;

    try {
      unsignedTx = await constructUnsignedTransaction(intent, resolvedAddress, balances);
      preview = await simulateAndPreviewTransaction(unsignedTx,tokenData);
    } catch (err: any) {
      report('wallet request', err);
      return res.status(403).json({ error: 'Failed to reconstruct/simulate transaction during execution phase.', details: 'Unable to prepare a new preview.' });
    }

    if (preview.simulationStatus !== 'success') {
      return res.status(403).json({ error: 'Failed to reconstruct/simulate transaction during execution phase.', details: preview.failureReason });
    }

    if (preview.network !== tokenData.network || (preview.asset || 'ETH') !== tokenAsset) {
      return res.status(403).json({ error: `Transaction preview changed since approval.` });
    }

    const tokenAmountRaw = tokenData.amountRaw || (tokenAsset === 'ETH' ? parseEther(tokenData.amount).toString() : parseUnits(tokenData.amount, 6).toString());

    if (tokenAsset === 'ETH') {
      if (preview.amountEth !== tokenData.amount || preview.amountRaw !== tokenAmountRaw) {
        return res.status(403).json({ error: `Transaction preview changed since approval.` });
      }
    } else if (tokenAsset === 'USDC') {
      if (preview.amount !== tokenData.amount.toString() || preview.amountRaw !== tokenAmountRaw) {
        return res.status(403).json({ error: `Transaction preview changed since approval.` });
      }
      if (preview.contractAddress?.toLowerCase() !== tokenData.contractAddress?.toLowerCase()) {
        return res.status(403).json({ error: `Transaction preview contract address changed since approval.` });
      }
    }

    // Enforce approved gas limit: gas estimate cannot silently increase beyond approved limit
    if (tokenData.maxFeePerGas && BigInt(preview.gasPriceWei!) > BigInt(tokenData.maxFeePerGas)) {
      return res.status(403).json({error:'Gas price exceeds the approved cap. Analyze again.'});
    }
    if (BigInt(preview.estimatedGas) > BigInt(tokenData.gasLimit ?? tokenData.estimatedGas)) {
      return res.status(403).json({ error: `Transaction gas estimate increased beyond approved limit. Original gas estimate: ${tokenData.estimatedGas}, New gas estimate: ${preview.estimatedGas}` });
    }

    // Enforce approved maximum cost policy if defined
    if (tokenData.maxCostEth && preview.totalCostEth !== 'unknown') {
      const maxCostWei = parseEther(tokenData.maxCostEth);
      const currentCostWei = parseEther(preview.totalCostEth);
      if (currentCostWei > maxCostWei) {
        return res.status(403).json({ error: `Total cost exceeds approved maximum cost constraint. Approved max: ${tokenData.maxCostEth} ETH, Current: ${preview.totalCostEth} ETH` });
      }
    }

    const firewallConfig: FirewallConfig = {
      confidenceThreshold: CONFIDENCE_THRESHOLD,
      maxBalancePercentageThreshold: 0.5
    };

    const risk = evaluateRisk(intent, resolvedAddress, preview, walletBalanceEth, firewallConfig, walletBalanceUsdc);
    if (risk.verdict === 'BLOCK' || risk.verdict === 'WARN') {
      return res.status(403).json({ error: `Transaction rejected by firewall during revalidation (Verdict: ${risk.verdict}).`, reasons: risk.reasons });
    }

    // Execute and re-validate via network broadcast verification
    if (!tokenData.maxCostEth || !preview.gasPriceWei) {
      return res.status(403).json({ error: 'Missing approved transaction cost.' });
    }
    const execResult = await executeAndVerifyTransaction(unsignedTx, {
      gas: BigInt(tokenData.gasLimit ?? tokenData.estimatedGas),
      gasPrice: BigInt(tokenData.maxFeePerGas ?? preview.gasPriceWei),
      maxCostWei: parseEther(tokenData.maxCostEth),
      expiresAt: tokenData.expiresAt
    });

    return res.json({...execResult,success:false,pending:true});
  } catch (error: any) {
      report('wallet request', error);
    if (error instanceof SpendError) return res.status(403).json({error:error.message});
    if (error instanceof ExecutionError) {
      return res.status(error.status).json({ error: error.message, hash: error.hash });
    }
    res.status(500).json({ error: 'Unable to verify transaction. Check the wallet before retrying.' });
  } finally {
    if (claimed) executing = false;
  }
});

const pollLimiter=rateLimit({windowMs:60000,limit:60,skip:isTestMode});
app.get('/api/tx/:hash',pollLimiter,async(req,res)=>{
  const hash=req.params.hash;
  if(!/^0x[0-9a-f]{64}$/i.test(hash))return res.status(400).json({error:'Invalid transaction hash.'});
  try {
    const result=await pollTransaction(hash as `0x${string}`);
    if(!result)return res.status(404).json({error:'Unknown transaction.'});
    res.json({...result,success:result.status==='confirmed',pending:result.status==='pending'});
  }catch(error){
    if(error instanceof ExecutionError)return res.status(error.status).json({hash,status:'reverted',error:error.message});
    report('status read',error);
    res.status(503).json({hash,status:'pending',pending:true,error:'Status temporarily unavailable.'});
  }
});

async function startServer() {
  limitsFor('ETH');
  limitsFor('USDC');
  getSenderAccount();
  getSepoliaUsdcAddress();

  let uri = process.env.MONGODB_URI;
  if (!uri) {
    if ((process.env.NODE_ENV || 'development') !== 'development') throw new Error('Set MONGODB_URI outside development.');
    console.log('MONGODB_URI not found. Starting in-memory MongoDB server for development...');
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const mongod = await MongoMemoryServer.create();
    uri = mongod.getUri();
  }
  await connectDB(uri);
  await transactions().createIndex({hash:1},{unique:true});

  // Migrate from .env if empty
  const collection = getContactsCollection();
  await ensureNames();
  const count = await collection.countDocuments();
  if (count === 0 && process.env.ADDRESS_BOOK) {
    const envBook = JSON.parse(process.env.ADDRESS_BOOK);
    const docs = Object.entries(envBook).map(([name, address]) => ({ name, walletAddress: address as string }));
    if (docs.some(row=>!validContact(row.name,row.walletAddress)))throw Error('Invalid address book seed');
    if (docs.length > 0) {
      await collection.insertMany(docs);
      console.log('Migrated address book from .env to MongoDB');
    }
  }

  app.listen(port, host, () => {
    console.log(`Server is running on http://${host}:${port}`);
  });
}

if (require.main === module) {
  if(process.env.MONGODB_URI)assertSafeDriver(process.env.MONGODB_URI,require('mongodb/package.json').version);
  startServer().catch(() => {
    console.error('Startup failed. Check the wallet, Sepolia USDC, address book and MongoDB configuration.');
    process.exit(1);
  });
}

export { app };
