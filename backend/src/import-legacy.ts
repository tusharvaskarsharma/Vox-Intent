import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { closeDB, connectDB, query } from './db';
import { validContact } from './contacts';
import { isAddress, getAddress } from 'viem';

type ExportRow=Record<string,unknown>;

// Accept mongoexport --jsonArray (relaxed Extended JSON) from a trusted offline backup.
export async function importLegacy(book:ExportRow[],spend:ExportRow[],history:ExportRow[]){
  const names=book.map(({name,walletAddress})=>{
    if(!validContact(name,walletAddress))throw Error('Invalid contact');
    return {name,address:getAddress(String(walletAddress))};
  });
  const ledger=spend.map(({_id,units})=>{
    const amount=(units as {$numberDecimal?:string})?.$numberDecimal;
    if(typeof _id!=='string'||!/^11155111:0x[a-f0-9]{40}:(ETH|USDC):\d{4}-\d{2}-\d{2}$/.test(_id)||
      typeof amount!=='string'||! /^[1-9]\d{0,77}$/.test(amount))throw Error('Invalid spend record');
    return {key:_id,amount};
  });
  const transfers=history.map(row=>{
    const {hash,sender,recipient,asset,amount,status,to,data,value,units,preEth,preUsdc,preRecipient,result}=row;
    const date=(row.createdAt as {$date?:string})?.$date;
    if(typeof date!=='string'||typeof hash!=='string'||!/^0x[0-9a-f]{64}$/.test(hash)||
      typeof sender!=='string'||!isAddress(sender)||typeof recipient!=='string'||!isAddress(recipient)||
      typeof to!=='string'||!isAddress(to)||typeof data!=='string'||!/^0x[0-9a-f]*$/i.test(data)||
      !['pending','confirmed','reverted'].includes(String(status))||!['ETH','USDC'].includes(String(asset))||
      typeof amount!=='string'||!/^\d+(\.\d+)?$/.test(amount)||
      ![value,units,preEth].every(v=>typeof v==='string'&&/^\d+$/.test(v)))throw Error('Invalid history');
    return {hash,sender:getAddress(sender),recipient,asset,amount,status,to,data,value,units,preEth,
      preUsdc,preRecipient,result,createdAt:new Date(date).toISOString()};
  });

  // One statement, one PostgreSQL transaction. No partial imports or overwrite on conflict.
  const [summary]=await query(`
    WITH empty_db AS (
      SELECT 1 WHERE NOT EXISTS(SELECT FROM contacts) AND NOT EXISTS(SELECT FROM spend)
        AND NOT EXISTS(SELECT FROM transactions)
    ), people AS (
      INSERT INTO contacts(name,wallet_address)
      SELECT x.name,x.address FROM empty_db,jsonb_to_recordset($1::jsonb) x(name text,address text)
      RETURNING id
    ), totals AS (
      INSERT INTO spend(wallet_day,units)
      SELECT key,amount FROM empty_db,jsonb_to_recordset($2::jsonb) x(key text,amount numeric)
      RETURNING wallet_day
    ), transfers AS (
      INSERT INTO transactions(hash,sender,created_at,payload)
      SELECT item->>'hash',item->>'sender',(item->>'createdAt')::timestamptz,item
      FROM empty_db,jsonb_array_elements($3::jsonb) item RETURNING hash
    )
    SELECT (SELECT count(*) FROM people) AS contacts,(SELECT count(*) FROM totals) AS spend,
      (SELECT count(*) FROM transfers) AS history FROM empty_db`,
    [JSON.stringify(names),JSON.stringify(ledger),JSON.stringify(transfers)]);
  if(!summary)throw Error('Destination must be empty');
  return summary;
}

async function run(){
  const folder=process.argv[2];
  if(!folder || process.env.NODE_ENV==='test')throw Error('Provide the export directory');
  const load=async(name:string)=>JSON.parse(await readFile(join(folder,name+'.json'),'utf8'));
  const rows=await Promise.all(['contacts','spend','transactions'].map(load));
  await connectDB(process.env.DATABASE_URL);
  try{console.log('Imported counts',await importLegacy(rows[0],rows[1],rows[2]))}
  finally{await closeDB()}
}
if(require.main===module)run().catch(()=>{
  console.error('Import failed. Check backup format, credentials and destination counts before retrying.');
  process.exitCode=1;
});
