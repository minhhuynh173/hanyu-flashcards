const CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vSkuT1XGK2x4BMrGFDT7KINzA-BVa3B0cMq1QkT7kg-OA6Dgad2hS4zWx9XUxVVl6sjxJBiBom8k9_x/pub?gid=1908639268&single=true&output=csv";
const vocabularyWorker = {async fetch(request,env){const url=new URL(request.url);if(url.pathname!=='/api/vocabulary')return env.ASSETS.fetch(request);if(request.method!=='GET')return new Response('Method not allowed',{status:405});try{const response=await fetch(CSV_URL,{redirect:'follow',cf:{cacheTtl:0,cacheEverything:false}});if(!response.ok)throw Error('Upstream '+response.status);const csv=await response.text();if(!csv.includes('Vocabulary')||!csv.includes('Phonetic')||csv.length>5000000)throw Error('Invalid CSV');return new Response(csv,{headers:{'Content-Type':'text/csv; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}catch(e){return new Response('Vocabulary unavailable',{status:502,headers:{'Cache-Control':'no-store'}});}}};
const ORIGIN='https://hanyu-flashcards.silentnova9001.workers.dev';
const CALLBACK=ORIGIN+'/api/auth/google/callback';
const SESSION='__Host-hanyu_session', FLOW='__Host-hanyu_oauth';
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
async function hash(s){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');}
const cookie=(name,value,age)=>`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${age}`;
function readCookie(req,name){return (req.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1)||'';}
function json(body,status=200){return Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});}
function redirect(location,cookies=[]){const h=new Headers({'Location':location,'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});for(const c of cookies)h.append('Set-Cookie',c);return new Response(null,{status:303,headers:h});}
async function currentUser(req,env){const token=readCookie(req,SESSION);if(!/^[a-f0-9]{64}$/.test(token))return null;return env.DB.prepare(`SELECT u.id,u.email,u.display_name,u.avatar_url FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP AND u.is_active=1`).bind(await hash(token)).first();}
async function challenge(verifier){const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));return btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function validRecord(r){if(!r||typeof r!=='object'||Array.isArray(r))return false;const m=r.marksByWord;if(!m||typeof m!=='object'||Array.isArray(m)||Object.keys(m).length>30000)return false;return Object.entries(m).every(([k,v])=>k.length<=200&&(v==='known'||v==='missed'));}
async function api(req,env,url){const p=url.pathname,method=req.method;
 if(url.origin!==ORIGIN)return json({error:'Use production URL'},400);
 if(method==='POST'&&req.headers.get('Origin')!==ORIGIN)return json({error:'Invalid origin'},403);
 if(p==='/api/auth/google'&&method==='GET'){
  if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET)return json({error:'OAuth credentials missing'},503);
  const state=random(),verifier=random();const params=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:CALLBACK,response_type:'code',scope:'openid email profile',state,code_challenge:await challenge(verifier),code_challenge_method:'S256',prompt:'select_account'});
  return redirect('https://accounts.google.com/o/oauth2/v2/auth?'+params,[cookie(FLOW,state+'.'+verifier,600)]);
 }
 if(p==='/api/auth/google/callback'&&method==='GET'){
  const [state,verifier]=readCookie(req,FLOW).split('.');const clear=cookie(FLOW,'',0);
  if(!state||!verifier||state!==url.searchParams.get('state')||!url.searchParams.get('code'))return redirect('/?auth_error=1',[clear]);
  try{
   const res=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({code:url.searchParams.get('code'),client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:CALLBACK,grant_type:'authorization_code',code_verifier:verifier})});
   if(!res.ok)throw Error('token exchange');const tokens=await res.json();if(!tokens.access_token)throw Error('no token');
   const info=await fetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+tokens.access_token}});if(!info.ok)throw Error('userinfo');const u=await info.json();if(!u.sub||!u.email||u.email_verified!==true)throw Error('unverified identity');
   await env.DB.prepare(`INSERT INTO users(id,google_sub,email,display_name,avatar_url,last_login_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,display_name=excluded.display_name,avatar_url=excluded.avatar_url,updated_at=CURRENT_TIMESTAMP,last_login_at=CURRENT_TIMESTAMP`).bind(crypto.randomUUID(),u.sub,u.email,u.name||null,u.picture||null).run();
   const user=await env.DB.prepare('SELECT id,is_active FROM users WHERE google_sub=?').bind(u.sub).first();if(!user?.is_active)throw Error('disabled');
   const old=readCookie(req,SESSION);if(old)await env.DB.prepare('UPDATE auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=?').bind(await hash(old)).run();
   const token=random();await env.DB.prepare("INSERT INTO auth_sessions(id,user_id,token_hash,expires_at) VALUES(?,?,?,datetime('now','+30 days'))").bind(crypto.randomUUID(),user.id,await hash(token)).run();
   return redirect('/',[clear,cookie(SESSION,token,2592000)]);
  }catch(e){console.error('OAuth callback failed',e.message);return redirect('/?auth_error=1',[clear]);}
 }
 const user=await currentUser(req,env);
 if(p==='/api/auth/me'&&method==='GET')return json({user});
 if(p==='/api/auth/logout'&&method==='POST'){const token=readCookie(req,SESSION);if(token)await env.DB.prepare('UPDATE auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=?').bind(await hash(token)).run();return new Response(null,{status:204,headers:{'Set-Cookie':cookie(SESSION,'',0),'Cache-Control':'no-store'}});}
 if(p==='/api/progress'&&['GET','POST'].includes(method)){
  if(!user)return json({error:'Unauthorized'},401);
  if(req.headers.get('X-Hanyu-User')!==user.id)return json({error:'Account changed'},409);
  const get=async()=>{const row=await env.DB.prepare('SELECT session_json,revision FROM user_sessions WHERE user_id=?').bind(user.id).first();return row?{record:JSON.parse(row.session_json),revision:row.revision}:{record:null,revision:0};};
  if(method==='GET')return json(await get());
  const raw=await req.text();if(raw.length>500000)return json({error:'Too large'},413);let body;try{body=JSON.parse(raw);}catch{return json({error:'Invalid JSON'},400);}
  if(!Number.isSafeInteger(body.revision)||body.revision<0||!validRecord(body.record))return json({error:'Invalid progress'},400);
  const serialized=JSON.stringify(body.record);let result;
  if(body.revision===0)result=await env.DB.prepare('INSERT INTO user_sessions(user_id,session_json,revision) VALUES(?,?,1) ON CONFLICT(user_id) DO NOTHING').bind(user.id,serialized).run();
  else result=await env.DB.prepare('UPDATE user_sessions SET session_json=?,revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND revision=?').bind(serialized,user.id,body.revision).run();
  if(!result.meta.changes)return json(await get(),409);
  return json({revision:body.revision+1});
 }
 return json({error:'Not found'},404);
}
export default {async fetch(req,env){const url=new URL(req.url);if(!url.pathname.startsWith('/api/')||url.pathname==='/api/vocabulary')return vocabularyWorker.fetch(req,env);try{return await api(req,env,url);}catch(e){console.error('API failed',e.message);return json({error:'Service unavailable'},503);}}};
