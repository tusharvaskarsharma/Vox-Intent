import { matchesTransfer, pinnedUsdc } from './receipts';
import { reserveSpend } from './spending';
import { transactions } from './db';
import { report } from './access';
import dotenv from 'dotenv';
import path from 'path';
import { keccak256, createPublicClient, http, parseEther, parseUnits, formatEther, formatUnits, isAddress, zeroAddress, decodeFunctionResult, createWalletClient, encodeFunctionData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { SendIntent } from './intent';

if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });
}

const rpcUrl = process.env.SEPOLIA_RPC_URL || 'https://rpc2.sepolia.org';

export const publicClient = createPublicClient({
  chain: sepolia,
  transport: http(rpcUrl,{batch:{wait:5},retryCount:0}),
});

export const CIRCLE_SEPOLIA_USDC_ADDRESS = pinnedUsdc;

export function getSepoliaUsdcAddress(): `0x${string}` {
  const configured = process.env.SEPOLIA_USDC_CONTRACT_ADDRESS;
  if (!configured) {
    throw new Error('USDC is disabled: SEPOLIA_USDC_CONTRACT_ADDRESS configuration is missing');
  }
  if (!isAddress(configured)) {
    throw new Error(`Invalid SEPOLIA_USDC_CONTRACT_ADDRESS: "${configured}" is not a valid Ethereum address`);
  }
  if (configured.toLowerCase() !== CIRCLE_SEPOLIA_USDC_ADDRESS.toLowerCase()) {
    throw new Error(`CRITICAL: Configured USDC address ${configured} does not match Circle official Sepolia USDC address ${CIRCLE_SEPOLIA_USDC_ADDRESS}`);
  }
  return configured as `0x${string}`;
}

export const erc20Abi = [
  {
    name: 'balanceOf',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: 'balance', type: 'uint256' }],
  },
  {
    name: 'decimals',
    type: 'function',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    name: 'transfer',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'recipient', type: 'address' },
      { name: 'amount', type: 'uint256' },
    ],
    outputs: [{ name: '', type: 'bool' }],
  },
] as const;

export function getSenderAccount() {
  const privateKey = process.env.SEPOLIA_PRIVATE_KEY as `0x${string}`;
  if (!privateKey || !privateKey.startsWith('0x')) {
    throw new Error('Valid SEPOLIA_PRIVATE_KEY environment variable is required and must start with 0x');
  }
  return privateKeyToAccount(privateKey);
}

export interface UnsignedTransaction {
  asset?: 'ETH' | 'USDC';
  contractAddress?: `0x${string}`;
  to: `0x${string}`;
  recipient?: `0x${string}`;
  value: bigint;
  data?: `0x${string}`;
  from: `0x${string}`;
  chainId: number;
  tokenAmount?: string;
  tokenAmountUnits?: bigint;
}

export async function constructUnsignedTransaction(
  intent: SendIntent,
  resolvedAddress: string,
  balances?: {eth:bigint;usdc?:bigint}
): Promise<UnsignedTransaction> {
  if (!balances) await assertSepoliaChainId(); // supplied snapshots include the chain check

  // Validate Ethereum recipient address
  if (!isAddress(resolvedAddress) || resolvedAddress === zeroAddress) {
    throw new Error('Invalid Ethereum recipient address');
  }

  const account = getSenderAccount();
  if (resolvedAddress.toLowerCase() === account.address.toLowerCase()) {
    throw new Error('Transfers to the sending wallet are unsupported.');
  }
  const amountStr = intent.amount;

  if (intent.action === 'send_eth') {
    if ((amountStr.split('.')[1]?.length ?? 0) > 18) {
      throw new Error('ETH amounts cannot exceed 18 decimal places');
    }
    let amountInWei: bigint;
    try {
      amountInWei = parseEther(amountStr);
    } catch {
      throw new Error('Invalid decimal amount');
    }

    if (amountInWei <= 0n) {
      throw new Error('Amount must be strictly positive');
    }

    const balance = balances?.eth ?? await publicClient.getBalance({ address: account.address });

    // Validate sufficient wallet balance using canonical integer units
    if (balance < amountInWei) {
      throw new Error(`Insufficient wallet balance. Have ${formatEther(balance)} ETH, need ${amountStr} ETH.`);
    }

    return {
      asset: 'ETH',
      to: resolvedAddress as `0x${string}`,
      recipient: resolvedAddress as `0x${string}`,
      value: amountInWei,
      from: account.address,
      chainId: sepolia.id,
      tokenAmount: amountStr,
      tokenAmountUnits: amountInWei,
    };
  } else if (intent.action === 'send_usdc') {
    const parts = amountStr.split('.');
    if (parts[1] && parts[1].length > 6) {
      throw new Error('USDC amounts cannot exceed 6 decimal places');
    }

    let amountInUnits: bigint;
    try {
      amountInUnits = parseUnits(amountStr, 6);
    } catch {
      throw new Error('Invalid decimal amount');
    }

    if (amountInUnits <= 0n) {
      throw new Error('Amount must be strictly positive');
    }

    const usdcAddress = getSepoliaUsdcAddress();

    // Verify token metadata (decimals)
    let decimals: number;
    try {
      decimals = await publicClient.readContract({
        address: usdcAddress,
        abi: erc20Abi,
        functionName: 'decimals',
      });
    } catch (e: any) {
      throw new Error(`Failed to query USDC contract decimals: ${e.message}`);
    }

    if (decimals !== 6) {
      throw new Error(`USDC contract decimals mismatch: expected 6, got ${decimals}`);
    }

    // Verify sender has enough USDC for the transfer
    let usdcBalance: bigint;
    try {
      usdcBalance = balances?.usdc ?? await publicClient.readContract({
        address: usdcAddress,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [account.address],
      });
    } catch (e: any) {
      throw new Error(`Failed to query USDC balance: ${e.message}`);
    }

    if (usdcBalance < amountInUnits) {
      throw new Error(`Insufficient USDC balance. Have ${formatUnits(usdcBalance, 6)} USDC, need ${amountStr} USDC.`);
    }

    // Verify sender has enough native Sepolia ETH for gas
    const ethBalance = balances?.eth ?? await publicClient.getBalance({ address: account.address });
    if (ethBalance <= 0n) {
      throw new Error(`Insufficient ETH for gas: account has 0 ETH.`);
    }

    const callData = encodeFunctionData({
      abi: erc20Abi,
      functionName: 'transfer',
      args: [resolvedAddress as `0x${string}`, amountInUnits],
    });

    return {
      asset: 'USDC',
      contractAddress: usdcAddress,
      to: usdcAddress,
      recipient: resolvedAddress as `0x${string}`,
      value: 0n,
      data: callData,
      from: account.address,
      chainId: sepolia.id,
      tokenAmount: amountStr,
      tokenAmountUnits: amountInUnits,
    };
  } else {
    throw new Error(`Unsupported send action: ${(intent as any).action}`);
  }
}

export interface TransactionPreview {
  network: string;
  asset?: 'ETH' | 'USDC';
  contractAddress?: string;
  sender?: string;
  recipient: string;
  amount?: string;
  amountRaw?: string;
  amountEth: string;
  estimatedGas: string;
  gasCostEth?: string;
  gasPriceWei?: string;
  gasLimit?: string;
  maxFeePerGas?: string;
  totalCostEth: string;
  simulationStatus: 'success' | 'failed';
  failureReason?: string;
}

export async function assertSepoliaChainId(): Promise<void> {
  const chainId = await publicClient.getChainId();
  if (chainId !== 11155111 && chainId !== sepolia.id) {
    throw new Error(`CRITICAL: RPC chain mismatch. Expected Sepolia chain ID 11155111, got ${chainId}`);
  }
}

export async function simulateAndPreviewTransaction(
  unsignedTx: UnsignedTransaction,
  approved?: {gasLimit?:string;maxFeePerGas?:string}
): Promise<TransactionPreview> {
  const asset = unsignedTx.asset || 'ETH';
  const recipient = (unsignedTx.recipient || unsignedTx.to) as `0x${string}`;
  const tokenAmount = unsignedTx.tokenAmount ?? (asset === 'ETH' ? formatEther(unsignedTx.value) : '0');
  const tokenAmountUnits = unsignedTx.tokenAmountUnits ?? (asset === 'ETH' ? unsignedTx.value : 0n);

  let estimatedGas: bigint = 0n;
  let simulationStatus: 'success' | 'failed' = 'success';
  let failureReason: string | undefined;

  const price = publicClient.getGasPrice().catch(e=>{report('gas price',e);return null});
  try {
    // A successful gas estimate alone cannot establish the ERC-20 return value.
    if (asset === 'USDC') {
      const { data } = await publicClient.call({
        account: unsignedTx.from,
        to: unsignedTx.to,
        data: unsignedTx.data,
        value: unsignedTx.value
      });
      if (!data || decodeFunctionResult({ abi: erc20Abi, functionName: 'transfer', data }) !== true) {
        throw new Error('USDC transfer simulation was unsuccessful');
      }
    }
    estimatedGas = await publicClient.estimateGas({
      account: unsignedTx.from,
      to: unsignedTx.to,
      value: unsignedTx.value,
      data: unsignedTx.data,
    });
    if (estimatedGas <= 0n) throw new Error('Invalid gas estimate');
  } catch (error) {
    report('simulation',error);
    simulationStatus = 'failed';
    failureReason = 'Execution reverted or simulation unavailable.';
  }

  const gasPrice=await price;
  if (gasPrice === null || gasPrice <= 0n) {
    simulationStatus = 'failed';
    failureReason = failureReason || 'Failed to retrieve gas price from RPC';
  }

  // Fail closed: Unknown gas cost must NEVER be treated as zero
  if (simulationStatus === 'failed') {
    return {
      network: 'sepolia',
      asset,
      contractAddress: unsignedTx.contractAddress,
      sender: unsignedTx.from,
      recipient,
      amount: tokenAmount,
      amountRaw: tokenAmountUnits.toString(),
      amountEth: asset === 'ETH' ? tokenAmount : '0',
      estimatedGas: estimatedGas > 0n ? estimatedGas.toString() : 'unknown',
      gasCostEth: 'unknown',
      totalCostEth: 'unknown',
      simulationStatus: 'failed',
      failureReason,
    };
  }

  const gasCostWei = estimatedGas * gasPrice!;
  const gasCostEth = formatEther(gasCostWei);
  const gasLimit = approved?.gasLimit ? BigInt(approved.gasLimit) : (estimatedGas * 110n + 99n) / 100n;
  const maxFeePerGas = approved?.maxFeePerGas ? BigInt(approved.maxFeePerGas) : (gasPrice! * 120n + 99n) / 100n;
  const totalEthCostWei = unsignedTx.value + gasLimit * maxFeePerGas;

  return {
    network: 'sepolia',
    asset,
    contractAddress: unsignedTx.contractAddress,
    sender: unsignedTx.from,
    recipient,
    amount: tokenAmount,
    amountRaw: tokenAmountUnits.toString(),
    amountEth: asset === 'ETH' ? tokenAmount : '0',
    estimatedGas: estimatedGas.toString(),
    gasCostEth,
    gasPriceWei: gasPrice!.toString(),
    gasLimit: gasLimit.toString(),
    maxFeePerGas: maxFeePerGas.toString(),
    totalCostEth: formatEther(totalEthCostWei),
    simulationStatus: 'success',
  };
}

export const walletClient = createWalletClient({
  chain: sepolia,
  transport: http(rpcUrl),
});

import {
  VerificationChecklistItem,
  BalanceVerificationDetails,
  VerificationStatus
} from './intent-comparison';

export interface ExecutionResult {
  hash: `0x${string}`;
  status: 'confirmed' | 'pending';
  receipt?: any;
  message: string;
  checklist: VerificationChecklistItem[];
  balanceVerification: BalanceVerificationDetails;
}

// Only fixed, user-safe messages from this class are exposed by the HTTP layer.
export class ExecutionError extends Error {
  constructor(message: string, readonly status = 500, readonly hash?: string) {
    super(message);
  }
}

export async function executeAndVerifyTransaction(
  unsignedTx: UnsignedTransaction,
  limits: { gas: bigint; gasPrice: bigint; maxCostWei: bigint; expiresAt: number }
): Promise<ExecutionResult> {
  const account = getSenderAccount();
  const resolvedAddress = unsignedTx.recipient;
  const totalCost = unsignedTx.value + limits.gas * limits.gasPrice;
  if (!resolvedAddress || unsignedTx.from !== account.address || unsignedTx.chainId !== sepolia.id ||
      limits.gas <= 0n || limits.gasPrice <= 0n || totalCost > limits.maxCostWei) {
    throw new ExecutionError('Transaction is outside the approved limits.', 403);
  }

  // 1. Capture pre-execution balances immediately before signing/broadcast
  // Fail closed if balance queries fail - never assume or report zero balance on error
  const usdcAddress = unsignedTx.asset==='USDC' ? getSepoliaUsdcAddress() : undefined;
  const tokenBalance=(address:`0x${string}`)=>usdcAddress ? publicClient.readContract({
    address:usdcAddress,abi:erc20Abi,functionName:'balanceOf',args:[address]
  }):undefined;
  const [preSenderEth,preSenderUsdc,preRecipientUsdc]=await Promise.all([
    publicClient.getBalance({address:account.address}),tokenBalance(account.address),tokenBalance(resolvedAddress)
  ]).catch(error=>{
    report('preflight balances',error);
    throw new ExecutionError('Failed to capture pre-execution ETH balance before broadcast');
  });
  if(typeof preSenderEth!=='bigint' || (usdcAddress &&
    (typeof preSenderUsdc!=='bigint' || typeof preRecipientUsdc!=='bigint'))) {
    throw new ExecutionError('Wallet balances unavailable.');
  }
  if (Date.now() >= limits.expiresAt) throw new ExecutionError('Expired approval token.', 403);
  if (preSenderEth < totalCost ||
      (unsignedTx.asset === 'ETH' && unsignedTx.value * 2n > preSenderEth) ||
      (unsignedTx.asset === 'USDC' && unsignedTx.tokenAmountUnits! * 2n > preSenderUsdc!)) {
    throw new ExecutionError('Wallet balance changed beyond the approved policy.', 403);
  }

  await reserveSpend(account.address,unsignedTx.asset || 'ETH',unsignedTx.tokenAmountUnits ?? unsignedTx.value);
  if (Date.now() >= limits.expiresAt) throw new ExecutionError('Expired approval token.',403);
  // Sign the exact re-simulated payload. Do not let the client re-estimate fees.
  let raw:Hex;
  try {
    const request = await walletClient.prepareTransactionRequest({
      account,
      to: unsignedTx.to,
      data: unsignedTx.data,
      value: unsignedTx.value,
      gas: limits.gas,
      maxFeePerGas: limits.gasPrice,
      maxPriorityFeePerGas: limits.gasPrice / 10n,
      type: 'eip1559',
      chain: sepolia
    });
    if(Date.now()>=limits.expiresAt)throw new ExecutionError('Expired approval token.',403);
    raw=await walletClient.signTransaction(request);
  } catch(error) {
    if(error instanceof ExecutionError)throw error;
    throw new ExecutionError('Signing failed. Nothing was broadcast.',502);
  }
  const hash=keccak256(raw);

  const record:Tracked = {
    hash,sender:account.address,asset:unsignedTx.asset!,recipient:resolvedAddress,
    amount:unsignedTx.tokenAmount!,createdAt:new Date(),status:'pending',
    to:unsignedTx.to,data:unsignedTx.data || '0x',value:unsignedTx.value.toString(),
    units:(unsignedTx.tokenAmountUnits ?? unsignedTx.value).toString(),preEth:preSenderEth.toString(),
    preUsdc:preSenderUsdc?.toString(),preRecipient:preRecipientUsdc?.toString()
  };
  // Only the hash and verification fields are durable. Never store or log signed bytes.
  await transactions.insert(record);
  if(Date.now()>=limits.expiresAt){
    await transactions.finish(hash,{status:'expired'});
    throw new ExecutionError('Approval expired before broadcast.',403,hash);
  }
  try {
    const returned=await publicClient.sendRawTransaction({serializedTransaction:raw});
    if(returned.toLowerCase()!==hash)report('unexpected broadcast hash');
  } catch(error) {
    report('broadcast status uncertain',error);
  }
  return pendingResult(record);
}

type Hex=`0x${string}`;
export type Tracked = {
  hash:Hex; sender:Hex; recipient:Hex; asset:'ETH'|'USDC'; amount:string; createdAt:Date;
  status:'pending'|'confirmed'|'reverted'|'expired'; to:Hex; data:Hex; value:string; units:string;
  preEth:string; preUsdc?:string; preRecipient?:string; result?:ExecutionResult;
};

function pendingResult(row:Tracked):ExecutionResult {
  const {hash}=row;
  const preSenderEth=row.preEth,preSenderUsdc=row.preUsdc,preRecipientUsdc=row.preRecipient;
  const unsignedTx={asset:row.asset,value:row.value,tokenAmountUnits:row.units};
    const pendingChecklist: VerificationChecklistItem[] = [
      {
        id: 'hash',
        label: 'Transaction hash available',
        status: 'passed',
        description: `Broadcast hash: ${hash}`
      },
      {
        id: 'receipt',
        label: 'Transaction receipt confirmed',
        status: 'pending',
        description: 'Waiting for on-chain block confirmation'
      },
      {
        id: 'recipient',
        label: 'Recipient or token contract matches',
        status: 'pending',
        description: 'Verification pending receipt confirmation'
      },
      {
        id: 'intent',
        label: 'Asset and amount match the validated intent',
        status: 'pending',
        description: 'Verification pending receipt confirmation'
      },
      {
        id: 'balance',
        label: 'Expected sender/recipient balance changes verified',
        status: 'pending',
        description: 'Balance verification pending receipt confirmation'
      }
    ];

    const pendingBalanceDetails: BalanceVerificationDetails = {
      status: 'pending',
      asset: unsignedTx.asset || 'ETH',
      preSenderEth: preSenderEth.toString(),
      preSenderUsdc: preSenderUsdc ?? undefined,
      preRecipientUsdc: preRecipientUsdc ?? undefined,
      expectedTransferUnits: (unsignedTx.tokenAmountUnits ?? unsignedTx.value).toString(),
      details: 'Broadcast unconfirmed. Keep this hash and do not resubmit.'
    };

    return {
      hash,
      status: 'pending',
      message: `Transaction broadcast status pending. Check the receipt before sending again.`,
      checklist: pendingChecklist,
      balanceVerification: pendingBalanceDetails
    };
  }


export async function pollTransaction(hash:Hex) {
  const account=getSenderAccount();
  const row=await transactions.find(hash,account.address);
  if(row?.status==='expired')return;
  if(!row || row.sender!==account.address)return;
  if(row.status==='reverted')throw new ExecutionError('Transaction reverted on-chain',500,hash);
  if(row.result)return row.result;
  try {
    const result=await verifyReceipt(row);
    await transactions.finish(hash,{status:'confirmed',result});
    return result;
  } catch(error){
    if(error instanceof ExecutionError && error.message==='Transaction reverted on-chain'){
      await transactions.finish(hash,{status:'reverted'}).catch(e=>report('revert persistence',e));
      throw error;
    }
    report('verification pending',error);
    return pendingResult(row);
  }
}

async function verifyReceipt(row:Tracked):Promise<ExecutionResult> {
  const {hash,recipient:resolvedAddress}=row;
  const account={address:row.sender};
  const unsignedTx={asset:row.asset,to:row.to,data:row.data,value:BigInt(row.value),tokenAmount:row.amount,
    tokenAmountUnits:BigInt(row.units)};
  const preSenderEth=BigInt(row.preEth);
  const preSenderUsdc=row.preUsdc!=null?BigInt(row.preUsdc):undefined;
  const preRecipientUsdc=row.preRecipient!=null?BigInt(row.preRecipient):undefined;
  const usdcAddress=row.asset==='USDC'?getSepoliaUsdcAddress():undefined;
  const receipt=await publicClient.getTransactionReceipt({hash});
  if (receipt.transactionHash !== hash || !['success', 'reverted'].includes(receipt.status)) {
    throw new ExecutionError('Receipt could not be matched. Check the original hash before retrying.', 502, hash);
  }
  if (receipt.status === 'reverted') {
    throw new ExecutionError('Transaction reverted on-chain', 500, hash);
  }

  // Confirm the exact broadcast, including sender, ETH value and token calldata.
  const broadcastedTx = await publicClient.getTransaction({ hash }).catch(() => {
    throw new ExecutionError('Receipt confirmed. Transaction details unavailable. Do not resubmit.', 502, hash);
  });
  if (broadcastedTx.hash !== hash ||
      broadcastedTx.from?.toLowerCase() !== account.address.toLowerCase() ||
      broadcastedTx.to?.toLowerCase() !== unsignedTx.to.toLowerCase() ||
      broadcastedTx.value !== unsignedTx.value ||
      broadcastedTx.input !== (unsignedTx.data ?? '0x')) {
    throw new ExecutionError('Broadcast details differ from the approved transfer. Check the hash.', 502, hash);
  }

  if (row.asset==='USDC' && !matchesTransfer(receipt.logs,row.sender,row.recipient,BigInt(row.units))) {
    throw new ExecutionError('USDC transfer event unavailable.',502,hash);
  }
  // Optional diagnostics at the mined block. These are not the proof of transfer.
  // 3. Post-execution balance queries
  // Fail-safe: RPC failures reading post-balances MUST report as inconclusive, NOT throw as revert
  let postSenderEth: bigint | undefined;
  let postSenderUsdc: bigint | undefined;
  let postRecipientUsdc: bigint | undefined;
  let postBalanceReadError: string | null = null;

  try {
    const blockNumber=receipt.blockNumber;
    if(typeof blockNumber!=='bigint')throw Error('No block');
    const readToken=(address:Hex)=>usdcAddress ? publicClient.readContract({
      address:usdcAddress,blockNumber,abi:erc20Abi,functionName:'balanceOf',args:[address]
    }):undefined;
    [postSenderEth,postSenderUsdc,postRecipientUsdc]=await Promise.all([
      publicClient.getBalance({address:account.address,blockNumber}),readToken(account.address),readToken(resolvedAddress)
    ]);
  } catch(error) {
    report('optional block balances',error);
    postBalanceReadError='Block balance data unavailable';
  }

  // 4. Calculate actual gas fees and balance deltas using exact integer arithmetic (bigint)
  const gasUsed = receipt.gasUsed !== undefined && receipt.gasUsed !== null ? BigInt(receipt.gasUsed) : 0n;
  const effectiveGasPrice = receipt.effectiveGasPrice ?? 0n;
  if (gasUsed <= 0n || effectiveGasPrice <= 0n) {
    postBalanceReadError = 'Receipt gas data unavailable';
  }
  const actualGasFeeWei = gasUsed * effectiveGasPrice;
  const actualGasFeeEth = formatEther(actualGasFeeWei);

  let balanceStatus: 'passed' | 'mismatch' | 'inconclusive';
  let balanceDetails: string;
  let checklistBalanceStatus: VerificationStatus;

  let senderEthDelta: bigint | undefined;
  let senderUsdcDelta: bigint | undefined;
  let recipientUsdcDelta: bigint | undefined;

  if (postSenderEth !== undefined) {
    senderEthDelta = preSenderEth - postSenderEth;
  }
  if (preSenderUsdc !== undefined && postSenderUsdc !== undefined) {
    senderUsdcDelta = preSenderUsdc - postSenderUsdc;
  }
  if (preRecipientUsdc !== undefined && postRecipientUsdc !== undefined) {
    recipientUsdcDelta = postRecipientUsdc - preRecipientUsdc;
  }

  if (postBalanceReadError) {
    balanceStatus = 'inconclusive';
    checklistBalanceStatus = 'inconclusive';
    balanceDetails = `Post-execution balance verification inconclusive: ${postBalanceReadError}. Receipt is confirmed on-chain.`;
  } else if (unsignedTx.asset === 'ETH') {
    const expectedEthDecrease = unsignedTx.value + actualGasFeeWei;
    if (senderEthDelta === expectedEthDecrease) {
      balanceStatus = 'passed';
      checklistBalanceStatus = 'passed';
      balanceDetails = `Sender ETH balance decreased by exact transfer amount (${unsignedTx.value.toString()} wei) + gas fee (${actualGasFeeWei.toString()} wei).`;
    } else {
      balanceStatus = 'mismatch';
      checklistBalanceStatus = 'failed';
      balanceDetails = `ETH balance delta mismatch: Sender ETH delta (${senderEthDelta?.toString() ?? 'unknown'} wei) does not match expected total decrease (${expectedEthDecrease.toString()} wei: transfer ${unsignedTx.value.toString()} wei + gas ${actualGasFeeWei.toString()} wei).`;
    }
  } else {
    // USDC: verify sender's USDC decrease and recipient's USDC increase against the transfer amount
    const expectedTransferUnits = unsignedTx.tokenAmountUnits!;
    const usdcSenderMatched = senderUsdcDelta === expectedTransferUnits;
    const usdcRecipientMatched = recipientUsdcDelta === expectedTransferUnits;

    const gasMatched = senderEthDelta === actualGasFeeWei;
    if (usdcSenderMatched && usdcRecipientMatched && gasMatched) {
      balanceStatus = 'passed';
      checklistBalanceStatus = 'passed';
      balanceDetails = `Sender USDC decreased by ${expectedTransferUnits.toString()} units and recipient USDC increased by ${expectedTransferUnits.toString()} units. Actual ETH gas fee paid: ${actualGasFeeEth} ETH (${actualGasFeeWei.toString()} wei).`;
    } else {
      balanceStatus = 'mismatch';
      checklistBalanceStatus = 'failed';
      const mismatchReasons: string[] = [];
      if (!gasMatched) mismatchReasons.push('Sender ETH decrease differs from the receipt gas fee');
      if (!usdcSenderMatched) {
        mismatchReasons.push(`Sender USDC decrease (${senderUsdcDelta?.toString() ?? 'unknown'} units) != expected (${expectedTransferUnits.toString()} units)`);
      }
      if (!usdcRecipientMatched) {
        mismatchReasons.push(`Recipient USDC increase (${recipientUsdcDelta?.toString() ?? 'unknown'} units) != expected (${expectedTransferUnits.toString()} units)`);
      }
      balanceDetails = `USDC balance delta mismatch: ${mismatchReasons.join('; ')}. Actual ETH gas fee paid: ${actualGasFeeEth} ETH.`;
    }
  }

  // 5. Build structured verification checklist
  const checklist: VerificationChecklistItem[] = [
    {
      id: 'receipt',
      label: 'Transaction receipt confirmed',
      status: 'passed',
      description: `Confirmed in block ${receipt.blockNumber !== undefined ? receipt.blockNumber.toString() : 'latest'}`
    },
    {
      id: 'recipient',
      label: 'Recipient or token contract matches',
      status: 'passed',
      description: unsignedTx.asset === 'ETH'
        ? `Recipient matches validated address ${resolvedAddress}`
        : `Token contract matches verified Sepolia USDC address ${usdcAddress}`
    },
    {
      id: 'intent',
      label: 'Asset and amount match the validated intent',
      status: 'passed',
      description: unsignedTx.asset === 'ETH'
        ? `Transfer value matches ${unsignedTx.tokenAmount ?? formatEther(unsignedTx.value)} ETH`
        : `Transfer amount matches ${unsignedTx.tokenAmount} USDC`
    },
    {
      id: 'balance',
      label: 'Expected sender/recipient balance changes verified',
      status: checklistBalanceStatus,
      description: balanceDetails
    },
    {
      id: 'hash',
      label: 'Transaction hash available',
      status: 'passed',
      description: `Transaction hash: ${hash}`
    }
  ];

  const balanceVerification: BalanceVerificationDetails = {
    status: balanceStatus,
    asset: unsignedTx.asset || 'ETH',
    preSenderEth: preSenderEth.toString(),
    postSenderEth: postSenderEth?.toString(),
    senderEthDelta: senderEthDelta?.toString(),
    actualGasFeeWei: actualGasFeeWei > 0n ? actualGasFeeWei.toString() : undefined,
    actualGasFeeEth: actualGasFeeWei > 0n ? actualGasFeeEth : undefined,
    preSenderUsdc: preSenderUsdc?.toString(),
    postSenderUsdc: postSenderUsdc?.toString(),
    senderUsdcDelta: senderUsdcDelta?.toString(),
    preRecipientUsdc: preRecipientUsdc?.toString(),
    postRecipientUsdc: postRecipientUsdc?.toString(),
    recipientUsdcDelta: recipientUsdcDelta?.toString(),
    expectedTransferUnits: (unsignedTx.tokenAmountUnits ?? unsignedTx.value).toString(),
    details: balanceDetails
  };

  return {
    hash,
    status: 'confirmed',
    message: balanceStatus === 'passed'
      ? 'Transaction successfully executed, confirmed, and verified on-chain.'
      : balanceStatus === 'inconclusive'
        ? 'Transaction receipt confirmed, but post-execution balance verification was inconclusive.'
        : 'Transaction receipt confirmed, but balance delta mismatch was detected.',
    checklist,
    balanceVerification
  };
}
