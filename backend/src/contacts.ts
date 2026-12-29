import type { Express, RequestHandler } from 'express';
import { MongoServerError, ObjectId } from 'mongodb';
import { isAddress, zeroAddress, getAddress } from 'viem';
import { getContactsCollection } from './db';
import { getSenderAccount, transactions } from './blockchain';
import { report } from './access';
import rateLimit from 'express-rate-limit';

export function ensureNames(){
  return getContactsCollection().createIndex({name:1},{unique:true,collation:{locale:'en',strength:2}});
}

export function validContact(name:unknown,address:unknown){
  return typeof name==='string' && /^[a-zA-Z0-9_-]+( [a-zA-Z0-9_-]+)*$/.test(name) &&
    name.length<=64 && !/^0x[0-9a-f]{40}$/i.test(name) && !/\b(and|then|also|with|for|after)\b/i.test(name) &&
    typeof address==='string' && isAddress(address) && address!==zeroAddress &&
    address.toLowerCase()!==getSenderAccount().address.toLowerCase();
}

function distance(a:string,b:string){
  const row=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=0;i<a.length;i++){
    let prev=row[0]; row[0]=i+1;
    for(let j=0;j<b.length;j++){
      const old=row[j+1];
      row[j+1]=Math.min(old+1,row[j]+1,prev+Number(a[i]!==b[j]));
      prev=old;
    }
  }
  return row[b.length];
}

export async function suggest(name:string){
  const rows=await getContactsCollection().find({},{projection:{name:1}}).limit(500).toArray();
  const candidates=rows.map(row=>({name:row.name,score:distance(name.toLowerCase(),row.name.toLowerCase())}))
    .sort((a,b)=>a.score-b.score);
  const best=candidates[0];
  if(best && best.score<=Math.min(2,Math.floor(name.length/3)) && best.score!==candidates[1]?.score)return best.name;
}

export function installContacts(app:Express,onChange:()=>void,busy:()=>boolean){
  const limit=rateLimit({windowMs:60000,limit:40});
  app.get('/api/history',limit,async(_req,res)=>{
    try{
      const history=await transactions().find({sender:getSenderAccount().address},
        {projection:{_id:0,hash:1,asset:1,amount:1,recipient:1,createdAt:1,status:1}})
        .sort({createdAt:-1}).limit(50).toArray();
      res.json(history);
    }catch(err){report('history',err);res.status(503).json({error:'History is unavailable.'})}
  });
  app.get('/api/contacts',limit,async(_req,res)=>{
    try{
      res.json(await getContactsCollection().find({},{projection:{name:1,walletAddress:1}}).sort({name:1}).toArray());
    }catch(err){report('contacts',err);res.status(503).json({error:'Contacts are unavailable.'})}
  });
  const save:RequestHandler=async(req,res)=>{
    if(busy())return res.status(409).json({error:'Wait for the current send to finish.'});
    const id=String(req.params.id || '');
    if(req.method!=='POST' && !ObjectId.isValid(id))return res.status(400).json({error:'Invalid contact.'});
    const {name,walletAddress,confirmedAddress}=req.body || {};
    const book=getContactsCollection();
    try{
      if(req.method==='DELETE'){
        if(typeof confirmedAddress!=='string')return res.status(400).json({error:'Confirm the address first.'});
        const result=await book.deleteOne({_id:new ObjectId(id),walletAddress:confirmedAddress});
        if(!result.deletedCount)return res.status(409).json({error:'Contact changed. Refresh and review it.'});
        onChange();return res.sendStatus(204);
      }
      if(!validContact(name,walletAddress) || confirmedAddress!==walletAddress){
        return res.status(400).json({error:'Check the contact name and confirm a valid, separate wallet address.'});
      }
      await ensureNames();
      const row={name,walletAddress:getAddress(walletAddress)};
      if(req.method==='POST'){
        const result=await book.insertOne(row);
        onChange();return res.status(201).json({...row,_id:result.insertedId});
      }
      const result=await book.updateOne({_id:new ObjectId(id)},{$set:row});
      if(!result.matchedCount)return res.status(404).json({error:'Contact no longer exists.'});
      onChange();res.json({...row,_id:id});
    }catch(err){
      if(err instanceof MongoServerError && err.code===11000)return res.status(409).json({error:'That contact name is already in use.'});
      report('contact change',err);res.status(503).json({error:'Could not save your changes.'});
    }
  };
  app.post('/api/contacts',limit,save);
  app.put('/api/contacts/:id',limit,save);
  app.delete('/api/contacts/:id',limit,save);
}
