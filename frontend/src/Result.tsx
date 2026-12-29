import type { BalanceVerificationDetails,VerificationChecklistItem } from './intent-comparison';

export interface ExecuteResponse {
  success?:boolean; pending?:boolean; hash?:string; error?:string; message?:string;
  checklist?:VerificationChecklistItem[]; balanceVerification?:BalanceVerificationDetails;
}
export function Result({result}:{result:ExecuteResponse}){
  const {pending,success,hash,error,checklist,balanceVerification:details}=result;
  return <section aria-live="polite" className="glass-card p-5 space-y-3">
    <h2 className="text-xl font-bold">{pending?'Waiting for confirmation':success?'Transfer confirmed':'Transfer update'}</h2>
    <p>{error || (pending?'Broadcast status is pending. Keep the hash and do not send again.':result.message)}</p>
    {hash && <a className="block text-accent font-mono text-sm break-all" href={'https://sepolia.etherscan.io/tx/'+hash} target="_blank" rel="noreferrer">{hash}</a>}
    {details?.status==='mismatch' && <p className="text-warn">The balance changes differ from the expected amounts. Review other wallet activity.</p>}
    {checklist?.map(item=><div key={item.id} className="flex justify-between gap-3 text-sm">
      <span>{item.label}</span><strong className={item.status==='passed'?'text-success':'text-warn'}>{item.status}</strong>
    </div>)}
    {details && <details className="glass-panel p-4 text-sm">
      <summary className="cursor-pointer font-medium">Advanced · fees and raw units</summary>
      {checklist?.map(item=><p className="break-all mt-3" key={item.id}>{item.description}</p>)}
      <dl className="mt-4 space-y-1">
        {Object.entries(details).filter(([key])=>key!=='details').map(([key,value])=>
          <div key={key} className="flex flex-wrap justify-between gap-2"><dt>{key.replace(/([A-Z])/g,' $1')}</dt><dd className="font-mono break-all">{value}</dd></div>)}
      </dl>
    </details>}
  </section>
}
