import './test-setup';
import {it} from 'node:test';
import assert from 'node:assert/strict';
import {connectionConfig, connectDB,closeDB,query} from './db';
import {reserveSpend} from './spending';

it('enforces verified TLS and rejects non-Postgres or insecure database URLs',()=>{
  assert.throws(()=>connectionConfig('mongodb://localhost'));
  assert.throws(()=>connectionConfig('postgres://example.invalid/db?sslmode=disable'));
  const config=connectionConfig('postgresql://ep-test.neon.tech/db?sslmode=require&channel_binding=require');
  assert.equal(config.ssl.rejectUnauthorized,true);
  assert.equal(config.enableChannelBinding,true);
});
it('Postgres stores exact units and enforces case-insensitive unique names',async()=>{
  await connectDB();
  try {
    await query("INSERT INTO contacts(name,wallet_address) VALUES ('Alice','fixture')");
    await assert.rejects(query("INSERT INTO contacts(name,wallet_address) VALUES ('aLiCe','fixture')"),{code:'23505'});
    await reserveSpend('test','ETH',999999999999999999n);
    await reserveSpend('test','ETH',2n);
    assert.equal((await query('SELECT units::text AS units FROM spend'))[0].units,'1000000000000000001');
  }finally{await closeDB()}
});

it('imports legacy contacts, history and exact spend once or rolls back together',async()=>{
  await connectDB();
  try{
    const {importLegacy}=require('./import-legacy');
    const sender='0x'+'1'.repeat(40),hash='0x'+'a'.repeat(64);
    const recipient='0x'+'2'.repeat(40);
    const book=[{name:'Alice',walletAddress:recipient}];
    const spend=[{_id:'11155111:'+sender+':ETH:2026-12-29',units:{$numberDecimal:'999999999999999999'}}];
    const history=[{hash,sender,recipient,asset:'ETH',amount:'1',status:'pending',createdAt:{$date:'2026-12-29T00:00:00Z'},
      to:recipient,data:'0x',value:'1000000000000000000',units:'1000000000000000000',preEth:'5000000000000000000'}];
    await assert.rejects(importLegacy([...book,{...book[0],name:'alice'}],spend,history));
    assert.equal((await query('SELECT * FROM spend')).length,0);
    await importLegacy(book,spend,history);
    assert.equal((await query('SELECT units::text FROM spend'))[0].units,'999999999999999999');
    assert.equal((await query('SELECT hash FROM transactions'))[0].hash,hash);
    assert.equal((await query('SELECT name FROM contacts'))[0].name,'Alice');
    await assert.rejects(importLegacy(book,spend,history));
  }finally{await closeDB()}
});
it('never tells users an uncertain broadcast succeeded',()=>{
  assert.doesNotMatch(require('node:fs').readFileSync('../frontend/src/Result.tsx','utf8'),/Your transaction was submitted/);
});
