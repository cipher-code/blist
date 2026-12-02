import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {emailAuthRoute} from '../lib/email-auth.mjs';
import {getGoogleUser} from '../lib/google-auth.mjs';
import {pinHash} from '../lib/company-pin.mjs';
const origin='https://blist.moventis.co.il';
function fixture(t){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const f of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../drizzle/'+f,import.meta.url),'utf8'));
 const prepare=s=>{let args=[];return{bind(...v){args=v;return this},async first(){return sql.prepare(s).get(...args)||null},async run(){return{meta:{changes:Number(sql.prepare(s).run(...args).changes)}}}}};
 const env={BLIST_MAIL_PASSWORD:'fixture-only',DB:{prepare,async batch(items){sql.exec('BEGIN');try{const r=[];for(const item of items)r.push(await item.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}}};
 const messages=[];let failSend=false,submissions=0;
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  if(url.endsWith('/.well-known/jmap'))return Response.json({apiUrl:'https://mail.simbridge24.com/jmap/',primaryAccounts:{'urn:ietf:params:jmap:mail':'account'}});
  assert.equal(url,'https://mail.simbridge24.com/jmap/');const [method,args]=JSON.parse(options.body).methodCalls[0];
  let result;
  if(method==='Identity/get')result={list:[{id:'sender',email:'blist@moventis.co.il'}]};
  if(method==='Mailbox/get')result={list:[{id:'draft',role:'drafts'}]};
  if(method==='Email/set'){messages.push(args.create.message);result={created:{message:{id:'message'}}}}
  if(method==='EmailSubmission/set'){submissions++;if(failSend)throw Error('uncertain');result={created:{send:{id:'submission'}}}}
  return Response.json({methodResponses:[[method,result,'c']]});
 });
 const call=(path,body={},cookie='',requestOrigin=origin)=>emailAuthRoute(new Request(origin+'/api/'+path,{method:'POST',headers:{origin:requestOrigin,'content-type':'application/json',cookie,'cf-connecting-ip':'192.0.2.1'},body:JSON.stringify(body)}),env);
 const begin=async()=>{const r=await call('auth/email/request',{email:'fixture@example.com'});assert.equal(r.status,200);const data=await r.json();return{challenge:data.challenge,code:messages.at(-1).bodyValues.text.value.match(/\d{6}/)[0]}};
 const login=async()=>{const flow=await begin(),r=await call('auth/email/verify',flow);assert.equal(r.status,200);return r.headers.getSetCookie()[0].split(';')[0]};
 t.after(()=>sql.close());return{sql,env,messages,call,begin,login,failSend:()=>{failSend=true},submissions:()=>submissions};
}
test('email code creates a revocable session, is hashed and single use; registration is pending',async t=>{
 const f=fixture(t),flow=await f.begin(),row=f.sql.prepare('SELECT * FROM bl_email_challenges').get();
 assert.notEqual(row.hash,flow.code);assert.ok(!JSON.stringify(row).includes(flow.code));
 const r=await f.call('auth/email/verify',flow);assert.equal(r.status,200);const cookie=r.headers.getSetCookie()[0].split(';')[0];
 assert.match(r.headers.getSetCookie()[0],/HttpOnly; Secure; SameSite=Lax/);
 const user=await getGoogleUser(new Request(origin,{headers:{cookie}}),f.env);assert.equal(user.email,'fixture@example.com');
 assert.equal((await f.call('auth/email/verify',flow)).status,400);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_companies').get().n,0);
 assert.equal(f.submissions(),1);
});
test('email verification enforces expiry, five attempts, resend limits and same origin',async t=>{
 const f=fixture(t),flow=await f.begin();
 assert.equal((await f.call('auth/email/request',{email:'fixture@example.com'})).status,429);
 for(let i=0;i<5;i++)assert.equal((await f.call('auth/email/verify',{...flow,code:flow.code==='000000'?'999999':'000000'})).status,400);
 assert.equal((await f.call('auth/email/verify',flow)).status,400);
 f.sql.prepare('UPDATE bl_email_challenges SET attempts=0,expires=0').run();
 assert.equal((await f.call('auth/email/verify',flow)).status,400);
 assert.equal((await f.call('auth/email/request',{email:'other@example.com'},'','https://attacker.test')).status,403);
});
test('email login preserves an existing Google company identity',async t=>{
 const f=fixture(t);
 f.sql.prepare('INSERT INTO bl_google_users VALUES (?,?,?,?)').run('google-sub','existing-company','fixture@example.com',new Date().toISOString());
 const cookie=await f.login(),user=await getGoogleUser(new Request(origin,{headers:{cookie}}),f.env);
 assert.equal(user.id,'existing-company');assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_google_users').get().n,1);
});
test('PIN recovery uses stored company email and resets once without old PIN',async t=>{
 const f=fixture(t),cookie=await f.login(),user=await getGoogleUser(new Request(origin,{headers:{cookie}}),f.env);
 f.sql.prepare('INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,?,?)').run(user.id,user.email,'Fixture','QA-EMAIL','972500000000','active',new Date().toISOString());
 f.sql.prepare('INSERT INTO bl_company_pins (company,salt,hash) VALUES (?,?,?)').run(user.id,'old','old-hash');
 const recovered=await f.call('company/pin/recover',{email:'attacker@example.com'},cookie);assert.equal(recovered.status,200);
 const message=f.messages.at(-1);assert.equal(message.to[0].email,user.email);assert.equal(message.subject,'BList — איפוס קוד PIN');assert.match(message.bodyValues.text.value,/קוד PIN חדש/);
 const token=message.bodyValues.text.value.match(/reset-pin#([^\s]+)/)[1];
 assert.ok(!JSON.stringify(f.sql.prepare("SELECT * FROM bl_email_challenges WHERE purpose='pin'").get()).includes(token.split('.')[1]));
 const body={token,pin:'2468',confirmPin:'2468'};
 assert.equal((await f.call('auth/pin/reset',{...body,confirmPin:'1111'})).status,400);
 assert.equal((await f.call('auth/pin/reset',body)).status,200);
 const pin=f.sql.prepare('SELECT * FROM bl_company_pins').get();assert.equal(pin.digits,4);assert.equal(pin.hash,await pinHash('2468',pin.salt));
 assert.equal((await f.call('auth/pin/reset',body)).status,400);
});
test('blocked companies and expired PIN links cannot reset PIN; anonymous requests cannot send recovery',async t=>{
 const f=fixture(t);assert.equal((await f.call('company/pin/recover')).status,401);
 const cookie=await f.login(),user=await getGoogleUser(new Request(origin,{headers:{cookie}}),f.env);
 f.sql.prepare('INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,?,?)').run(user.id,user.email,'Fixture','QA-EMAIL','972500000000','active',new Date().toISOString());
 await f.call('company/pin/recover',{},cookie);const token=f.messages.at(-1).bodyValues.text.value.match(/reset-pin#([^\s]+)/)[1],body={token,pin:'2468',confirmPin:'2468'};
 f.sql.prepare("UPDATE bl_companies SET status='suspended'").run();
 assert.equal((await f.call('auth/pin/reset',body)).status,400);
 assert.equal((await f.call('company/pin/recover',{},cookie)).status,403);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_company_pins').get().n,0);
});
test('uncertain mail submission is not retried and its code is invalidated',async t=>{
 const f=fixture(t);f.failSend();assert.equal((await f.call('auth/email/request',{email:'fixture@example.com'})).status,502);
 assert.equal(f.submissions(),1);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_email_challenges').get().n,0);
});

test('service sign-in and PIN recovery emails use Hebrew regardless of requested UI language',async t=>{
 const f=fixture(t);
 for(const lang of ['ru','en','he']){const r=await f.call('auth/email/request',{email:lang+'@example.test',lang});assert.equal(r.status,200);const m=f.messages.at(-1);assert.equal(m.subject,'BList — קוד כניסה');assert.match(m.bodyValues.text.value,/קוד הכניסה/);assert.doesNotMatch(m.bodyValues.text.value,/Код входа|Your sign-in/)}
});
