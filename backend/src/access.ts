import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Express } from 'express';
import rateLimit from 'express-rate-limit';

const sessions = new Map<string, {id:string; expiresAt:number}>();
export const options = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
export function issueSession() {
  const token = randomBytes(32).toString('base64url');
  const session = { id: randomBytes(16).toString('hex'), expiresAt: Date.now()+900000 };
  sessions.set(token, session);
  return { token, ...session };
}

setInterval(() => {
  for (const [token, session] of sessions) if (session.expiresAt <= Date.now()) sessions.delete(token);
}, 60000).unref();

// Provider errors can contain complete request bodies. Only log fixed event names and known categories.
export function report(event: string, err?: unknown) {
  const name = err instanceof Error ? err.name : '';
  const category = ['AbortError','TimeoutError','TypeError','MongoServerError','HttpRequestError','ContractFunctionExecutionError'].includes(name) ? name : 'Error';
  console.warn('[voxintent]',event,category);
}

export function installAuth(app:Express) {
  const hash = process.env.VOXINTENT_PASSWORD_HASH || '';
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash)) {
    throw new Error('Set VOXINTENT_PASSWORD_HASH using npm run setup-password in backend.');
  }
  const [salt,expected] = hash.split(':').map(part=>Buffer.from(part,'hex'));
  const limit = rateLimit({windowMs:60000,limit:5,skipSuccessfulRequests:true,
    message:{error:'Too many login attempts. Wait a minute.'}});
  let active = 0;
  app.post('/api/login',limit,(req,res)=>{
    const password = req.body?.password;
    if(typeof password !== 'string' || !password || password.length>256 || Object.keys(req.body).length!==1) {
      return res.status(401).json({error:'Invalid credentials.'});
    }
    if(active>=2) return res.status(429).json({error:'Login busy. Try again shortly.'});
    active++;
    scrypt(password,salt,64,options,(err,derived)=>{
      active--;
      if(err) { report('login',err); return res.status(503).json({error:'Login unavailable.'}); }
      if(!timingSafeEqual(expected,derived)) return res.status(401).json({error:'Invalid credentials.'});
      const {token,expiresAt}=issueSession();
      res.json({token,expiresAt});
    });
  });
  app.use('/api',(req,res,next)=>{
    const token = /^Bearer ([\w-]{43})$/.exec(req.get('Authorization') || '')?.[1];
    const session = token && sessions.get(token);
    if(!session || session.expiresAt<=Date.now()) return res.status(401).json({error:'Sign in again.'});
    res.locals.session=session;
    next();
  });
  app.post('/api/logout',(req,res)=>{
    sessions.delete(req.get('Authorization')!.slice(7));
    res.sendStatus(204);
  });
}
