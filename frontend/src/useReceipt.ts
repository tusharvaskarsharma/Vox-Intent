import {useEffect} from 'react';
import type {ExecuteResponse} from './Result';

export function useReceipt(apiBase:string,accessToken:string,executionResult:ExecuteResponse|null,
  setExecutionResult:(value:ExecuteResponse)=>void, signOut:()=>void) {
  const pendingHash=executionResult?.pending ? executionResult.hash : undefined;
  useEffect(()=>{
    if(!pendingHash)return;
    const controller=new AbortController();
    let timer:number;
    async function poll(){
      try {
        const response=await fetch(apiBase+'/api/tx/'+pendingHash,{
          headers:{Authorization:'Bearer '+accessToken},signal:controller.signal,redirect:'error'
        });
        if(response.status===401){if(!controller.signal.aborted)signOut();return}
        const result=await response.json();
        if(controller.signal.aborted)return;
        if(result.hash===pendingHash && (result.status==='reverted' ||
          (response.ok && result.status==='confirmed' && result.success===true && result.balanceVerification))){
          setExecutionResult(result);
          return;
        }
      } catch { /* Retain the hash on transient failures. Never rebroadcast. */ }
      if(!controller.signal.aborted)timer=window.setTimeout(poll,5000);
    }
    timer=window.setTimeout(poll,1500);
    return ()=>{controller.abort();clearTimeout(timer)};
  },[accessToken,apiBase,pendingHash,setExecutionResult,signOut]);

}
