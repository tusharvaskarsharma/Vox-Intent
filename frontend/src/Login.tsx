import {useState} from 'react';

export function Login({apiBase,onLogin}:{apiBase:string;onLogin:(token:string,expires:number)=>void}) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  return <main className="mx-auto max-w-md p-6 mt-16 glass-card">
    <h1 className="font-bold text-2xl mb-1">VoxIntent</h1>
    <p className="text-text-secondary mb-6">Sign in to your Sepolia wallet console.</p>
    <form onSubmit={async event=>{
      event.preventDefault();
      if(busy)return;
      const form=event.currentTarget;
      const password=new FormData(form).get('password');
      form.reset();
      setBusy(true);
      try{
        const url=new URL(apiBase,window.location.origin);
        if(url.protocol!=='https:' && !['localhost','127.0.0.1'].includes(url.hostname)) throw Error();
        const res=await fetch(apiBase+'/api/login',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({password}),redirect:'error'});
        const data=await res.json();
        if(res.ok && data.token)onLogin(data.token,data.expiresAt);
        else setError(res.status===429?'Too many attempts. Try again in a minute.':'Sign-in failed. Check your password.');
      }catch{setError('Cannot reach the wallet service. Check your connection.')}
      finally{setBusy(false)}
    }}>
      <label>Operator password<input name="password" type="password" className="input-field mt-2" required maxLength={256} autoComplete="current-password"/></label>
      <p className="text-xs text-text-secondary mt-2">Never enter a wallet key or recovery phrase.</p>
      {error && <p role="alert" className="text-danger mt-3">{error}</p>}
      <button disabled={busy} className="btn-primary mt-5 w-full">{busy?'Signing in…':'Sign in'}</button>
    </form>
  </main>
}
