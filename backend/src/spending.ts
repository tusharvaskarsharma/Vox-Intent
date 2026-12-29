import { parseUnits } from 'viem';
import { query } from './db';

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

function key(sender:string, asset:Asset){
  return [11155111,sender.toLowerCase(),asset,new Date().toISOString().slice(0,10)].join(':');
}

export async function remaining(sender:string,asset:Asset){
  const [row]=await query('SELECT units::text FROM spend WHERE wallet_day=$1',[key(sender,asset)]);
  const left=limitsFor(asset).daily-BigInt(row?.units ?? '0');
  return left>0n ? left : 0n;
}

export async function checkSpend(sender:string,asset:Asset,amount:bigint) {
  const {daily,perTx}=limitsFor(asset);
  if(amount<=0n || amount>perTx) throw new SpendError(asset+' transfer limit exceeded.');
  const [spent]=await query('SELECT units::text FROM spend WHERE wallet_day=$1',[key(sender,asset)]);
  if(spent && BigInt(spent.units.toString())+amount>daily) throw new SpendError(asset+' daily limit exceeded.');
}

export async function reserveSpend(sender:string,asset:Asset,amount:bigint) {
  const {daily,perTx}=limitsFor(asset);
  if(amount<=0n || amount>perTx) throw new SpendError(asset+' transfer limit exceeded.');

  const rows=await query(
    'INSERT INTO spend(wallet_day,units) VALUES($1,$2::numeric) '+
    'ON CONFLICT(wallet_day) DO UPDATE SET units=spend.units+EXCLUDED.units '+
    'WHERE spend.units+EXCLUDED.units <= $3::numeric RETURNING wallet_day',
    [key(sender,asset),amount.toString(),daily.toString()]);
  if(!rows.length)throw new SpendError(asset+' daily limit exceeded.');
}
