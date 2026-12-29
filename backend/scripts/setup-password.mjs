import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

if (!process.stdin.isTTY) throw Error('Run interactively in a terminal.');
const rl=createInterface({input:process.stdin,output:new Writable({write(_c,_e,done){done()}}),terminal:true});
try {
  console.log('Enter a new operator password (12 to 256 characters, hidden)');
  const password=await rl.question('');
  console.log('Repeat password');
  if(password.length<12 || password.length>256 || password!==await rl.question('')) throw Error('Invalid length or mismatch.');
  const salt=randomBytes(16);
  const hash=scryptSync(password,salt,64,{N:32768,r:8,p:3,maxmem:64*1024*1024});
  const file=new URL('../../.env',import.meta.url);
  const original=existsSync(file) ? readFileSync(file,'utf8') : '';
  const line='VOXINTENT_PASSWORD_HASH='+salt.toString('hex')+':'+hash.toString('hex');
  const key=/^\s*(?:export\s+)?VOXINTENT_PASSWORD_HASH\s*=.*$/gm;
  writeFileSync(file,key.test(original)?original.replace(key,line):original+'\n'+line+'\n',{mode:0o600});
  console.log('Updated the password hash in the root .env file. Restart the backend.');
} finally {rl.close()}
