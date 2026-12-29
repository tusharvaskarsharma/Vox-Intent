type Microphone = { abort(): void; onresult: unknown; onstart: unknown; onend: unknown; onerror: unknown };

export function abortSpeech(ref: { current: Microphone | null }) {
  const mic = ref.current;
  ref.current = null;
  if (!mic) return;
  mic.onresult = mic.onstart = mic.onend = mic.onerror = null;
  mic.abort();
}

export function listenOnce(mic:any,ref:{current:any},result:(text:string)=>void,
  ended:()=>void,failed:(message:string)=>void){
  ref.current=mic;
  mic.lang='en-IN';
  mic.continuous=false;
  mic.interimResults=false;
  mic.onresult=(event:any)=>{
    if(ref.current!==mic)return;
    const item=event.results[event.resultIndex];
    if(!item?.isFinal)return;
    const text=item[0].transcript.trim();
    abortSpeech(ref);
    ended();
    if(text)result(text);
  };
  mic.onend=()=>{if(ref.current===mic){ref.current=null;ended()}};
  mic.onerror=(event:any)=>{
    if(ref.current!==mic)return;
    if(event.error!=='aborted')failed(event.error==='not-allowed'?'Allow microphone access to dictate.':'Speech was unclear. Please try again.');
    mic.onend();
  };
  try{mic.start()}catch{mic.onend();failed('Could not start speech recognition.')}
}
