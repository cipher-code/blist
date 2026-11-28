import {createRemoteJWKSet, jwtVerify} from 'jose';
import {CONTACTS_SCOPE,saveGoogleContactsGrant} from './google-contacts.mjs';

const ORIGIN='https://blist.moventis.co.il';
const CALLBACK=ORIGIN+'/api/auth/google/callback';
const SESSION='__Host-blist_session', FLOW='__Host-blist_google';
const GOOGLE_KEYS=createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'));
const encoder=new TextEncoder();
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
const cookie=(name,value,age)=>`${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const cookies=req=>Object.fromEntries((req.headers.get('cookie')||'').split(';').map(v=>v.trim().split('=')).filter(v=>v.length===2));
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
const redirect=(location,values=[])=>{const headers=new Headers({'location':location,'cache-control':'no-store','referrer-policy':'no-referrer'});values.forEach(value=>headers.append('set-cookie',value));return new Response(null,{status:303,headers})};
export const googleConfigured=env=>!!env.GOOGLE_CLIENT_ID&&!!env.GOOGLE_CLIENT_SECRET;
export async function issueSession(req,env,user){
 const token=random(),previous=cookies(req)[SESSION];
 await env.DB.batch([
  env.DB.prepare('DELETE FROM bl_auth_sessions WHERE token_hash=? OR expires<?').bind(previous?await hash(previous):'',Date.now()),
  env.DB.prepare('INSERT INTO bl_auth_sessions (token_hash,user_id,expires,created) VALUES (?,?,?,?)').bind(await hash(token),user.id,Date.now()+7*86400000,new Date().toISOString()),
 ]);
 return cookie(SESSION,token,7*86400);
}

export async function verifyGoogleToken(token,clientId,nonce,keys=GOOGLE_KEYS){
 const {payload}=await jwtVerify(token,keys,{issuer:['https://accounts.google.com','accounts.google.com'],audience:clientId,algorithms:['RS256'],requiredClaims:['sub','email','email_verified','exp','iat','nonce'],maxTokenAge:'10m',clockTolerance:10});
 if(payload.nonce!==nonce||payload.email_verified!==true||typeof payload.sub!=='string'||payload.sub.length>255||typeof payload.email!=='string'||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email))throw new Error('Invalid Google identity');
 return {subject:payload.sub,email:payload.email.toLowerCase(),authoritative:payload.email.toLowerCase().endsWith('@gmail.com')||typeof payload.hd==='string'&&payload.hd.length>0};
}

export async function getGoogleUser(req,env){
 const token=cookies(req)[SESSION];
 if(!token||!/^[a-f0-9]{64}$/.test(token)||!env.DB)return null;
 const session=await env.DB.prepare('SELECT u.id,u.email FROM bl_auth_sessions s JOIN bl_google_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?').bind(await hash(token),Date.now()).first();
 return session?{id:session.id,email:session.email}:null;
}

// Linking is allowed only for Google's authoritative verified email. Once linked,
// the immutable Google subject owns that identity, never an unverified browser field.
async function linkIdentity(env,identity){
 const {subject,email,authoritative}=identity;
 let user=await env.DB.prepare('SELECT id,email FROM bl_google_users WHERE subject=?').bind(subject).first();
 if(user){
  if(user.email!==email)throw new Error('Google account email changed; contact administrator');
  return user;
 }
 const company=await env.DB.prepare('SELECT id FROM bl_companies WHERE lower(email)=?').bind(email).first();
 const emailUser=await env.DB.prepare("SELECT id,subject FROM bl_google_users WHERE email=? AND subject LIKE 'email:%'").bind(email).first();
 if(emailUser){
  if(!authoritative)throw new Error('Existing account requires verified domain ownership');
  await env.DB.prepare('UPDATE bl_google_users SET subject=? WHERE id=? AND subject=?').bind(subject,emailUser.id,emailUser.subject).run();
  return {id:emailUser.id,email};
 }
 if(company&&!authoritative)throw new Error('Existing company requires verified domain ownership');
 const id=company?.id||'google:'+crypto.randomUUID();
 await env.DB.prepare('INSERT INTO bl_google_users (subject,id,email,created) VALUES (?,?,?,?)').bind(subject,id,email,new Date().toISOString()).run();
 user=await env.DB.prepare('SELECT id,email FROM bl_google_users WHERE subject=?').bind(subject).first();
 return user;
}

export async function googleAuthRoute(req,env){
 const url=new URL(req.url),path=url.pathname;
 if(path==='/api/auth/status')return json({provider:env.BLIST_AUTH_PROVIDER==='google'?'google':'chatgpt',google:googleConfigured(env)});
 if(path==='/api/auth/logout'){
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  if(req.headers.get('origin')!==url.origin)return json({error:'Invalid origin'},403);
  const token=cookies(req)[SESSION];
  if(token&&env.DB)await env.DB.prepare('DELETE FROM bl_auth_sessions WHERE token_hash=?').bind(await hash(token)).run();
  const result=json({ok:true});result.headers.append('set-cookie',cookie(SESSION,'',0));result.headers.append('set-cookie',cookie(FLOW,'',0));return result;
 }
 if(!['/api/auth/google/start','/api/auth/google/contacts/start','/api/auth/google/callback'].includes(path))return null;
 if(req.method!=='GET')return json({error:'Method not allowed'},405);
 if(url.origin!==ORIGIN)return redirect(ORIGIN+path+url.search);
 if(!googleConfigured(env)||!env.DB)return redirect('/?auth_error=unavailable');
 if(path.endsWith('/start')){
  const contacts=path==='/api/auth/google/contacts/start',owner=contacts?await getGoogleUser(req,env):null;
  if(contacts){if(!owner)return redirect('/?contacts_error=signin');const company=await env.DB.prepare('SELECT status FROM bl_companies WHERE id=?').bind(owner.id).first();if(owner.email!=='dmitryvnovikoff@gmail.com'&&company?.status!=='active')return redirect('/?contacts_error=access')}
  const state=random(),verifier=random(),nonce=random(),stateHash=await hash(state);
  const challenge=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(verifier))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  const previous=cookies(req)[FLOW];
  await env.DB.batch([
   env.DB.prepare('DELETE FROM bl_oauth_flows WHERE expires<? OR state_hash=?').bind(Date.now(),previous?await hash(previous):''),
   env.DB.prepare('DELETE FROM bl_auth_sessions WHERE expires<?').bind(Date.now()),
   env.DB.prepare('INSERT INTO bl_oauth_flows (state_hash,verifier,nonce,expires,purpose,owner) VALUES (?,?,?,?,?,?)').bind(stateHash,verifier,nonce,Date.now()+600000,contacts?'contacts':'login',owner?.id||null),
  ]);
  const auth=new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:CALLBACK,response_type:'code',scope:contacts?'openid email '+CONTACTS_SCOPE:'openid email',state,nonce,code_challenge:challenge,code_challenge_method:'S256',prompt:contacts?'consent select_account':'select_account',...(contacts?{access_type:'offline'}:{})}).toString();
  return redirect(auth.href,[cookie(FLOW,state,600)]);
 }
 const state=url.searchParams.get('state'),stored=cookies(req)[FLOW];
 if(!state||!stored||state!==stored||!/^[a-f0-9]{64}$/.test(state))return redirect('/?auth_error=expired',[cookie(FLOW,'',0)]);
 // Consume before exchanging the authorization code so a callback cannot replay.
 const flow=await env.DB.prepare('DELETE FROM bl_oauth_flows WHERE state_hash=? AND expires>? RETURNING verifier,nonce,purpose,owner').bind(await hash(state),Date.now()).first();
 if(!flow)return redirect('/?auth_error=expired',[cookie(FLOW,'',0)]);
 if(url.searchParams.has('error'))return redirect(flow.purpose==='contacts'?'/?contacts_error=cancelled':'/?auth_error=cancelled',[cookie(FLOW,'',0)]);
 const code=url.searchParams.get('code');
 if(!code||code.length>4096)return redirect('/?auth_error=failed',[cookie(FLOW,'',0)]);
 try{
  if(flow.purpose==='contacts'){const current=await getGoogleUser(req,env),company=current?await env.DB.prepare('SELECT status FROM bl_companies WHERE id=?').bind(current.id).first():null;if(!current||current.id!==flow.owner||current.email!=='dmitryvnovikoff@gmail.com'&&company?.status!=='active')throw new Error('Contact owner session changed')}
  const exchanged=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:CALLBACK,code,code_verifier:flow.verifier,grant_type:'authorization_code'}),signal:AbortSignal.timeout(10000)});
  if(!exchanged.ok)throw new Error('Google rejected code exchange');
  const tokens=await exchanged.json();
  const identity=await verifyGoogleToken(tokens.id_token,env.GOOGLE_CLIENT_ID,flow.nonce);
  if(flow.purpose==='contacts'){await saveGoogleContactsGrant(env,flow.owner,identity.email,tokens);return redirect('/?contacts=connected',[cookie(FLOW,'',0)])}
  const user=await linkIdentity(env,identity),token=random(),previous=cookies(req)[SESSION];
  await env.DB.batch([
   env.DB.prepare('DELETE FROM bl_auth_sessions WHERE token_hash=?').bind(previous?await hash(previous):''),
   env.DB.prepare('INSERT INTO bl_auth_sessions (token_hash,user_id,expires,created) VALUES (?,?,?,?)').bind(await hash(token),user.id,Date.now()+7*86400000,new Date().toISOString()),
  ]);
  return redirect('/',[cookie(SESSION,token,7*86400),cookie(FLOW,'',0)]);
 }catch{
  // Do not log provider responses, tokens, authorization codes or document data.
  return redirect(flow.purpose==='contacts'?'/?contacts_error=failed':'/?auth_error=failed',[cookie(FLOW,'',0)]);
 }
}
