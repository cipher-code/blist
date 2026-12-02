import {TERMS_VERSION} from '../lib/user-agreement.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {generateKeyPair,exportJWK,SignJWT,createLocalJWKSet} from 'jose';
import {googleAuthRoute,getGoogleUser,verifyGoogleToken} from '../lib/google-auth.mjs';
import {simpleHandle,ADMIN_EMAIL} from '../lib/blist.mjs';
const origin='https://blist.moventis.co.il',clientId='test-client.apps.googleusercontent.com';
const keys=await generateKeyPair('RS256'),jwk={...await exportJWK(keys.publicKey),kid:'blist-google-qa',alg:'RS256',use:'sig'};
const jwks=createLocalJWKSet({keys:[jwk]});
const claims={sub:'google-test-subject',email:'company.qa@gmail.com',email_verified:true};
const jwt=(nonce,extra={},options={})=>new SignJWT({...claims,nonce,...extra}).setProtectedHeader({alg:'RS256',kid:jwk.kid}).setIssuer(options.issuer||'https://accounts.google.com').setAudience(options.audience||clientId).setIssuedAt().setExpirationTime(options.expiration||'5m').sign(keys.privateKey);
function fixture(t){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));
 const prepare=s=>{let args=[];return{bind(...values){args=values;return this},async first(){return sql.prepare(s).get(...args)||null},async all(){return {results:sql.prepare(s).all(...args)}},async run(){const r=sql.prepare(s).run(...args);return {meta:{changes:Number(r.changes)}}}}};
 const env={GOOGLE_CLIENT_ID:clientId,GOOGLE_CLIENT_SECRET:'test-only-secret',DB:{prepare,async batch(items){sql.exec('BEGIN');try{const r=[];for(const item of items)r.push(await item.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}}};
 const requests=[];let tokenClaims={},tokenExtras={},exchangeError=false;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push({url,options});
  if(url==='https://www.googleapis.com/oauth2/v3/certs')return Response.json({keys:[jwk]});
  assert.equal(url,'https://oauth2.googleapis.com/token');
  if(exchangeError)return Response.json({error:'provider_error'},{status:400});
  const flow=sql.prepare('SELECT nonce FROM bl_oauth_flows').get();
  return Response.json({id_token:await jwt(currentNonce,tokenClaims),access_token:'never-store-access-token',...tokenExtras});
 });
 let currentNonce;
 const begin=async(path='/api/auth/google/start',sessionCookie='')=>{
  const response=await googleAuthRoute(new Request(origin+path,{headers:{cookie:sessionCookie}}),env);
  const auth=new URL(response.headers.get('location')),cookie=response.headers.getSetCookie()[0].split(';')[0]+(sessionCookie?'; '+sessionCookie:'');
  currentNonce=auth.searchParams.get('nonce');
  return {response,auth,cookie,state:auth.searchParams.get('state')};
 };
 const complete=flow=>googleAuthRoute(new Request(origin+'/api/auth/google/callback?'+new URLSearchParams({state:flow.state,code:'single-use-test-code'}),{headers:{cookie:flow.cookie}}),env);
 return {env,sql,requests,begin,complete,setClaims:value=>{tokenClaims=value},setTokens:value=>{tokenExtras=value},failExchange:()=>{exchangeError=true}};
}

test('contacts OAuth binds to current account without linking the selected Google identity',async t=>{
 const f=fixture(t),login=await f.complete(await f.begin()),sessionCookie=login.headers.getSetCookie().find(v=>v.startsWith('__Host-blist_session=')).split(';')[0],user=await getGoogleUser(new Request(origin,{headers:{cookie:sessionCookie}}),f.env);
 f.sql.prepare("INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,'active',?)").run(user.id,user.email,'QA','REG-QA','972500000001',new Date().toISOString());
 const flow=await f.begin('/api/auth/google/contacts/start',sessionCookie);assert.match(flow.auth.searchParams.get('scope'),/contacts.readonly/);assert.equal(flow.auth.searchParams.get('access_type'),'offline');
 f.setClaims({sub:'another-google-contact-account',email:'contact-source@gmail.com'});f.setTokens({scope:'openid email https://www.googleapis.com/auth/contacts.readonly',refresh_token:'refresh-private-test'});
 const complete=await f.complete(flow);assert.equal(complete.headers.get('location'),'/?contacts=connected');assert.equal(complete.headers.getSetCookie().some(v=>v.startsWith('__Host-blist_session=')),false);
 const connected=f.sql.prepare('SELECT * FROM bl_google_contacts').get();assert.equal(connected.company,user.id);assert.equal(connected.email,'contact-source@gmail.com');assert.notEqual(connected.refresh,'refresh-private-test');assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_google_users').get().n,1);
 const next=await f.begin('/api/auth/google/contacts/start',sessionCookie);f.sql.prepare('DELETE FROM bl_auth_sessions').run();const rejected=await f.complete(next);assert.equal(rejected.headers.get('location'),'/?contacts_error=failed');
});

test('Google JWT verification rejects wrong issuer, audience, nonce, expiry and unverified email',async()=>{
 assert.equal((await verifyGoogleToken(await jwt('nonce'),clientId,'nonce',jwks)).email,claims.email);
 for(const [extra,options,nonce] of [[{email_verified:false},{},'nonce'],[{}, {audience:'another-app'},'nonce'],[{}, {issuer:'https://attacker.test'},'nonce'],[{}, {expiration:'-1m'},'nonce'],[{}, {},'wrong-nonce']]){
  await assert.rejects(verifyGoogleToken(await jwt('nonce',extra,options),clientId,nonce,jwks));
 }
 const token=await jwt('nonce');await assert.rejects(verifyGoogleToken(token.slice(0,-12)+'AAAAAAAAAAAA',clientId,'nonce',jwks));
});

test('Google authorization uses state, nonce, PKCE and only identity scopes',async t=>{
 const f=fixture(t),flow=await f.begin();
 assert.equal(flow.auth.origin,'https://accounts.google.com');
 assert.equal(flow.auth.searchParams.get('scope'),'openid email');
 assert.equal(flow.auth.searchParams.get('redirect_uri'),origin+'/api/auth/google/callback');
 assert.equal(flow.auth.searchParams.get('code_challenge_method'),'S256');
 assert.ok(flow.auth.searchParams.get('code_challenge'));
 const persisted=f.sql.prepare('SELECT * FROM bl_oauth_flows').get();
 assert.notEqual(persisted.state_hash,flow.state);
 assert.equal(persisted.nonce,flow.auth.searchParams.get('nonce'));
 assert.match(flow.response.headers.getSetCookie()[0],/HttpOnly; Secure; SameSite=Lax/);
 const noCookie=await googleAuthRoute(new Request(origin+'/api/auth/google/callback?state='+flow.state+'&code=fake'),f.env);
 assert.equal(noCookie.headers.get('location'),'/?auth_error=expired');
 assert.equal(f.requests.length,0);
 const mismatch=await googleAuthRoute(new Request(origin+'/api/auth/google/callback?state='+('0'.repeat(64))+'&code=fake',{headers:{cookie:flow.cookie}}),f.env);
 assert.equal(mismatch.headers.get('location'),'/?auth_error=expired');
 assert.equal(f.requests.length,0);
});

test('Google callback creates an opaque revocable session; no ChatGPT identity is accepted',async t=>{
 const f=fixture(t),flow=await f.begin(),response=await f.complete(flow);
 assert.equal(response.headers.get('location'),'/');
 const sessionCookie=response.headers.getSetCookie().find(v=>v.startsWith('__Host-blist_session=')).split(';')[0];
 const req=new Request(origin+'/api/session',{headers:{cookie:sessionCookie}}),user=await getGoogleUser(req,f.env);
 assert.equal(user.email,claims.email);
 assert.match(user.id,/^google:/);
 const session=f.sql.prepare('SELECT * FROM bl_auth_sessions').get();
 assert.notEqual(session.token_hash,sessionCookie.split('=')[1]);
 assert.ok(!JSON.stringify(session).includes('never-store-access-token'));
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_oauth_flows').get().n,0);
 const replay=await f.complete(flow);assert.equal(replay.headers.get('location'),'/?auth_error=expired');
 assert.equal(f.requests.filter(r=>r.url==='https://oauth2.googleapis.com/token').length,1);
 assert.equal(await getGoogleUser(new Request(origin+'/api/session',{headers:{'oai-authenticated-user-id':'admin','oai-authenticated-user-email':ADMIN_EMAIL}}),f.env),null);
 f.sql.prepare("INSERT INTO bl_phone_claims (phone,owner,verified,method,expires) VALUES (?,?,?,'code',?)").run('972500001234',user.id,new Date().toISOString(),Date.now()+1800000);
 const register=await simpleHandle(new Request(origin+'/api/apply',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({acceptTerms:'yes',termsVersion:TERMS_VERSION,name:'Google test company',registration:'QA-20261127',phone:'0500001234'})}),f.env,user);
 assert.equal(register.status,200);
 assert.equal((await simpleHandle(new Request(origin+'/api/registry'),f.env,user)).status,403);
 const crossOrigin=await googleAuthRoute(new Request(origin+'/api/auth/logout',{method:'POST',headers:{cookie:sessionCookie,origin:'https://attacker.test'}}),f.env);
 assert.equal(crossOrigin.status,403);
 assert.ok(await getGoogleUser(req,f.env));
 const logout=await googleAuthRoute(new Request(origin+'/api/auth/logout',{method:'POST',headers:{cookie:sessionCookie,origin}}),f.env);
 assert.equal(logout.status,200);assert.equal(await getGoogleUser(req,f.env),null);
 assert.match(logout.headers.getSetCookie()[0],/Max-Age=0/);
});

test('existing company keeps its ID, reports and verification state after verified Google login',async t=>{
 const f=fixture(t),companyId='legacy-sites-company-id';
 f.sql.prepare('INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,?,?)').run(companyId,claims.email,'Existing company','REG-EXISTING','972500001234','active',new Date().toISOString());
 const response=await f.complete(await f.begin()),sessionCookie=response.headers.getSetCookie()[0].split(';')[0];
 const user=await getGoogleUser(new Request(origin+'/api/session',{headers:{cookie:sessionCookie}}),f.env);
 assert.equal(user.id,companyId);
 const session=await (await simpleHandle(new Request(origin+'/api/session'),f.env,user)).json();
 assert.equal(session.company.status,'active');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_companies').get().n,1);
 const flow=await f.begin();f.setClaims({sub:'different-google-subject'});
 assert.equal((await f.complete(flow)).headers.get('location'),'/?auth_error=failed');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_google_users').get().n,1);
});

test('unverified or non-authoritative email cannot take over a legacy company',async t=>{
 const f=fixture(t);
 f.sql.prepare('INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,?,?)').run('existing','owner@example.test','Existing company','REG-EXISTING','972500001234','active',new Date().toISOString());
 f.setClaims({email:'owner@example.test'});
 assert.equal((await f.complete(await f.begin())).headers.get('location'),'/?auth_error=failed');
 f.setClaims({email:ADMIN_EMAIL,email_verified:false});
 assert.equal((await f.complete(await f.begin())).headers.get('location'),'/?auth_error=failed');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_auth_sessions').get().n,0);
});

test('cancelled, expired and failed provider flows create no session',async t=>{
 const f=fixture(t),flow=await f.begin();
 const cancelled=await googleAuthRoute(new Request(origin+'/api/auth/google/callback?'+new URLSearchParams({state:flow.state,error:'access_denied'}),{headers:{cookie:flow.cookie}}),f.env);
 assert.equal(cancelled.headers.get('location'),'/?auth_error=cancelled');
 const expired=await f.begin();f.sql.prepare('UPDATE bl_oauth_flows SET expires=0').run();
 assert.equal((await f.complete(expired)).headers.get('location'),'/?auth_error=expired');
 const failed=await f.begin();f.failExchange();
 assert.equal((await f.complete(failed)).headers.get('location'),'/?auth_error=failed');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_auth_sessions').get().n,0);
});
