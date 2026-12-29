import {useRef,useEffect,useState} from 'react';

type Contact={_id?:string;name:string;walletAddress:string};
type Entry={hash:string;createdAt:string;recipient:string;asset:string;amount:string;status:string};
const empty={name:'',walletAddress:''};

export function Directory({page,apiBase,token,onChange,signOut,onPick}:{signOut:()=>void;onPick:(name:string)=>void;page:'Contacts'|'History';apiBase:string;token:string;onChange:()=>void}){
  const passwordRef=useRef<HTMLInputElement>(null);
  const [contacts,setContacts]=useState<Contact[]>([]);
  const [history,setHistory]=useState<Entry[]>([]);
  const [draft,setDraft]=useState<Contact>(empty);
  const [review,setReview]=useState<{contact:Contact;method:'DELETE'|'PUT'|'POST'}>();
  const [message,setMessage]=useState('');
  const [revision,reload]=useState(0);
  const [busy,setBusy]=useState(false);

  useEffect(()=>{
    const ctrl=new AbortController();
    const headers={Authorization:'Bearer '+token};
    async function load(){
      const res=await fetch(apiBase+'/api/'+page.toLowerCase(),{headers,signal:ctrl.signal,redirect:'error'});
      if(res.status===401)return signOut();
      if(!res.ok)throw Error();
      const rows=await res.json();
      if(page==='Contacts')setContacts(rows);
      else setHistory(rows);
    }
    load().catch(()=>{if(!ctrl.signal.aborted)setMessage('Could not load '+page.toLowerCase()+'. Try again.')});
    return ()=>ctrl.abort();
  },[apiBase,page,revision,token,signOut]);

  async function save(){
    if(!review || busy)return;
    const password=passwordRef.current?.value;
    if(!password){setMessage('Re-enter your password.');return}
    passwordRef.current!.value='';
    setBusy(true);
    const {method,contact}=review;
    try{
      const res=await fetch(apiBase+'/api/contacts'+(contact._id?'/'+contact._id:''),{
        method,redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({password,name:contact.name,walletAddress:contact.walletAddress,confirmedAddress:contact.walletAddress})
      });
      if(res.status===401)return signOut();
      if(!res.ok){setMessage((await res.json()).error || 'Unable to update contacts.');return}
      setDraft(empty);setReview(undefined);onChange();reload(n=>n+1);
      setMessage(method==='DELETE'?'Contact removed.':'Contact saved.');
    }catch{setMessage('Could not save. Check your connection.')}
    finally{setBusy(false)}
  }
  async function refresh(hash:string){
    try{
      const res=await fetch(apiBase+'/api/tx/'+hash,{headers:{Authorization:'Bearer '+token},redirect:'error'});
      if(res.status===401)return signOut();
      const data=await res.json();
      if(data.hash===hash && data.status)reload(n=>n+1);
      setMessage(data.error || data.message || 'Still pending.');
    }catch{setMessage('Cannot check this transaction yet.')}
  }
  return <section className="glass-card p-5 sm:p-8 space-y-4">
    <div className="flex items-center justify-between">
      <h2 className="text-xl font-bold">{page}</h2>
      <button className="text-accent" onClick={()=>reload(n=>n+1)}>Refresh</button>
    </div>
    {message && <p className="text-sm" role="status">{message}</p>}
    {page==='Contacts'?<>
      {review?<div className="glass-panel p-4 space-y-3">
        <h3 className="font-semibold">{review.method==='DELETE'?'Remove':'Save'} {review.contact.name}?</h3>
        <p className="font-mono break-all text-sm">{review.contact.walletAddress}</p>
        <p className="text-sm">Check every character of the address before confirming.</p>
        <label>Operator password<input ref={passwordRef} type="password" autoComplete="off" maxLength={256} className="input-field my-2"/></label>
        <button disabled={busy} className="btn-primary" onClick={save}>Confirm {review.method==='DELETE'?'removal':'address'}</button>
        <button disabled={busy} className="ml-4" onClick={()=>setReview(undefined)}>Cancel</button>
      </div>:<form className="grid gap-3" onSubmit={e=>{
        e.preventDefault();setMessage('');
        setReview({method:draft._id?'PUT':'POST',contact:{...draft,name:draft.name.trim(),walletAddress:draft.walletAddress.trim()}});
      }}>
        <label>Contact name<input className="input-field mt-1" required maxLength={64} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
        <label>Sepolia address<input className="input-field mt-1 font-mono text-sm" required pattern="0x[a-fA-F0-9]{40}" placeholder="0x…" value={draft.walletAddress} onChange={e=>setDraft({...draft,walletAddress:e.target.value.trim()})}/></label>
        <button className="btn-primary">{draft._id?'Review changes':'Add contact'}</button>
        {draft._id && <button type="button" onClick={()=>setDraft(empty)}>Cancel edit</button>}
      </form>}
      {contacts.map(c=><article className="py-3 border-t border-surface-border" key={c._id}>
        <strong className="break-all">{c.name}</strong>
        <button disabled={!!review} className="text-accent ml-4" onClick={()=>onPick(c.name)}>Draft transfer</button>
        <p className="break-all font-mono text-sm my-2">{c.walletAddress}</p>
        <button disabled={!!review} className="text-accent mr-6 py-2" onClick={()=>{setDraft(c);setMessage('')}}>Edit</button>
        <button disabled={!!review} className="text-danger py-2" onClick={()=>setReview({contact:c,method:'DELETE'})}>Delete</button>
      </article>)}
    </>:<>
      <p className="text-sm text-text-secondary">Latest 50 transfers submitted from this wallet.</p>
      {!history.length && <p>No transfers yet.</p>}
      {history.map(row=><article className="border-t border-surface-border py-3 space-y-2" key={row.hash}>
        <div className="flex justify-between flex-wrap gap-2"><strong>{row.amount} {row.asset}</strong><span>{row.status}</span></div>
        <p className="break-all text-sm font-mono">{row.recipient}</p>
        <p className="text-sm text-text-secondary">{new Date(row.createdAt).toLocaleString()}</p>
        <a className="text-accent mr-5" href={'https://sepolia.etherscan.io/tx/'+row.hash} target="_blank" rel="noreferrer">View on Etherscan</a>
        {row.status==='pending' && <button className="py-2" onClick={()=>refresh(row.hash)}>Check status</button>}
      </article>)}
    </>}
  </section>;
}
