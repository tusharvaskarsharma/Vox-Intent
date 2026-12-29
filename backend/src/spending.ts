import { Decimal128, MongoServerError } from 'mongodb';
import { parseUnits } from 'viem';
import { database } from './db';

type Asset = 'ETH' | 'USDC';
export class SpendError extends Error {}

function readLimit(asset:Asset, period:'TX'|'DAY', fallback:string) {
  const raw=process.env['MAX_'+asset+'_'+period] ?? fallback;
  const decimals=asset==='ETH'?18:6;
  if (!/^\d+(\.\d+)?$/.test(raw) || (raw.split('.')[1]?.length ?? 0)>decimals) throw new Error('Invalid spending limit');
  const units=parseUnits(raw,decimals);
  if(units<=0n || units.toString().length>33) throw new Error('Invalid spending limit');
  return units;
}

export function limitsFor(asset:Asset) {
  const perTx=readLimit(asset,'TX',asset==='ETH'?'1':'100');
  const daily=readLimit(asset,'DAY',asset==='ETH'?'3':'300');
  if(perTx>daily) throw new Error('Transfer limit exceeds daily limit');
  return {perTx,daily};
}

const decimal=(amount:bigint)=>Decimal128.fromString(amount.toString());
const ledger=()=>database().collection<{_id:string; units:Decimal128}>('spend');
function key(sender:string, asset:Asset){
  return [11155111,sender.toLowerCase(),asset,new Date().toISOString().slice(0,10)].join(':');
}

export async function checkSpend(sender:string,asset:Asset,amount:bigint) {
  const {daily,perTx}=limitsFor(asset);
  if(amount<=0n || amount>perTx) throw new SpendError(asset+' transfer limit exceeded.');
  const spent=await ledger().findOne({_id:key(sender,asset)});
  if(spent && BigInt(spent.units.toString())+amount>daily) throw new SpendError(asset+' daily limit exceeded.');
}

// Exact integer units in one document per wallet, asset and UTC date.
// A competing upsert over the cap collides with the unique _id and fails closed.
export async function reserveSpend(sender:string,asset:Asset,amount:bigint) {
  const {daily,perTx}=limitsFor(asset);
  if(amount<=0n || amount>perTx) throw new SpendError(asset+' transfer limit exceeded.');
  const _id=key(sender,asset);
  const filter={_id,units:{$lte:decimal(daily-amount)}};
  const update={$inc:{units:decimal(amount)}};
  try {
    await ledger().updateOne(filter,update,{upsert:true,writeConcern:{w:'majority'}});
  }catch(error){
    if(!(error instanceof MongoServerError) || error.code!==11000)throw error;
    // First-write races may still have room under the cap.
    const result=await ledger().updateOne(filter,update,{writeConcern:{w:'majority'}});
    if(!result.matchedCount)throw new SpendError(asset+' daily limit exceeded.');
  }
}
