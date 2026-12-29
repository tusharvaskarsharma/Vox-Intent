import {isIP} from 'node:net';

export function assertSafeDriver(uri:string,version:string){
  const [major,minor]=version.split('.').map(Number);
  if(/^mongodb\+srv:/i.test(uri.trim()) && !(major>7 || major===7 && minor>=8)){
    throw new Error('MongoDB SRV requires driver 7.8.0 or later. Upgrade before connecting.');
  }
}

export function deployment(env:NodeJS.ProcessEnv) {
  const production=env.NODE_ENV==='production';
  const render=env.RENDER==='true';
  const host=env.HOST || (render?'0.0.0.0':'127.0.0.1');
  const port=Number(env.PORT ?? '3000');
  if(!Number.isInteger(port)||port<1||port>65535)throw Error('Invalid PORT.');
  if(production && !env.MONGODB_URI?.trim())throw Error('MONGODB_URI is required in production.');
  const origin=env.FRONTEND_URL?.trim();
  if(production){
    if(!origin)throw Error('Set FRONTEND_URL in production.');
    let url:URL;
    try{url=new URL(origin)}catch{throw Error('Invalid FRONTEND_URL.')}
    const hostname=url.hostname.replace(/\.$/,'');
    if(url.protocol!=='https:' || origin!==url.origin || /(^|\.)localhost$/i.test(hostname) ||
       isIP(hostname) || hostname.startsWith('[') || !hostname.includes('.')){
      throw Error('Use a public HTTPS frontend origin without a path.');
    }
  }
  const allowedOrigins=origin && (production || origin!=='http://localhost:5173')
    ? [origin] : ['http://localhost:5173','http://127.0.0.1:5173'];
  return {host,port,allowedOrigins,trustProxy:render?1:false};
}
