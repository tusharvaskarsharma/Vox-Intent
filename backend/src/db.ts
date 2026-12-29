import { Pool } from 'pg';
import type { PGlite } from '@electric-sql/pglite';
import type { Tracked } from './blockchain';
import { report } from './access';

export interface Contact { name:string; walletAddress:string }
type StoredContact = Contact & {_id:string};
let pool:Pool|undefined;
let local:PGlite|undefined;

export function connectionConfig(uri:string) {
  let url:URL;
  try { url=new URL(uri); } catch { throw Error('Invalid DATABASE_URL'); }
  if(!['postgres:','postgresql:'].includes(url.protocol) || !url.hostname ||
    !['require','verify-full'].includes(url.searchParams.get('sslmode') ?? 'require')){
    throw Error('Use a TLS PostgreSQL DATABASE_URL');
  }
  // pg connection-string SSL options can override explicit certificate verification.
  url.search='';
  return {connectionString:url.href,ssl:{rejectUnauthorized:true},enableChannelBinding:true,
    max:5,connectionTimeoutMillis:10000,idleTimeoutMillis:30000,query_timeout:15000};
}

export async function query<T=Record<string,string>>(sql:string, params:unknown[]=[]):Promise<T[]> {
  if(local)return (await local.query<T>(sql,params)).rows;
  if(!pool)throw Error('Database not connected');
  return (await pool.query(sql,params)).rows as T[];
}

const schema=[
  'CREATE TABLE IF NOT EXISTS contacts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, wallet_address text NOT NULL)',
  'CREATE UNIQUE INDEX IF NOT EXISTS contacts_name_ci ON contacts(lower(name))',
  'CREATE TABLE IF NOT EXISTS spend (wallet_day text PRIMARY KEY, units numeric(78,0) NOT NULL CHECK(units>0))',
  'CREATE TABLE IF NOT EXISTS transactions (hash text PRIMARY KEY, sender text NOT NULL, created_at timestamptz NOT NULL, payload jsonb NOT NULL)',
  'CREATE INDEX IF NOT EXISTS tx_history ON transactions(sender,created_at DESC)'
];

export async function connectDB(uri?:string) {
  if(pool || local)return;
  if(process.env.NODE_ENV==='test'){
    if(uri)throw Error('Tests require an isolated database');
    const {PGlite}=await import('@electric-sql/pglite');
    local=new PGlite();
  } else {
    if(!uri)throw Error('Set DATABASE_URL for Neon');
    pool=new Pool(connectionConfig(uri));
    pool.on('error',err=>report('database connection',err));
  }
  try { for(const sql of schema)await query(sql); }
  catch(err){await closeDB();throw err}
}

export async function closeDB(){
  const db=pool, memory=local;
  pool=local=undefined;
  await db?.end();
  await memory?.close();
}

const columns='id AS "_id", name, wallet_address AS "walletAddress"';
export const contacts={
  list:()=>query<StoredContact>('SELECT '+columns+' FROM contacts ORDER BY lower(name)'),
  names:()=>query('SELECT name FROM contacts ORDER BY lower(name) LIMIT 500'),
  lookup:(name:string)=>query<Contact>('SELECT '+columns+' FROM contacts WHERE lower(name)=lower($1) LIMIT 2',[name]),
  async insertMany(rows:Contact[]){
    return query<StoredContact>('INSERT INTO contacts(name,wallet_address) SELECT name,"walletAddress" FROM jsonb_to_recordset($1::jsonb) AS x(name text,"walletAddress" text) RETURNING '+columns,[JSON.stringify(rows)]);
  },
  async insertOne(row:Contact){return (await contacts.insertMany([row]))[0]},
  async update(id:string,row:Contact){
    return (await query('UPDATE contacts SET name=$2,wallet_address=$3 WHERE id=$1 RETURNING id',[id,row.name,row.walletAddress])).length;
  },
  async remove(id:string,address:string){
    return (await query('DELETE FROM contacts WHERE id=$1 AND wallet_address=$2 RETURNING id',[id,address])).length;
  }
};

export const transactions={
  async insert(row:Tracked){
    await query('INSERT INTO transactions(hash,sender,created_at,payload) VALUES($1,$2,$3,$4::jsonb)',
      [row.hash,row.sender,row.createdAt.toISOString(),JSON.stringify(row)]);
  },
  async find(hash:string,sender:string){
    return (await query<{payload:Tracked}>('SELECT payload FROM transactions WHERE hash=$1 AND sender=$2',[hash,sender]))[0]?.payload;
  },
  async finish(hash:string,fields:Pick<Tracked,'status'|'result'>){
    await query("UPDATE transactions SET payload=payload || $2::jsonb WHERE hash=$1 AND payload->>'status'='pending'",[hash,JSON.stringify(fields)]);
  },
  history:(sender:string)=>query(`SELECT hash,created_at AS "createdAt",payload->>'asset' AS asset,
    payload->>'amount' AS amount,payload->>'recipient' AS recipient,payload->>'status' AS status
    FROM transactions WHERE sender=$1 ORDER BY created_at DESC LIMIT 50`,[sender])
};
