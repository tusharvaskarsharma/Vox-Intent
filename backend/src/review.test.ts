import { password, testHash, mockBroadcast, apiHeaders } from './test-setup';
import { it, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { detectMismatches } from './intent-comparison';
import { readFileSync } from 'node:fs';

it('action matching ignores partial command words in names in both copies', () => {
  for (const compare of [detectMismatches, require('../../frontend/src/intent-comparison.ts').detectMismatches]) {
    const intent = {action:'send_eth', amount:'1', recipient:'Showkat', confidence:1};
    assert.equal(compare('Pay 1 ETH to Showkat',intent).comparisons[0].isMatch,true);
    assert.equal(compare('send 10 eth to Alice',{...intent,recipient:'Al'}).hasMismatch,true);
    assert.equal(compare('Showkat',{action:'balance',confidence:1}).comparisons[0].isMatch,false);
  }
});
it('mic abort detaches late speech before ending the session', () => {
  const { abortSpeech } = require('../../frontend/src/speech.ts');
  const mic = {onresult:()=>assert.fail('late result'),abort(){this.onresult?.()}};
  const ref = {current:mic};
  abortSpeech(ref);
  assert.equal(ref.current,null);
});

import { app, approvalTokens } from './index';
import { randomBytes, randomUUID } from 'node:crypto';
import { connectDB, closeDB, contacts } from './db';
import { publicClient, walletClient, getSenderAccount } from './blockchain';
import { parseEther } from 'viem';
const target = '0x1234567890123456789012345678901234567890';
let base: string;
let server: ReturnType<typeof app.listen>;
before(async () => {
  await connectDB();
  await contacts.insertOne({ name:'Showkat',walletAddress:target });
  server = app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',()=>resolve(true)));
  base='http://127.0.0.1:'+(server.address() as any).port+'/api/';
});
after(async()=>{server?.close();await closeDB()});
function post(route:string,body:unknown,headers:Record<string,string>=apiHeaders){
  return fetch(base+route,{method:'POST',headers,body:JSON.stringify(body)});
}
it('login creates an expiring session and rejects incorrect passwords',async()=>{
  const headers={'Content-Type':'application/json'};
  assert.equal((await post('login',{password:randomBytes(20).toString('hex')},headers)).status,401);
  const res=await post('login',{password:require('./test-setup').password},headers);
  assert.equal(res.status,200);
  const {token,expiresAt}=await res.json();
  assert.ok(token && expiresAt>Date.now() && expiresAt<=Date.now()+900000);
  const other={...headers,Authorization:'Bearer '+token};
  const id=randomUUID();
  approvalTokens.set(id,{recipient:target,amount:'1',network:'sepolia',estimatedGas:'21000',
    expiresAt:Date.now()+30000,...{sessionId:require('./test-setup').sessionId}});
  assert.equal((await post('execute',{password,confirmed:true,approvalToken:id},other)).status,403);
  assert.ok(approvalTokens.delete(id));
  assert.equal((await post('process',{},other)).status,400);
});
it('log events exclude provider URLs, prompts and credentials',()=>{
  const {report}=require('./access');
  const log=mock.method(console,'warn',()=>{});
  try {
    report('simulation',new Error('https://example.invalid/private-path?key=hidden'));
    assert.ok(log.mock.callCount() && !JSON.stringify(log.mock.calls[0].arguments).includes('private-path'));
  } finally { log.mock.restore() }
});

it('reserves exact daily totals atomically and enforces both asset limits',async()=>{
  const {reserveSpend}=require('./spending');
  for(const asset of ['ETH','USDC']){
    const amount=asset==='ETH'?parseEther('1'):100000000n;
    await assert.rejects(reserveSpend(target,asset,amount+1n),/transfer limit/);
    const results=await Promise.allSettled(Array.from({length:8},()=>reserveSpend(target,asset,amount)));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,3);
    await assert.rejects(reserveSpend(target,asset,1n),/daily limit/);
  }
});
it('signs the exact preview caps despite a small fee increase and keeps the hash on RPC failure',async t=>{
  const hash=testHash('aa');
  let price=1000000000n;
  t.mock.method(publicClient,'getBalance',async()=>parseEther('5'));
  t.mock.method(publicClient,'getChainId',async()=>11155111);
  t.mock.method(publicClient,'estimateGas',async()=>21000n);
  t.mock.method(publicClient,'getGasPrice',async()=>price);
  const send=mockBroadcast(t.mock,walletClient,publicClient,'aa');
  const receipts=t.mock.method(publicClient,'getTransactionReceipt',async()=>{throw Error('offline')});
  const {preview,intent,approvalToken}=await (await post('process',{text:'Send 0.1 ETH to Showkat'})).json();
  assert.ok(BigInt(preview.gasLimit)>21000n);
  price+=100000000n;
  const result=await (await post('execute',{password,intent,confirmed:true,approvalToken})).json();
  assert.equal(result.hash,hash);
  assert.equal(result.pending,true);
  assert.equal(receipts.mock.callCount(),0);
  for(let i=0;i<2;i++){
    const check=await (await fetch(base+'tx/'+hash,{headers:apiHeaders})).json();
    assert.equal(check.hash,hash);
    assert.equal(check.pending,true);
  }
  assert.equal(receipts.mock.callCount(),2);
  assert.equal(send.mock.callCount(),1);
  const signed=send.mock.calls[0].arguments[0] as any;
  assert.equal(signed.gas.toString(),preview.gasLimit);
  assert.equal(signed.maxFeePerGas.toString(),preview.maxFeePerGas);
  assert.equal(signed.value+signed.gas*signed.maxFeePerGas,parseEther(preview.totalCostEth));
});

it('standard commands never call Gemini',async()=>{
  const {deps,extractIntent}=require('./extractor');
  const generate=deps.generateFn;
  let count=0;
  deps.generateFn=async()=>{count++;throw Error()};
  try {
    assert.equal((await extractIntent('Send 1 ETH to Showkat')).action,'send_eth');
    assert.equal(count,0);
  } finally {deps.generateFn=generate}
});
it('polls only tracked transaction hashes with authentication',async()=>{
  assert.equal((await fetch(base+'tx/invalid',{headers:apiHeaders})).status,400);
  assert.equal((await fetch(base+'tx/0x'+'1'.repeat(64))).status,401);
});
it('requires a matching token event from the pinned USDC contract',()=>{
  const {matchesTransfer}=require('./receipts');
  const {CIRCLE_SEPOLIA_USDC_ADDRESS:address}=require('./blockchain');
  const {encodeEventTopics,parseAbiItem,encodeAbiParameters}=require('viem');
  const sender=getSenderAccount().address;
  const topics=encodeEventTopics({abi:[parseAbiItem('event Transfer(address indexed from, address indexed to, uint256 value)')],eventName:'Transfer',args:{from:sender,to:target}});
  const data=encodeAbiParameters([{type:'uint256'}],[10n]);
  assert.ok(matchesTransfer([{address,topics,data}],sender,target,10n));
  assert.ok(!matchesTransfer([{address:target,topics,data}],sender,target,10n));
  assert.ok(!matchesTransfer([{address,topics,data}],sender,target,11n));
  assert.ok(!matchesTransfer([],sender,target,10n));
});
it('prunes expired approvals without waiting for another analysis',()=>{
  const id=randomUUID();
  approvalTokens.set(id,{sessionId:'test',recipient:target,amount:'1',network:'sepolia',estimatedGas:'21000',expiresAt:1});
  require('./index').pruneApprovals();
  assert.ok(!approvalTokens.has(id));
});

it('contact management requires confirmation, rejects duplicates and suggests without approving',async()=>{
  assert.equal((await fetch(base+'contacts')).status,401);
  const walletAddress='0x'+'3'.repeat(40);
  const contact={password,name:'Rahul',walletAddress,confirmedAddress:walletAddress};
  assert.equal((await post('contacts',{...contact,confirmedAddress:target})).status,400);
  assert.equal((await post('contacts',{...contact,walletAddress:'bad',confirmedAddress:'bad'})).status,400);
  const res=await post('contacts',contact);
  assert.equal(res.status,201);
  const id=(await res.json())._id;
  assert.equal((await post('contacts',{...contact,name:'rahul'})).status,409);
  const unknown=await (await post('process',{text:'Send 0.1 ETH to Rahu'})).json();
  assert.equal(unknown.suggestion,'Rahul');
  assert.ok(!unknown.approvalToken);
  const update=await fetch(base+'contacts/'+id,{method:'PUT',headers:apiHeaders,body:JSON.stringify({...contact,name:'Ravi'})});
  assert.equal(update.status,200);
  const list=await (await fetch(base+'contacts',{headers:apiHeaders})).json();
  assert.ok(list.some((c:any)=>c.name==='Ravi'));
  assert.equal((await fetch(base+'contacts/'+id,{method:'DELETE',headers:apiHeaders,body:JSON.stringify({password,confirmedAddress:walletAddress})})).status,204);
});
it('history is private and scoped to the current signer',async()=>{
  assert.equal((await fetch(base+'history')).status,401);
  const res=await fetch(base+'history',{headers:apiHeaders});
  assert.equal(res.status,200);
  const rows=await res.json();
  assert.ok(rows.some((r:any)=>r.recipient===target && r.asset==='ETH'));
  assert.ok(rows.every((r:any)=>!r.data && !r.preEth));
});
it('one final speech result triggers only one analysis',()=>{
  const {listenOnce}=require('../../frontend/src/speech.ts');
  const mic:any={start(){},abort(){}};
  const ref={current:null};
  const heard:string[]=[];
  listenOnce(mic,ref,(s:string)=>heard.push(s),()=>{},()=>{});
  assert.equal(mic.lang,'en-IN');
  assert.equal(mic.continuous,false);
  const onresult=mic.onresult;
  const result=Object.assign([{transcript:'Check my balance'}],{isFinal:true});
  onresult({resultIndex:0,results:[result]});
  onresult({resultIndex:0,results:[result]});
  assert.deepEqual(heard,['Check my balance']);
});
it('example address book is empty',()=>{
  assert.match(readFileSync('../.env.example','utf8'),/^ADDRESS_BOOK=\{\}\r?$/m);
});

it('production requires HTTPS frontend, explicit database and controlled proxy trust',()=>{
  const {deployment}=require('./deployment');
  const env={NODE_ENV:'production',HOST:'0.0.0.0',PORT:'9999',RENDER:'true',DATABASE_URL:'configured',FRONTEND_URL:'https://app.example.com'};
  for(const origin of ['http://localhost:5173','https://127.0.0.1','https://localhost','https://[::1]','http://app.example.com','']){
    assert.throws(()=>deployment({...env,FRONTEND_URL:origin}));
  }
  assert.throws(()=>deployment({...env,DATABASE_URL:''}));
  assert.throws(()=>deployment({...env,PORT:'123abc'}));
  assert.deepEqual(deployment(env),{host:'0.0.0.0',port:9999,allowedOrigins:[env.FRONTEND_URL],trustProxy:1});
  assert.equal(deployment({}).trustProxy,false);
});
it('excludes test code from server output and declares engines',()=>{
  const ts=JSON.parse(readFileSync('tsconfig.json','utf8'));
  assert.ok(ts.exclude.includes('src/**/*.test.ts') && ts.exclude.includes('src/test-setup.ts'));
  for(const folder of ['.','../frontend'])assert.ok(JSON.parse(readFileSync(folder+'/package.json','utf8')).engines.node);
});
it('rejects startup without a valid password hash',()=>{
  const {installAuth}=require('./access');
  const hash=process.env.VOXINTENT_PASSWORD_HASH;
  try {
    delete process.env.VOXINTENT_PASSWORD_HASH;
    assert.throws(()=>installAuth(require('express')()),/VOXINTENT_PASSWORD_HASH/);
  }finally{process.env.VOXINTENT_PASSWORD_HASH=hash}
});

it('rejects legacy database connections regardless of driver version',()=>{
  const {connectionConfig}=require('./db');
  for(const uri of ['mongodb+srv://example.invalid','mongodb://127.0.0.1'])assert.throws(()=>connectionConfig(uri));
});
it('requires fresh credentials for mutations even with a valid session',async()=>{
  const address='0x'+'7'.repeat(40);
  assert.equal((await post('contacts',{name:'NoAuth',walletAddress:address,confirmedAddress:address})).status,403);
});
it('accepts polite commands without changing a recipient or amount',()=>{
  const parse=require('./fallback').parseFallbackIntent;
  const text='Could you please pay 10 U S D C to Alice?';
  const intent=parse(text);
  assert.equal(intent.recipient,'Alice');
  assert.equal(intent.action,'send_usdc');
  for(const compare of [detectMismatches,require('../../frontend/src/intent-comparison.ts').detectMismatches]){
    assert.equal(compare(text,intent).hasMismatch,false);
    assert.equal(compare(text,{...intent,amount:'1'}).hasMismatch,true);
  }
  assert.equal(parse('Please send 1 ETH to U S D C?').recipient,'U S D C');
  assert.throws(()=>parse('pay 1 ETH to Alice then send 2 ETH to Bob'));
});
it('reports both balances and exact remaining daily allowance',async t=>{
  t.mock.method(publicClient,'getBalance',async()=>parseEther('5'));
  t.mock.method(publicClient,'getChainId',async()=>11155111);
  t.mock.method(publicClient,'readContract',async()=>12340000n);
  const {balance}=await (await post('process',{text:'Check my balance'})).json();
  assert.equal(balance.balanceUsdc,'12.34');
  assert.ok(balance.remaining.ETH && balance.remaining.USDC);
});
it('new dictation replaces previous requests and polling stops on expired sessions',()=>{
  assert.doesNotMatch(readFileSync('../frontend/src/App.tsx','utf8'),/textRef.current.trim\(\),transcript/);
  assert.match(readFileSync('../frontend/src/useReceipt.ts','utf8'),/status\s*===\s*401/);
  assert.match(readFileSync('../frontend/src/App.tsx','utf8'),/Session expires/);
});
it('production has a restrictive CSP and requires a public API origin',()=>{
  const headers=JSON.parse(readFileSync('../frontend/vercel.json','utf8')).headers[0].headers;
  assert.match(headers.find((h:any)=>h.key==='Content-Security-Policy').value,/frame-ancestors 'none'/);
  const {productionOrigin}=require('../../frontend/src/origin.ts');
  for(const url of [undefined,'http://localhost','https://127.0.0.1','https://localhost','https://host.test/path'])assert.throws(()=>productionOrigin(url));
  assert.equal(productionOrigin('https://host.test'),'https://host.test');
});
it('persists the signed hash before broadcast and keeps it on RPC timeout',async t=>{
  const {transactions}=require('./db');
  const hash=require('viem').keccak256('0x01');
  t.mock.method(publicClient,'getBalance',async()=>parseEther('5'));
  t.mock.method(publicClient,'getChainId',async()=>11155111);
  t.mock.method(publicClient,'estimateGas',async()=>21000n);
  t.mock.method(publicClient,'getGasPrice',async()=>1000000000n);
  t.mock.method(walletClient,'prepareTransactionRequest',async(req:any)=>req);
  t.mock.method(walletClient,'signTransaction',async()=>'0x01');
  t.mock.method(walletClient,'sendTransaction',async()=>{throw Error('offline')});
  let recorded=false;
  const broadcast=t.mock.method(publicClient,'sendRawTransaction',async()=>{
    recorded=!!await transactions.find(hash,getSenderAccount().address);
    throw Error('timeout');
  });
  async function send(password?:string){
    const {intent,approvalToken}=await (await post('process',{text:'Send 0.01 ETH to Showkat'})).json();
    return post('execute',{intent,confirmed:true,approvalToken,password});
  }
  assert.equal((await send()).status,403);
  const result=await (await send(require('./test-setup').password)).json();
  assert.equal(result.hash,hash);
  assert.equal(result.pending,true);
  assert.equal(recorded,true);
  const insert=t.mock.method(transactions,'insert',async()=>{throw Error('storage unavailable')});
  assert.equal((await send(require('./test-setup').password)).ok,false);
  assert.equal(insert.mock.callCount(),1);
  assert.equal(broadcast.mock.callCount(),1);
});
