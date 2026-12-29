import { generatePrivateKey } from 'viem/accounts';
import { issueSession, options } from './access';
import { randomBytes, scryptSync } from 'node:crypto';

// 1. Force NODE_ENV to test before any runtime module imports
process.env.NODE_ENV = 'test';

// Never inherit real signing credentials or model keys in the test process.
process.env.SEPOLIA_PRIVATE_KEY = generatePrivateKey();
delete process.env.GEMINI_API_KEY;
export const password=randomBytes(24).toString('hex');
const salt=randomBytes(16);
process.env.VOXINTENT_PASSWORD_HASH=salt.toString('hex')+':'+scryptSync(password,salt,64,options).toString('hex');
const session=issueSession();
export const sessionId=session.id;
export const apiHeaders = {
  'Content-Type': 'application/json',
  Authorization: 'Bearer ' + session.token
};

// 3. Set verified official Circle Sepolia USDC contract address for testnet assertions
if (!process.env.SEPOLIA_USDC_CONTRACT_ADDRESS) {
  process.env.SEPOLIA_USDC_CONTRACT_ADDRESS = '0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238';
}

// 4. Default Sepolia RPC URL for test execution
process.env.SEPOLIA_RPC_URL = process.env.RUN_LIVE_RPC_TESTS === 'true'
  ? process.env.SEPOLIA_RPC_URL || 'https://rpc2.sepolia.org'
  : 'http://127.0.0.1:1';

// Exercise both halves of the public API for the existing end-to-end assertions.
export async function submitAndPoll(url:string, options:RequestInit) {
  const response=await fetch(url,options);
  if(!response.ok)return response;
  const body=await response.json();
  if(!body.pending || body.success || !body.hash)throw Error('Expected immediate pending response');
  return fetch(url.replace(/execute$/, 'tx/'+body.hash),{headers:apiHeaders});
}

import {keccak256, type Hex} from 'viem';
export const testHash=(id:string)=>keccak256(('0x'+id.padStart(4,'0')) as Hex);
export function mockBroadcast(mock:any,wallet:any,rpc:any,id:string,onSend=()=>{}){
  const prepare=mock.method(wallet,'prepareTransactionRequest',async(req:any)=>req);
  mock.method(wallet,'signTransaction',async()=> '0x'+id.padStart(4,'0'));
  mock.method(rpc,'sendRawTransaction',async()=>{onSend();return testHash(id)});
  return prepare;
}
