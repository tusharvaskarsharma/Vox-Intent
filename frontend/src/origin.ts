export function productionOrigin(value?:string){
  const invalid=()=>new Error('Set VITE_API_BASE_URL to the public HTTPS backend origin');
  if(!value)throw invalid();
  let url:URL;
  try{url=new URL(value)}catch{throw invalid()}
  if(url.protocol!=='https:' || url.origin!==value || !url.hostname.includes('.') ||
    /(^|\.)localhost$|\.$|^[\d.]+$/.test(url.hostname))throw invalid();
  return url.origin;
}
