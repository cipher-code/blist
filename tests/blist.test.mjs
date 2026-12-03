import {TERMS_VERSION} from '../lib/user-agreement.mjs';
import {supportAnswer,supportArticles} from '../lib/support-knowledge.mjs';
import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync,readdirSync} from 'node:fs';
import {simpleHandle,handleMcp,sendDailyDigest,ADMIN_EMAIL,prepareDigest,claimEmail,finishEmail,localDay,dayStart} from '../lib/blist.mjs';
import {invitationPhone} from '../lib/sms-import.mjs';
import {parseContactFile,importBirthday,phoneContacts} from '../lib/contact-import.mjs';
import {hasProfanity} from '../lib/profanity.mjs';
import {sealContactToken,syncGoogleContacts,saveGoogleContactsGrant,CONTACTS_SCOPE} from '../lib/google-contacts.mjs';
const admin={id:'admin',email:ADMIN_EMAIL},a={id:'a',email:'company-a@example.test'},b={id:'b',email:'company-b@example.test'},outsider={id:'outsider',email:'unverified@example.test'};
const yesterday=()=>new Date(new Date(localDay()+'T12:00:00Z').valueOf()-86400000).toISOString().slice(0,10);

const smsPath='admin/simbridge';
test('only a phone verified for another company blocks registration, SMS verification and profile changes',async t=>{
 const f=fixture(),sent=mockSms(t,f);f.env.fixtureAutoPhoneProof=false;await connectSms(f);
 f.sql.prepare("INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,'active',?)").run(a.id,a.email,'Unverified legacy company','LEGACY-123','972501112233',new Date().toISOString());
 const groupId=crypto.randomUUID();await f.call(smsPath+'/groups',{id:groupId,name:'Numbers'},admin);await f.call(smsPath+'/group/members',{id:groupId,items:[{phone:'0501112233'}]},admin);
 assert.equal((await f.call(smsPath+'/group?id='+groupId,undefined,admin)).data.rows[0].registered,1);
 const challenge=await f.call('phone/request',{phone:'0501112233'},outsider);assert.equal(challenge.status,200,JSON.stringify(challenge.data));const code=sent.at(-1).message.match(/BList: (\d{6})/)[1];
 assert.equal((await f.call('phone/verify',{id:challenge.data.id,phone:'+972 50-111-2233',code},outsider)).status,200);
 assert.equal((await f.call('apply',{name:'Verified owner',registration:'VERIFIED-123',phone:'0501112233'},outsider)).status,200);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_companies WHERE phone=? AND phone_verified IS NOT NULL').get('972501112233').n,1);
 assert.equal((await f.call(smsPath+'/group?id='+groupId,undefined,admin)).data.rows[0].registered,1);
 assert.equal((await f.call('phone/request',{phone:'0501112233'},a)).status,409);
 assert.equal((await f.call('apply',{name:'Duplicate owner',registration:'DUPLICATE-123',phone:'00972501112233'},b)).status,409);
 f.sql.prepare("INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,'active',?)").run(b.id,b.email,'Different company','DIFFERENT-123','972502223344',new Date().toISOString());
 assert.equal((await f.call('company/profile',{name:'Different company',phone:'+972501112233',website:'',socialLinks:[]},b)).status,409);
 assert.equal((await f.call('phone/verify',{id:challenge.data.id,phone:'0501112233',code},b)).status,409);
 assert.equal(f.sql.prepare('SELECT phone FROM bl_companies WHERE id=?').get(b.id).phone,'972502223344');
});
test('SMS group imports exclude normalized phones in any group and verified companies, including stale previews',async()=>{
 const f=fixture(),first=crypto.randomUUID(),second=crypto.randomUUID();
 for(const [id,name] of [[first,'First'],[second,'Second']])assert.equal((await f.call(smsPath+'/groups',{id,name},admin)).status,200);
 const add=async(id,items)=>(await f.call(smsPath+'/group/members',{id,items},admin)).data;
 assert.equal((await add(first,[{phone:'0501112233',name:'Original'}])).added,1);
 const check=await f.call(smsPath+'/group/check',{items:[{phone:'00972501112233'},{phone:'0502223344'}]},admin);assert.deepEqual(check.data.excluded.map(r=>r.phone),['+972501112233']);
 assert.equal((await f.call(smsPath+'/group/check',{items:[]},outsider)).status,403);
 await f.call(smsPath+'/groups',{id:first,name:'First',archived:true},admin);
 const r=await add(second,[{phone:'+972 50-111-2233',name:'Duplicate'},{phone:'0502223344',name:'New'}]);assert.equal(r.added,1);assert.equal(r.excluded,1);
 assert.equal((await add(second,[{phone:'0502223344',name:'Overwrite'}])).added,0);
 assert.equal((await f.call(smsPath+'/group?id='+second,undefined,admin)).data.rows[0].name,'New');
 await f.call('apply',{name:'Verified',registration:'GROUP-PROOF',phone:'0503334455'},a);
 assert.equal((await add(second,[{phone:'0503334455'}])).excluded,1);
 assert.equal((await f.call(smsPath+'/group/check',{items:[{phone:'0503334455'}]},admin)).data.excluded.length,1);
 await f.call(smsPath+'/group/members',{id:second,remove:true,items:[{phone:'0502223344'}]},admin);
 assert.equal((await f.call(smsPath+'/group?id='+second,undefined,admin)).data.rows.length,0);
 assert.equal((await add(second,[{phone:'0502223344'}])).added,1);
});

test('SMS campaigns reject foreign and landline phones, enforce prefix and skip old pending foreign destinations',async t=>{
 const f=fixture(),sent=mockSms(t,f);await connectSms(f);
 for(const phone of ['+12025550123','+97221112222'])assert.equal((await f.call(smsPath+'/campaign',smsCampaign({recipients:[{phone}]}),admin)).status,400);
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({prefix:'053',recipients:[{phone:'0501112233'}]}),admin)).status,400);
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({prefix:0}),admin)).status,400);
 const payload=smsCampaign({prefix:'053',recipients:[{phone:'00972531112233'}]});const r=await f.call(smsPath+'/campaign',payload,admin);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal((await f.call(smsPath+'/campaign',payload,admin)).data.duplicate,true);
 await f.call(smsPath+'/send',{id:r.data.id},admin);assert.equal(sent.length,1);assert.equal(sent[0].phoneNumber,'+972531112233');
 const old=await f.call(smsPath+'/campaign',smsCampaign(),admin);assert.equal(old.status,200);f.sql.prepare('UPDATE bl_sms_recipients SET phone=? WHERE campaign=?').run('+12025550123',old.data.id);
 assert.equal((await f.call(smsPath+'/send',{id:old.data.id},admin)).data.remaining,0);assert.equal(sent.length,1);assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients WHERE campaign=?').get(old.data.id).status,'skipped');
 f.env.fixtureAutoPhoneProof=false;assert.equal((await f.call('phone/request',{phone:'+12025550123'},outsider)).status,400);assert.equal(sent.length,1);
});

test('company registration, phone proof and profile reject foreign or landline numbers even with a pre-existing claim',async()=>{
 const f=fixture();await f.apply();
 for(const phone of ['+12025550123','+97221112222']){
  assert.equal((await f.call('apply',{name:'Foreign company',registration:'FOREIGN-123',phone},outsider)).status,400);
  for(const route of ['phone/status','phone/request','phone/verify'])assert.equal((await f.call(route,{phone,code:'123456',id:crypto.randomUUID()},outsider)).status,400);
  assert.equal((await f.call('company/profile',{name:'Existing company',phone,website:'',socialLinks:[]})).status,400);
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_companies WHERE id=?').get(outsider.id).n,0);
 assert.equal((await f.call('apply',{name:'Israeli company',registration:'ISRAEL-123',phone:'0531234567'},outsider)).status,200);
 assert.equal(f.sql.prepare('SELECT phone FROM bl_companies WHERE id=?').get(outsider.id).phone,'972531234567');
});

test('browser service language is saved per account, SMS and daily digests follow it, unsupported locales use English',async t=>{
 const f=fixture(),sent=mockSms(t,f);await connectSms(f);
 for(const [who,lang,phone,match] of [[a,'ru','0501112233',/код подтверждения/],[b,'he','0531112233',/קוד אימות/],[outsider,'fr','0541112233',/phone verification/]]){assert.equal((await f.call('phone/request',{phone,lang},who)).status,200);assert.match(sent.at(-1).message,match)}
 for(const [who,lang] of [[a,'ru'],[b,'he'],[outsider,'fr']]){await f.apply(who);assert.equal((await f.call('language',{lang},who)).data.language,lang==='fr'?'en':lang)}
 assert.equal((await f.call('language',{lang:'he'},null)).status,401);
 const e=await f.entry();f.sql.prepare('UPDATE bl_entries SET approved=? WHERE id=?').run(yesterday()+'T12:00:00Z',e.id);const digest=await prepareDigest(f.env);
 for(const pending of digest.pending){const mail=await claimEmail(f.env,pending.id);assert.equal(mail.claimed,true);assert.match(mail.subject,pending.id.endsWith(':'+a.id)?/Новые записи/:pending.id.endsWith(':'+b.id)?/רשומות חדשות/:/New records/)}
 assert.equal((await f.call('apply',{name:'Browser company',registration:'BROWSER-REG',phone:'0581234567',lang:'he'},{id:'browser',email:'browser@example.test'})).status,200);assert.equal(f.sql.prepare('SELECT value FROM bl_settings WHERE key=?').get('service-language:browser').value,'he');
});

test('SMS group lifecycle supports empty groups, rename, preserved settings, archive and restoration',async()=>{
 const f=fixture(),id=crypto.randomUUID();assert.equal((await f.call(smsPath+'/groups',{id,name:'Empty',skipDocuments:false},admin)).status,200);
 assert.equal((await f.call(smsPath+'/group?id='+id,undefined,admin)).data.rows.length,0);
 await f.call(smsPath+'/groups',{id,name:'Renamed'},admin);let group=(await f.call(smsPath+'/groups',undefined,admin)).data.find(g=>g.id===id);assert.equal(group.name,'Renamed');assert.equal(group.skip_documents,0);
 await f.call(smsPath+'/group/members',{id,items:[{name:'Example',phone:'0531234567'}]},admin);await f.call(smsPath+'/groups',{id,name:'Renamed',archived:true},admin);
 assert.equal((await f.call(smsPath+'/groups?archived=1',undefined,admin)).data.find(g=>g.id===id).total,1);assert.equal((await f.call(smsPath+'/group?id='+id,undefined,admin)).status,404);
 await f.call(smsPath+'/groups',{id,name:'Restored',archived:false},admin);group=(await f.call(smsPath+'/groups',undefined,admin)).data.find(g=>g.id===id);assert.equal(group.skip_documents,0);assert.equal(group.total,1);
});
test('administrator reset clears only current daily SMS counters and is audited',async()=>{
 const f=fixture(),day=localDay(),utc=String(Math.floor(Date.now()/86400000));for(const id of ['phone-code:a:'+day,'sms-phone:hash:'+utc,'search-day:a:'+day,'email-daily:a:'+day,'phone-verify:a:'+day,'phone-code:a:2000-01-01','sms-ip:hash:123'])f.sql.prepare('INSERT INTO bl_limits(id,count) VALUES (?,5)').run(id);
 assert.equal((await f.call('admin/sms-limits/reset',{},a)).status,403);const r=await f.call('admin/sms-limits/reset',{},admin);assert.equal(r.data.reset,2);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_limits').get().n,5);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='sms_daily_limits_reset'").get().n,1);
});

test('SMS groups persist normalized members, enforce membership, and activate a phone only after OTP and a trusted campaign',async t=>{
 const f=fixture(),sends=mockSms(t,f);f.env.fixtureAutoPhoneProof=false;await connectSms(f);
 assert.equal((await f.call(smsPath+'/groups',undefined,outsider)).status,403);
 const groupId=crypto.randomUUID();assert.equal((await f.call(smsPath+'/groups',{id:groupId,name:'Перевозчики'},admin)).status,200);
 assert.equal((await f.call(smsPath+'/groups',undefined,admin)).data.find(g=>g.id===groupId).skip_documents,1);
 const items=[{phone:'0501112233',name:'One'},{phone:'+972501112233',name:'Duplicate'},{phone:'0502223344',name:'Two'}];
 assert.equal((await f.call(smsPath+'/group/members',{id:groupId,items},admin)).status,200);
 await f.call(smsPath+'/group/members',{id:groupId,items},admin);assert.equal((await f.call(smsPath+'/group?id='+groupId,undefined,admin)).data.rows.length,2);
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({groupId,recipients:[{phone:'0503334455'}]}),admin)).status,400);
 const c=await f.call(smsPath+'/campaign',smsCampaign({groupId,recipients:items.filter((_,i)=>i!==1)}),admin);assert.equal(c.status,200,JSON.stringify(c.data));await f.call(smsPath+'/send',{id:c.data.id},admin);
 const body={name:'Verified company',registration:'SMS-GROUP-123',phone:sends[0].phoneNumber};assert.ok(sends[0].message.includes('https://blist.moventis.co.il/'));assert.ok(!sends[0].message.includes('/i/'));
 assert.equal((await f.call('apply',body,outsider)).status,400);
 const otp=await f.call('phone/request',{phone:body.phone},outsider);assert.equal(otp.status,200);const code=sends.at(-1).message.match(/BList: (\d{6})/)[1];const proof=await f.call('phone/verify',{id:otp.data.id,phone:body.phone,code},outsider);assert.equal(proof.data.skipDocuments,true);
 assert.equal((await f.call('apply',body,outsider)).status,200);assert.equal((await f.call('session',undefined,outsider)).data.company.status,'active');
 assert.equal((await f.call('apply',{...body,registration:'OTHER-REG'},b)).status,409);
 const registered=(await f.call(smsPath+'/group?id=registered',undefined,admin)).data.rows;assert.equal(registered.length,1);assert.equal(registered[0].phone,body.phone);
 const notice=await f.call(smsPath+'/campaign',smsCampaign({groupId:'registered',recipients:registered,message:'Новости BList'}),admin);assert.equal(notice.status,200);await f.call(smsPath+'/send',{id:notice.data.id},admin);assert.equal(sends.at(-1).message,'Новости BList');
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({groupId,recipients:[{phone:body.phone}]}),admin)).status,400);
 await f.call(smsPath+'/groups',{id:groupId,name:'Перевозчики',skipDocuments:false},admin);
 const second=sends.slice(0,2).find(r=>r.phoneNumber!==body.phone).phoneNumber,otp2=await f.call('phone/request',{phone:second},b),code2=sends.at(-1).message.match(/BList: (\d{6})/)[1];await f.call('phone/verify',{id:otp2.data.id,phone:second,code:code2},b);
 assert.equal((await f.call('apply',{...body,phone:second,registration:'SMS-GROUP-456'},b)).status,200);assert.equal((await f.call('session',undefined,b)).data.company.status,'pending');

});
test('SMS group invitations skip newly registered recipients and archived groups cannot send',async t=>{
 const f=fixture(),sent=mockSms(t,f);await connectSms(f);const groupId=crypto.randomUUID();await f.call(smsPath+'/groups',{id:groupId,name:'Later'},admin);await f.call(smsPath+'/group/members',{id:groupId,items:[{phone:'0501112233'}]},admin);
 const c=await f.call(smsPath+'/campaign',smsCampaign({groupId}),admin);assert.equal(c.status,200);
 await f.call('apply',{name:'Joined before send',registration:'LATER-123',phone:'0501112233'},outsider);await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(sent.length,0);assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients').get().status,'skipped');
 await f.call(smsPath+'/groups',{id:groupId,name:'Later',archived:true},admin);assert.equal((await f.call(smsPath+'/group?id='+groupId,undefined,admin)).status,404);assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).status,400);
});
test('SMS code verification is owner-bound, throttled, expiring and blocks duplicate company phones',async t=>{
 const f=fixture(),sent=mockSms(t,f);f.env.fixtureAutoPhoneProof=false;await connectSms(f);const body={name:'Code company',registration:'OTP-123456',phone:'0501112233'};
 assert.equal((await f.call('apply',body,outsider)).status,400);assert.equal((await f.call('phone/request',{phone:body.phone},null)).status,401);
 const r=await f.call('phone/request',{phone:body.phone},outsider);assert.equal(r.status,200,JSON.stringify(r.data));const code=sent.at(-1).message.match(/BList: (\d{6})/)[1];assert.notEqual(f.sql.prepare('SELECT hash FROM bl_phone_challenges').get().hash,code);
 assert.equal((await f.call('phone/request',{phone:body.phone},outsider)).status,429);
 assert.equal((await f.call('phone/verify',{phone:body.phone,id:r.data.id,code},b)).status,400);
 assert.equal((await f.call('phone/verify',{phone:body.phone,id:r.data.id,code:code==='111111'?'222222':'111111'},outsider)).status,400);
 assert.equal((await f.call('phone/verify',{phone:body.phone,id:r.data.id,code},outsider)).status,200);
 assert.equal((await f.call('phone/verify',{phone:body.phone,id:r.data.id,code},outsider)).status,400);
 assert.equal((await f.call('apply',body,outsider)).status,200);assert.ok((await f.call('session',undefined,outsider)).data.company.phone_verified);
 assert.equal((await f.call('apply',{...body,registration:'OTP-654321'},b)).status,409);assert.equal((await f.call('phone/request',{phone:body.phone},b)).status,409);
 const before=sent.length;assert.equal((await f.call('phone/request',{phone:'0507778899'},a,{'origin':'https://evil.test'})).status,403);assert.equal(sent.length,before);
 const expired=await f.call('phone/request',{phone:'0507778899'},a);assert.equal(expired.status,200);const code2=sent.at(-1).message.match(/BList: (\d{6})/)[1];f.sql.prepare('UPDATE bl_phone_challenges SET expires=0 WHERE id=?').run(expired.data.id);assert.equal((await f.call('phone/verify',{phone:'0507778899',id:expired.data.id,code:code2},a)).status,400);
});
test('SMS corporate token discovers its authorized company and preserves workspace for every request',async t=>{
 const f=fixture();f.env.GOOGLE_CLIENT_SECRET='fixture';let multiple=false;const sent=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  if(String(url).endsWith('/workspaces'))return Response.json({items:multiple?[{id:'company-1',name:'One'},{id:'company-2',name:'Two'}]:[{id:'company-1',name:'One'}]});
  if(!opts.headers['X-Workspace-Id'])return new Response('',{status:400});
  assert.equal(opts.headers['X-Workspace-Id'],'company-1');
  if(String(url).endsWith('/devices'))return Response.json({items:[{id:'device-a',name:'Phone',online:true}]});
  const b=JSON.parse(opts.body);sent.push(b);return Response.json({id:'remote-'+b.externalId,status:'queued'});
 });
 await connectSms(f);const status=await f.call(smsPath,undefined,admin);assert.equal(status.data.reachable,true);assert.equal(status.data.workspaceName,'One');
 const campaign=await f.call(smsPath+'/campaign',smsCampaign(),admin);assert.equal(campaign.status,200);await f.call(smsPath+'/send',{id:campaign.data.id},admin);assert.equal(sent.length,1);
 await f.call(smsPath+'/disconnect',{},admin);multiple=true;
 const pick=await f.call(smsPath+'/connect',{apiKey:'fixture-company-api-key-1234'},admin);assert.equal(pick.data.needsWorkspace,true);assert.equal(pick.data.workspaces.length,2);assert.equal((await f.call(smsPath,undefined,admin)).data.connected,false);
 assert.equal((await f.call(smsPath+'/connect',{apiKey:'fixture-company-api-key-1234',workspaceId:'foreign'},admin)).status,403);
 assert.equal((await f.call(smsPath+'/connect',{apiKey:'fixture-company-api-key-1234',workspaceId:'company-1'},admin)).status,200);
});
test('SMS chooses the reserved device only for unsent messages and remembers sender choices',async t=>{
 const f=fixture();f.env.GOOGLE_CLIENT_SECRET='fixture';let mainOnline=true,backupOnline=true;const sent=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(opts.redirect,'manual');
  if(String(url).endsWith('/devices'))return Response.json({items:[{id:'device-a',name:'Primary',online:mainOnline},{id:'backup',name:'Backup',online:backupOnline}]});
  sent.push(JSON.parse(opts.body));mainOnline=false;return Response.json({id:'remote-'+sent.length,status:'queued'});
 });
 assert.equal((await f.call(smsPath+'/connect',{apiKey:'Bearer fixture-company-api-key-1234'},admin)).status,200);
 assert.equal((await f.call(smsPath+'/devices',{primary:'device-a',fallback:'foreign'},admin)).status,400);
 assert.equal((await f.call(smsPath+'/devices',{primary:'device-a',fallback:'device-a'},admin)).status,400);
 assert.equal((await f.call(smsPath+'/devices',{primary:'device-a',fallback:'backup'},admin)).status,200);
 assert.deepEqual((await f.call(smsPath,undefined,admin)).data.senders,{primary:'device-a',fallback:'backup'});
 const form=smsCampaign({fallbackDeviceId:'backup',recipients:[{phone:'0501112233'},{phone:'0502223344'},{phone:'0503334455'}]}),c=await f.call(smsPath+'/campaign',form,admin);assert.equal(c.status,200);
 assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).status,200);
 assert.deepEqual(sent.map(x=>x.deviceId),['device-a','backup','backup']);assert.equal(new Set(sent.map(x=>x.externalId)).size,3);
 const rows=(await f.call(smsPath+'/campaign?id='+c.data.id,undefined,admin)).data.recipients;assert.deepEqual(rows.map(x=>x.device_name).sort(),['Backup','Backup','Primary']);
 await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(sent.length,3);
 const fallbackOnly=await f.call(smsPath+'/campaign',smsCampaign({fallbackDeviceId:'backup'}),admin);assert.equal(fallbackOnly.status,200);
 backupOnline=false;assert.equal((await f.call(smsPath+'/send',{id:fallbackOnly.data.id},admin)).status,400);assert.equal(sent.length,3);assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients WHERE campaign=?').get(fallbackOnly.data.id).status,'pending');
});
test('SMS rejects redirect responses without following or storing the credential',async t=>{
 const f=fixture();f.env.GOOGLE_CLIENT_SECRET='fixture';let calls=0;
 t.mock.method(globalThis,'fetch',async(_url,opts)=>{calls++;assert.equal(opts.redirect,'manual');return new Response('',{status:302,headers:{location:'https://untrusted.example'}})});
 const r=await f.call(smsPath+'/connect',{apiKey:'fixture-company-api-key-1234'},admin);assert.equal(r.status,502);assert.match(r.data.error,/перенаправление/);assert.equal(calls,1);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_settings WHERE key='simbridge_connection'").get().n,0);
});
function mockSms(t,f,{offline=false,uncertain=false,onDevices=()=>{}}={}){
 f.env.GOOGLE_CLIENT_SECRET='fixture-sms-encryption';const sends=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.ok(String(url).startsWith('https://api.simbridge24.com/v1/'));assert.equal(opts.redirect,'manual');
  assert.equal(opts.headers['x-api-key'],'fixture-company-api-key-1234');
  if(String(url).endsWith('/devices')){await onDevices();return Response.json({items:[{id:'device-a',name:'Test phone',online:!offline}]})}
  if(String(url).endsWith('/sms/send')){const body=JSON.parse(opts.body);sends.push(body);assert.equal(opts.headers['Idempotency-Key'],body.externalId);if(uncertain)throw new Error('network');return Response.json({id:'remote-'+body.externalId,status:'queued'},{status:202})}
  return Response.json({id:String(url).split('/').at(-1),status:'delivered'});
 });return sends;
}
const smsCampaign=(extra={})=>({intervalSeconds:0,requestId:crypto.randomUUID(),deviceId:'device-a',message:'Приглашаем {компания}: {ссылка}',recipients:[{phone:'0501112233',name:'Test company'}],...extra});
async function connectSms(f){assert.equal((await f.call(smsPath+'/connect',{apiKey:'fixture-company-api-key-1234'},admin)).status,200)}
test('SMS module guards all routes before external access and encrypts company key',async t=>{
 const f=fixture();await f.apply();let accesses=0;t.mock.method(globalThis,'fetch',async()=>{accesses++;return Response.json({items:[]})});
 for(const u of [a,outsider,null])for(const p of ['', '/connect','/campaign','/send','/settings','/disconnect','/sync'])assert.ok([401,403].includes((await f.call(smsPath+p,p?{}:undefined,u)).status));assert.equal(accesses,0);
 f.env.GOOGLE_CLIENT_SECRET='fixture';await connectSms(f);
 assert.ok(!f.sql.prepare("SELECT value FROM bl_settings WHERE key='simbridge_connection'").get().value.includes('fixture-company-api-key-1234'));
 assert.ok(!JSON.stringify((await f.call(smsPath,undefined,admin)).data).includes('fixture-company-api-key-1234'));
 assert.equal((await f.call(smsPath+'/connect',{apiKey:'fixture-company-api-key-1234'},admin,{origin:'https://evil.example'})).status,403);
 await f.call(smsPath+'/disconnect',{},admin);assert.equal((await f.call(smsPath,undefined,admin)).data.connected,false);
});
test('SMS campaign validates recipients, preserves idempotency and does not send while preparing',async t=>{
 const f=fixture(),sends=mockSms(t,f);await connectSms(f);
 for(const recipients of [[{phone:'text'}],[{phone:'0501112233'},{phone:'+972501112233'}],[],Array.from({length:501},()=>({phone:'0501112233'}))])assert.equal((await f.call(smsPath+'/campaign',smsCampaign({recipients}),admin)).status,400);
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({deviceId:'foreign-device'}),admin)).status,400);
 const form=smsCampaign(),r=await f.call(smsPath+'/campaign',form,admin);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(sends.length,0);
 assert.equal((await f.call(smsPath+'/campaign',form,admin)).data.duplicate,true);
 assert.equal((await f.call(smsPath+'/campaign',{...form,message:'different'},admin)).status,409);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_sms_recipients').get().n,1);
 const result=await Promise.all([f.call(smsPath+'/send',{id:r.data.id},admin),f.call(smsPath+'/send',{id:r.data.id},admin)]);assert.ok(result.every(x=>x.status===200));assert.equal(sends.length,1);assert.equal(sends[0].phoneNumber,'+972501112233');
 await f.call(smsPath+'/send',{id:r.data.id},admin);assert.equal(sends.length,1);
 assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients').get().status,'queued');
 await f.call(smsPath+'/sync',{id:r.data.id},admin);assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients').get().status,'delivered');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_workers').get().n,0);
});
test('SMS uncertain response is never automatically resent and cancellation affects pending only',async t=>{
 const f=fixture(),sends=mockSms(t,f,{uncertain:true});await connectSms(f);
 const c=(await f.call(smsPath+'/campaign',smsCampaign(),admin)).data;
 await f.call(smsPath+'/send',{id:c.id},admin);await f.call(smsPath+'/send',{id:c.id},admin);assert.equal(sends.length,1);assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients').get().status,'unknown');
 const second=(await f.call(smsPath+'/campaign',smsCampaign({recipients:[{phone:'0502223344'}]}),admin)).data;
 await f.call(smsPath+'/cancel',{id:second.id},admin);await f.call(smsPath+'/send',{id:second.id},admin);assert.equal(sends.length,1);
 assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients WHERE campaign=?').get(second.id).status,'cancelled');
});
test('trusted phone activation requires an SMS code, sent campaign and a current admin exemption',async t=>{
 const f=fixture(),sends=mockSms(t,f);f.env.fixtureAutoPhoneProof=false;await connectSms(f);await f.call(smsPath+'/settings',{skipTelegram:true},admin);
 const c=(await f.call(smsPath+'/campaign',smsCampaign(),admin)).data;const form={name:'Invited company',registration:'INV-123456',phone:'0501112233'};
 assert.equal((await f.call('apply',form,null)).status,401);assert.equal((await f.call('apply',form,outsider)).status,400);
 await f.call(smsPath+'/send',{id:c.id},admin);assert.equal((await f.call('phone/status',{phone:form.phone},outsider)).data.skipDocuments,false);
 const otp=await f.call('phone/request',{phone:form.phone},outsider),code=sends.at(-1).message.match(/BList: (\d{6})/)[1];assert.equal((await f.call('phone/verify',{id:otp.data.id,phone:form.phone,code},outsider)).data.skipDocuments,true);
 assert.equal((await f.call('apply',form,outsider)).status,200);assert.equal(f.sql.prepare('SELECT status FROM bl_companies WHERE id=?').get(outsider.id).status,'active');assert.equal(f.sql.prepare('SELECT method FROM bl_phone_claims WHERE owner=?').get(outsider.id).method,'code');
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_company_verification').get().n,0);
 const phone='0504445566',pending=(await f.call(smsPath+'/campaign',smsCampaign({recipients:[{phone}]}),admin)).data;
 const otp2=await f.call('phone/request',{phone},b),code2=sends.at(-1).message.match(/BList: (\d{6})/)[1];assert.equal((await f.call('phone/verify',{id:otp2.data.id,phone,code:code2},b)).data.skipDocuments,false);
 await f.call(smsPath+'/send',{id:pending.id},admin);await f.call(smsPath+'/settings',{skipTelegram:false},admin);
 assert.equal((await f.call('apply',{...form,phone,registration:'INV-765432'},b)).status,200);assert.equal(f.sql.prepare('SELECT status FROM bl_companies WHERE id=?').get(b.id).status,'pending');
});
test('old personalized links cannot substitute for an SMS code',async t=>{
 const f=fixture(),sent=mockSms(t,f);f.env.fixtureAutoPhoneProof=false;await connectSms(f);await f.call(smsPath+'/settings',{skipTelegram:true},admin);const c=(await f.call(smsPath+'/campaign',smsCampaign(),admin)).data;await f.call(smsPath+'/send',{id:c.id},admin);
 const token='a'.repeat(64),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(x=>x.toString(16).padStart(2,'0')).join('');f.sql.prepare('UPDATE bl_sms_recipients SET invite_hash=? WHERE campaign=?').run(hash,c.id);
 assert.equal((await f.call('phone/invite',{invite:token},outsider)).data.phone,'+972501112233');const body={name:'Legacy link',registration:'LEGACY-LINK',phone:'0501112233',invite:token};assert.equal((await f.call('apply',body,outsider)).status,400);
 f.sql.prepare("INSERT INTO bl_phone_claims(phone,owner,verified,method,expires) VALUES(?,?,?,'link',0)").run('972501112233',outsider.id,new Date().toISOString());assert.equal((await f.call('apply',body,outsider)).status,400);assert.equal((await f.call('phone/status',{phone:body.phone},outsider)).data.verified,false);
});
test('SMS cannot use an offline device or save a rejected API key',async t=>{
 const f=fixture();mockSms(t,f,{offline:true});await connectSms(f);assert.equal((await f.call(smsPath+'/campaign',smsCampaign(),admin)).status,400);
 t.mock.method(globalThis,'fetch',async()=>new Response('',{status:403}));assert.equal((await f.call(smsPath+'/connect',{apiKey:'another-company-api-key-5678'},admin)).status,403);
 assert.equal((await f.call(smsPath,undefined,admin)).data.connected,true);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_sms_campaigns').get().n,0);
});
test('urgent feed is gated, independent of search quota, and excludes closed and expired requests',async()=>{
 const f=fixture();await f.apply();const e=await f.entry({urgent:true,urgentReason:'Нужно уточнить сведения по конкретной ситуации.'});
 assert.equal((await f.call('urgent',undefined,null)).status,401);assert.equal((await f.call('urgent',undefined,outsider)).status,403);
 const feed=(await f.call('urgent')).data;assert.equal(feed.total,1);assert.equal(feed.rows[0].id,e.id);const common=(await f.call('registry?q=Работник')).data.rows[0];assert.equal(common.id,feed.rows[0].worker);assert.equal(common.urgent,1);assert.equal(feed.canPublish,false);assert.equal((await f.call('search-status')).data.remaining,29);
 f.sql.prepare("UPDATE bl_entries SET urgent_until='2000-01-01T00:00:00Z' WHERE id=?").run(e.id);assert.equal((await f.call('urgent')).data.total,0);
 assert.equal((await f.call('urgent/'+e.id+'/comments',{text:'Сведения компании',requestId:crypto.randomUUID()})).status,404);
});
test('urgent publication quota is one per rolling 7 days per company and failures create no worker',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const requestId=crypto.randomUUID(),first={urgent:true,urgentReason:'Нужно уточнить сведения по конкретной ситуации.',requestId};const e=await f.entry(first);assert.equal((await f.call('entries',{...f.form(),...first})).data.id,e.id);
 await f.call('entries/'+e.id+'/resolve-urgent',{});const next={...f.form(),phone:'0501111234',name:'Другой Тестовый Работник',urgent:true,urgentReason:first.urgentReason};
 assert.equal((await f.call('entries',next)).status,429);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_workers').get().n,1);
 await f.entry({...next,phone:'0501111235',name:'Третий Тестовый Работник'},b);
 await f.entry({...next,urgent:false,phone:'0501111236',name:'Обычный Тестовый Работник'});
 f.sql.prepare('UPDATE bl_urgent_quota SET created=? WHERE company=?').run(Date.now()-8*86400000,a.id);assert.equal((await f.call('entries',next)).status,200);
});
test('urgent comments are company scoped, validated, idempotent and do not consume publication quota',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry({urgent:true,urgentReason:'Нужно уточнить сведения по конкретной ситуации.'});const path='urgent/'+e.id+'/comments',body={text:'Есть сведения об этом случае.',requestId:crypto.randomUUID()};
 assert.equal((await f.call(path,body,outsider)).status,403);assert.equal((await f.call(path,body,b)).status,200);assert.equal((await f.call(path,body,b)).status,200);assert.equal((await f.call(path)).data.length,1);
 assert.equal((await f.call(path,{...body,text:'Изменённый текст'},b)).status,409);assert.equal((await f.call(path,{...body,text:'x'.repeat(2001)},b)).status,400);
 assert.equal((await f.call('urgent')).data.rows[0].comments,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_urgent_quota').get().n,1);
 await f.call('moderation/companies',{id:b.id,status:'suspended'},admin);assert.equal((await f.call(path,undefined,b)).status,403);
});
test('support allows pending and blocked accounts, keeps threads private, and is idempotent',async()=>{
 const f=fixture();await f.apply(a,false);await f.apply(b);const id=crypto.randomUUID(),body={text:'Не открывается проверка компании',clientId:id};
 assert.equal((await f.call('support/state',undefined,null)).status,401);
 const sent=await f.call('support/send',body);assert.equal(sent.status,200);const threadId=sent.data.threadId;
 assert.equal((await f.call('support/send',body)).data.duplicate,true);
 assert.equal((await f.call('support/send',{...body,text:'Изменённый текст'})).status,409);
 assert.equal((await f.call('support/thread?id='+threadId,undefined,b)).status,404);
 assert.equal((await f.call('support/send',{text:'В чужую переписку',clientId:crypto.randomUUID(),threadId},b)).status,404);
 assert.equal((await f.call('support/threads')).status,403);
 assert.equal((await f.call('support/state',undefined,admin)).data.attention,1);
 const reply=await f.call('support/send',{text:'Проверьте ссылку на бота на странице заявки',clientId:crypto.randomUUID(),threadId},admin);assert.equal(reply.status,200);
 assert.equal((await f.call('support/state')).data.unread,2);
 const chat=(await f.call('support/thread')).data;assert.equal(chat.messages.length,3);assert.equal(chat.thread.status,'answered');
 assert.equal((await f.call('support/status',{threadId,status:'resolved'},a)).status,403);
 await f.call('support/read',{threadId,seq:999999});assert.equal((await f.call('support/state')).data.unread,0);
 await f.call('support/status',{threadId,status:'resolved'},admin);
 await f.call('support/send',body);assert.equal((await f.call('support/thread')).data.thread.status,'resolved');
 await f.call('support/send',{text:'Нужна ещё помощь',clientId:crypto.randomUUID()});assert.equal((await f.call('support/thread')).data.thread.status,'open');
 f.sql.prepare("UPDATE bl_companies SET status='suspended' WHERE id=?").run(a.id);assert.equal((await f.call('support/thread')).status,200);assert.equal((await f.call('registry?q=Работник')).status,403);
});
test('support history paginates without gaps and clamps read cursors to real messages',async()=>{
 const f=fixture();const first=await f.call('support/send',{text:'Первое сообщение',clientId:crypto.randomUUID()},outsider),id=first.data.threadId;
 for(let i=0;i<53;i++)await f.call('support/send',{text:'Сообщение '+i,clientId:crypto.randomUUID()},outsider);
 const latest=(await f.call('support/thread',undefined,outsider)).data;assert.equal(latest.messages.length,50);assert.equal(latest.hasOlder,true);
 const older=(await f.call('support/thread?before='+latest.messages[0].id,undefined,outsider)).data;assert.equal(older.messages.length,5);assert.equal(older.hasOlder,false);
 await f.call('support/read',{threadId:id,seq:999999},admin);const read=f.sql.prepare('SELECT operator_read FROM bl_support_threads').get().operator_read;assert.equal(read,latest.messages.at(-1).id);
 await f.call('support/send',{text:'Ещё сообщение',clientId:crypto.randomUUID()},outsider);assert.equal((await f.call('support/state',undefined,admin)).data.attention,1);
 assert.equal((await f.call('support/send',{text:'',clientId:crypto.randomUUID()},outsider)).status,400);
 assert.equal((await f.call('support/send',{text:'x'.repeat(2001),clientId:crypto.randomUUID()},outsider)).status,400);
});
test('Google SMS preview is admin-only, paginated, read-only and uses the current owners grant',async t=>{
 const f=fixture();f.env.GOOGLE_CLIENT_SECRET='fixture-secret';f.env.GOOGLE_CLIENT_ID='fixture-client';await saveGoogleContactsGrant(f.env,admin.id,'sms-contacts@example.test',{scope:CONTACTS_SCOPE,refresh_token:'sms-preview-refresh'});
 const requested=[];t.mock.method(globalThis,'fetch',async(url,opts)=>{requested.push(String(url));if(String(url).includes('oauth2.googleapis.com')){assert.equal(new URLSearchParams(opts.body).get('refresh_token'),'sms-preview-refresh');return Response.json({access_token:'preview-access'})}const params=new URL(String(url)).searchParams;assert.equal(params.get('personFields'),'names,phoneNumbers,metadata');assert.equal(params.get('pageToken'),'page-two');assert.equal(opts.headers.authorization,'Bearer preview-access');return Response.json({connections:[{names:[{displayName:'Primary'}],phoneNumbers:[{value:'0501112233'},{canonicalForm:'+972501112233'},{value:'0502223344'},{value:'invalid'}]},{metadata:{deleted:true},phoneNumbers:[{value:'0503334455'}]}],nextPageToken:'page-three'})});
 assert.equal((await f.call(smsPath+'/google/preview',{},a)).status,403);
 const result=await f.call(smsPath+'/google/preview',{pageToken:'page-two'},admin);assert.equal(result.status,200,JSON.stringify(result.data));assert.deepEqual(result.data.items.map(r=>r.phone),['+972501112233','+972502223344']);assert.equal(result.data.nextPageToken,'page-three');assert.equal(requested.length,2);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_contacts').get().n,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_sms_group_members').get().n,0);
 const bad=await f.call(smsPath+'/google/preview',{pageToken:'x'.repeat(4097)},admin);assert.equal(bad.status,400);assert.equal(requested.length,2);
 await f.call('contacts/google',{action:'disconnect'},admin);assert.equal((await f.call(smsPath+'/google/preview',{},admin)).status,400);
});

test('verified companies preview only their own Google contacts and save a selected renamed contact once',async t=>{
 const f=fixture();await f.apply();await f.apply(b);f.env.GOOGLE_CLIENT_SECRET='fixture-secret';f.env.GOOGLE_CLIENT_ID='fixture-client';await saveGoogleContactsGrant(f.env,a.id,'company-google@example.test',{scope:CONTACTS_SCOPE,refresh_token:'company-refresh'});
 t.mock.method(globalThis,'fetch',async(url,opts)=>String(url).includes('oauth2.googleapis.com')?Response.json({access_token:'own-access'}):Response.json({connections:[{names:[{displayName:'Google One'}],phoneNumbers:[{value:'0501112233'}]},{names:[{displayName:'Not selected'}],phoneNumbers:[{value:'0502223344'}]}]}));
 assert.equal((await f.call('contacts/google/preview',{},outsider)).status,403);assert.equal((await f.call('contacts/google/preview',{},b)).status,400);
 const r=await f.call('contacts/google/preview',{});assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.items.length,2);assert.equal((await f.call('contacts')).data.length,0);
 const payload={source:'google',items:[{...r.data.items[0],name:'Local name'}]};assert.equal((await f.call('contacts',payload)).data.created,1);
 assert.equal((await f.call('contacts',{source:'google',items:[{...payload.items[0],birthday:'1990-01-01'}]})).data.created,0);
 const contacts=(await f.call('contacts')).data;assert.equal(contacts.length,1);assert.equal(contacts[0].name,'Local name');assert.equal(contacts[0].source,'google');assert.equal((await f.call('contacts',undefined,b)).data.length,0);assert.equal((await f.call('registry?q=Local')).data.total,0);
});

test('Google contacts sync uses encrypted per-owner grant, paginates, and preserves local edits',async t=>{
 const f=fixture();await f.apply();await f.apply(b);f.env.GOOGLE_CLIENT_ID='fixture-client';f.env.GOOGLE_CLIENT_SECRET='fixture-secret';
 await saveGoogleContactsGrant(f.env,a.id,'contacts@example.test',{scope:CONTACTS_SCOPE,refresh_token:'private-refresh-token'});
 assert.ok(!f.sql.prepare('SELECT refresh FROM bl_google_contacts').get().refresh.includes('private-refresh-token'));
 let round=0,expired=false;const requests=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{requests.push(String(url));if(String(url).includes('oauth2.googleapis.com')){assert.equal(new URLSearchParams(opts.body).get('refresh_token'),'private-refresh-token');return Response.json({access_token:'access'})}if(expired)return new Response('',{status:410});return Response.json({connections:[{resourceName:'people/c123',names:[{displayName:round?'Google New':'Google Name'}],phoneNumbers:[{value:round?'0503333333':'0502222222'}],birthdays:[{date:{year:1990,month:3,day:15}}]}],...(round===0?{nextPageToken:'next-page'}:{nextSyncToken:'sync-cursor'})})});
 const first=await syncGoogleContacts(f.env,a.id);assert.equal(first.more,true);const c=f.sql.prepare('SELECT * FROM bl_contacts').get();assert.equal(c.name,'Google Name');assert.equal(c.phone,'972502222222');
 assert.equal((await f.call('contacts',undefined,b)).data.length,0);assert.equal((await f.call('registry?q=Google')).data.total,0);
 await f.call('contacts/'+c.id,{name:'Моё имя',phone:c.phone,birthday:c.birthday});round=1;await syncGoogleContacts(f.env,a.id);
 const updated=f.sql.prepare('SELECT * FROM bl_contacts').get();assert.equal(updated.name,'Моё имя');assert.equal(updated.phone,'972503333333');assert.equal(updated.google_name,'Google New');assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_contacts').get().n,1);assert.ok(requests.some(u=>u.includes('pageToken=next-page')));
 expired=true;assert.equal((await syncGoogleContacts(f.env,a.id)).restarted,true);assert.equal(f.sql.prepare('SELECT sync_token FROM bl_google_contacts').get().sync_token,null);
 const wrongOwnerToken=await sealContactToken(f.env,b.id,'private-refresh-token');f.sql.prepare('UPDATE bl_google_contacts SET refresh=?').run(wrongOwnerToken);await assert.rejects(syncGoogleContacts(f.env,a.id),/повторно/);
 await f.call('contacts/google',{action:'disconnect'});assert.equal((await f.call('contacts/google')).data.connected,false);assert.equal((await f.call('contacts')).data.length,1);
});
function fixture(){const sql=new DatabaseSync(':memory:');for(const file of readdirSync(new URL('../drizzle/',import.meta.url)).filter(f=>f.endsWith('.sql')).sort())sql.exec(readFileSync(new URL('../drizzle/'+file,import.meta.url),'utf8'));const prepare=s=>{let args=[];return{bind(...a){args=a;return this},async first(){return sql.prepare(s).get(...args)||null},async all(){return {results:sql.prepare(s).all(...args)}},async run(){const r=sql.prepare(s).run(...args);return {meta:{changes:Number(r.changes)}}}}};const objects=new Map();const env={DB:{prepare,async batch(items){sql.exec('BEGIN');try{const r=[];for(const item of items)r.push(await item.run());sql.exec('COMMIT');return r}catch(e){sql.exec('ROLLBACK');throw e}}},BUCKET:{async put(k,b){objects.set(k,b)},async get(k){return objects.has(k)?{body:objects.get(k)}:null}}};
 const call=async(path,body,user=a,headers={})=>{if(path==='apply'&&body)body={acceptTerms:'yes',termsVersion:TERMS_VERSION,...body};if(env.fixtureAutoPhoneProof!==false&&['apply','company/profile'].includes(path)&&body&&user&&user.id!==admin.id){const tel=invitationPhone(body.phone)?.slice(1);if(tel)sql.prepare("INSERT INTO bl_phone_claims (phone,owner,verified,method,expires) VALUES (?,?,?,'code',?) ON CONFLICT DO NOTHING").run(tel,user.id,new Date().toISOString(),Date.now()+1800000)}if(body&&!(body instanceof FormData)&&!Object.hasOwn(body,'pin'))body={...body,pin:'1234'};const res=await simpleHandle(new Request('https://blist.test/api/'+path,{method:body===undefined?'GET':'POST',headers:body instanceof FormData?headers:{'content-type':'application/json',...headers},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)}),env,user);let data;try{data=await res.clone().json()}catch{data=await res.clone().text()}return {status:res.status,data,response:res}};
 const apply=async(user=a,active=true)=>{const r=await call('apply',{name:'Company '+user.id,registration:'REG-0000-'+user.id,phone:user.id==='a'?'0500001234':user.id==='b'?'0500002234':'050000'+String([...user.id].reduce((n,c)=>n+c.charCodeAt(0),0)).padStart(4,'0')},user);assert.equal(r.status,200,JSON.stringify(r.data));if(active)assert.equal((await call('moderation/companies',{id:user.id,status:'active',documentChecked:true},admin)).status,200)};
 const form=()=>({name:'Тестовый Работник',birthday:'1990-03-15',phone:'+972 50 000 9991',title:'Конкретный тестовый случай',description:'Описание вымышленного случая и подтверждения сотрудничества.',eventDate:yesterday()});
 const entry=async(extra={},user=a)=>{const r=await call('entries',{...form(),...extra},user);assert.equal(r.status,200,JSON.stringify(r.data));return r.data};
 const approve=async(id)=>{if(sql.prepare('SELECT status FROM bl_entries WHERE id=?').get(id)?.status==='approved')return;const r=await call('entries/'+id+'/review',{status:'approved'},admin);assert.equal(r.status,200,JSON.stringify(r.data))};
 const originalApply=apply;
 return {sql,env,call,apply:async(...args)=>{await originalApply(...args);if(args[1]!==false)await call('company/pin',{pin:'1234',confirmPin:'1234'},args[0]||a)},form,entry,approve,objects};}

test('company PIN gates publishing and settlement; deletion removes access and can be restored',async()=>{
 const f=fixture();await f.apply();const e=await f.entry();
 assert.equal((await f.call('entries',{...f.form(),phone:'0500005555',pin:''})).status,403);
 assert.equal((await f.call('entries/'+e.id+'/settlement',{pin:''})).status,403);
 assert.equal((await f.call('company/pin',{pin:'2222',confirmPin:'2222',oldPin:'0000'})).status,403);
 assert.equal((await f.call('admin/workers',{ids:[e.workerId],action:'delete'},a)).status,403);
 assert.equal((await f.call('admin/workers',{ids:[e.workerId],action:'delete'},admin)).status,200);
 assert.equal((await f.call('registry?q=Работник')).data.total,0);
 assert.equal((await f.call('workers/'+e.workerId)).status,404);
 assert.equal((await f.call('workers/'+e.workerId+'/acquaintance',{known:true})).status,404);
 assert.equal((await f.call('entries')).data.length,0);
 assert.equal((await f.call('admin/workers?deleted=1&q='+encodeURIComponent('тестовый'),undefined,admin)).data.length,1);
 await f.call('admin/workers',{ids:[e.workerId],action:'restore'},admin);
 assert.equal((await f.call('registry?q=Работник')).data.total,1);
 assert.equal((await f.call('entries/'+e.id+'/settlement',{})).status,200);
});
test('PIN confirmation is required and missing action PIN does not consume attempts',async()=>{
 const f=fixture();await f.apply();
 const before=f.sql.prepare('SELECT hash FROM bl_company_pins WHERE company=?').get(a.id).hash;
 assert.equal((await f.call('company/pin',{pin:'5678',confirmPin:'5679',oldPin:'1234'})).status,400);
 assert.equal(f.sql.prepare('SELECT hash FROM bl_company_pins WHERE company=?').get(a.id).hash,before);
 const missing=await f.call('entries',{...f.form(),pin:''});assert.equal(missing.status,403);assert.equal(missing.data.actionPinRequired,true);assert.equal(missing.data.pinDigits,4);
 assert.equal(f.sql.prepare('SELECT attempts FROM bl_company_pins WHERE company=?').get(a.id).attempts,0);
 assert.equal((await f.call('company/pin',{pin:'5678',confirmPin:'5678',oldPin:'1234'})).status,200);
 assert.equal((await f.call('entries',{...f.form(),pin:'1234'})).status,403);
 assert.equal((await f.call('entries',{...f.form(),pin:'5678'})).status,200);
});
test('PIN retry lockout persists and company salts differ',async()=>{
 const f=fixture();await f.apply();await f.apply(b);
 const pins=f.sql.prepare('SELECT * FROM bl_company_pins').all();assert.notEqual(pins[0].hash,pins[1].hash);
 for(let i=0;i<5;i++)assert.equal((await f.call('entries',{...f.form(),pin:'0000'})).status,403);
 assert.equal((await f.call('entries',f.form())).status,429);
 f.sql.prepare('UPDATE bl_company_pins SET locked_until=1 WHERE company=?').run(a.id);
 assert.equal((await f.call('entries',f.form())).status,200);
});
test('registration validates required fields, rejects duplicates, and creates one pending application', async () => {
 const f=fixture(), body={name:'BList QA company',registration:'QA-REG-20261127',phone:'0500001234'};
 assert.equal((await f.call('apply',body,null)).status,401);
 assert.equal((await f.call('apply',body,admin)).status,400);
 for(const change of [{name:''},{registration:''},{phone:'12'}])assert.equal((await f.call('apply',{...body,...change})).status,400);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_companies').get().n,0);
 assert.equal((await f.call('apply',body)).status,200);
 const pending=(await f.call('session')).data;
 assert.equal(pending.company.status,'pending');
 assert.equal(pending.company.phone,'972500001234');
 assert.ok(pending.verification.code);
 assert.equal((await f.call('apply',body)).status,400);
 assert.equal((await f.call('apply',body,b)).status,409);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_company_verification').get().n,1);
 assert.equal((await f.call('registry?q=Работник')).status,403);
});

function telegramFixture(t){
 const f=fixture(), calls=[];
 Object.assign(f.env,{BLIST_TELEGRAM_BOT_TOKEN:'fake-token',BLIST_TELEGRAM_CHANNEL_ID:'-1001234567890',BLIST_TELEGRAM_WEBHOOK_SECRET:'local-test-webhook-secret-with-32-characters'});
 let failCopy=false;
 t.mock.method(globalThis,'fetch',async(url,request)=>{
  const method=url.split('/').at(-1),params=JSON.parse(request.body);calls.push({method,params});
  if(method==='copyMessage'&&failCopy)return Response.json({ok:false},{status:502});
  return Response.json({ok:true,result:method==='getChat'?{type:'channel'}:{message_id:900}});
 });
 const send=(update)=>f.call('telegram/verification',update,null,{'x-telegram-bot-api-secret-token':f.env.BLIST_TELEGRAM_WEBHOOK_SECRET});
 let updateId=100;
 const update=(chatId,content)=>({update_id:++updateId,message:{message_id:updateId,chat:{type:'private',id:chatId},from:{id:chatId,language_code:'ru'},...content}});
 return {...f,calls,send,update,failCopy:()=>{failCopy=true},restoreCopy:()=>{failCopy=false}};
}
test('Telegram full flow preserves activation binding and restores previously lost links',async t=>{
 const f=telegramFixture(t);await f.apply(a,false);await f.apply(b);await f.entry({},b);
 const code=(await f.call('session')).data.verification.code;
 await f.send(f.update(901,{text:'/start '+code}));await f.send(f.update(901,{document:{mime_type:'application/pdf',file_id:'fictional-QA-proof'}}));
 const sender=f.sql.prepare('SELECT telegram_sender FROM bl_company_verification WHERE company=?').get(a.id).telegram_sender;assert.ok(sender);
 assert.equal((await f.call('moderation/companies',{id:a.id,status:'active',documentChecked:true},admin)).status,200);
 assert.equal(f.sql.prepare('SELECT telegram_sender FROM bl_company_verification WHERE company=?').get(a.id).telegram_sender,sender);
 await f.send(f.update(901,{text:'/status'}));assert.match(f.calls.at(-1).params.text,/Компания проверена/);
 await f.send(f.update(901,{text:'/search '+f.form().phone}));assert.match(f.calls.at(-1).params.text,/Найдены записи/);assert.ok(f.calls.at(-1).params.text.includes(f.form().description));assert.ok(!f.calls.at(-1).params.text.includes(f.form().birthday));assert.equal(f.calls.at(-1).params.protect_content,true);
 assert.equal((await f.call('search-status')).data.remaining,29);
 f.sql.prepare('UPDATE bl_company_verification SET telegram_sender=NULL WHERE company=?').run(a.id);
 await f.send(f.update(901,{text:'/start '+code}));assert.match(f.calls.at(-1).params.text,/Компания проверена/);
 await f.send(f.update(902,{text:'/start '+code}));assert.match(f.calls.at(-1).params.text,/другому Telegram-чату/);
 await f.call('moderation/companies',{id:a.id,status:'suspended'},admin);await f.send(f.update(901,{text:'/search '+f.form().phone}));assert.match(f.calls.at(-1).params.text,/только проверенной/);
});
test('Telegram menu persists language per chat and combines verification with gated search',async t=>{
 const f=telegramFixture(t);
 await f.send(f.update(801,{text:'English'}));assert.match(f.calls.at(-1).params.text,/BList Bot — choose/);assert.equal(f.calls.at(-1).params.reply_markup.is_persistent,true);
 await f.send(f.update(801,{text:'Verify company'}));assert.match(f.calls.at(-1).params.text,/First apply/);
 await f.send(f.update(801,{text:'/search +972501234567'}));assert.match(f.calls.at(-1).params.text,/verified company/);
 await f.send(f.update(801,{text:'עברית'}));await f.send(f.update(801,{text:'/status'}));assert.match(f.calls.at(-1).params.text,/תחילה/);
 await f.send(f.update(802,{text:'/start'}));assert.match(f.calls.at(-1).params.text,/выберите действие/);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_settings WHERE key LIKE 'telegram-language:%'").get().n,1);
 await f.send(f.update(803,{text:'/start',from:{id:803,language_code:'fr'}}));assert.match(f.calls.at(-1).params.text,/choose an action/);
});

test('Telegram binding rejects unknown codes, another sender, and another pending company',async t=>{
 const f=telegramFixture(t);await f.apply(a,false);await f.apply(b,false);
 const aCode=(await f.call('session')).data.verification.code,bCode=(await f.call('session',undefined,b)).data.verification.code;
 await f.send(f.update(101,{photo:[{file_id:'unlinked'}]}));
 await f.send(f.update(101,{text:'/start '+crypto.randomUUID()}));
 assert.equal(f.calls.filter(x=>x.method==='copyMessage').length,0);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_company_verification WHERE telegram_sender IS NOT NULL').get().n,0);
 await f.send(f.update(101,{text:'/start '+aCode}));
 await f.send(f.update(102,{text:'/start '+aCode}));
 assert.match(f.calls.at(-1).params.text,/другому Telegram-чату/);
 await f.send(f.update(101,{text:'/start '+bCode}));
 assert.match(f.calls.at(-1).params.text,/другая заявка/);
 await f.send(f.update(101,{document:{mime_type:'text/plain',file_id:'bad-format'}}));
 assert.match(f.calls.at(-1).params.text,/фото либо файл PDF/);
 assert.equal(f.calls.filter(x=>x.method==='copyMessage').length,0);
 assert.equal((await f.call('session')).data.verification.received,null);
});

test('PDF delivery marks the correct application only after confirmed copy; approval and suspension gate access',async t=>{
 const f=telegramFixture(t);await f.apply(a,false);const code=(await f.call('session')).data.verification.code;
 await f.send(f.update(101,{text:'/start '+code}));
 f.failCopy();const failed=f.update(101,{document:{mime_type:'application/pdf',file_id:'test-pdf'}});
 assert.equal((await f.send(failed)).status,204);
 assert.equal((await f.call('session')).data.verification.received,null);
 assert.match(f.calls.at(-1).params.text,/не подтвердил передачу/);
 f.restoreCopy();await f.send(failed);
 assert.equal(f.calls.filter(x=>x.method==='copyMessage').length,1);
 const proof=f.update(101,{document:{mime_type:'application/pdf',file_id:'test-pdf-new-message'}});
 await f.send(proof);await f.send(proof);
 const copied=f.calls.filter(x=>x.method==='copyMessage');assert.equal(copied.length,2);
 assert.equal(copied.at(-1).params.from_chat_id,101);
 assert.equal(copied.at(-1).params.protect_content,true);
 assert.ok(copied.at(-1).params.caption.includes(code));
 assert.ok(copied.at(-1).params.caption.includes('Название компании: Company '+a.id));
 assert.ok((await f.call('session')).data.verification.received);
 assert.equal(f.objects.size,0);
 assert.equal((await f.call('registry?q=Работник')).status,403);
 const listed=await f.call('moderation/companies',undefined,admin);
 assert.ok(listed.data.find(c=>c.id===a.id).document_received);
 assert.equal((await f.call('moderation/companies',{id:a.id,status:'active',documentChecked:true},admin)).status,200);
 assert.equal((await f.call('session')).data.verification,null);
 assert.equal((await f.call('registry?q=Работник')).status,200);
 await f.send(f.update(101,{text:'/start '+code}));
 assert.match(f.calls.at(-1).params.text,/Компания проверена/);
 assert.equal((await f.call('moderation/companies',{id:a.id,status:'suspended'},admin)).status,200);
 assert.equal((await f.call('registry?q=Работник')).status,403);
});

test('Telegram verification delivers to a private channel and keeps files out of BList', async t => {
 const f = fixture();
 await f.apply(a, false);
 const session = await f.call('session');
 const {code} = session.data.verification;
 assert.ok(code);
 assert.equal(session.data.verification.link, null);
 assert.equal((await f.call('session', undefined, b)).data.verification, null);
 assert.equal((await f.call('moderation/companies', {id:a.id,status:'active',reason:'Verification has not been confirmed.'}, admin)).status, 400);
 Object.assign(f.env, {
  BLIST_TELEGRAM_BOT_TOKEN:'fake-token',
  BLIST_TELEGRAM_CHANNEL_ID:'-1001234567890',
  BLIST_TELEGRAM_WEBHOOK_SECRET:'local-test-webhook-secret-with-32-characters',
 });
 const methods = [];
 let publicChannel = true;
 t.mock.method(globalThis, 'fetch', async (url, request) => {
  const method = url.split('/').at(-1);
  const params = JSON.parse(request.body);
  methods.push({method, params});
  const results = {
   getMe: {id:1234, username:'MoventisBListVerificationBot'},
   getChat: publicChannel ? {type:'channel', username:'public_channel'} : {type:'channel'},
   getChatMember: {status:'administrator', can_post_messages:true},
  };
  return Response.json({ok:true, result:results[method] || true});
 });
 assert.equal((await f.call('moderation/telegram', {}, a)).status, 403);
 assert.equal((await f.call('moderation/telegram', {}, admin)).status, 502);
 assert.ok(!methods.some(c => c.method === 'setWebhook'));
 publicChannel = false;
 assert.equal((await f.call('moderation/telegram', {}, admin)).status, 200);
 assert.match((await f.call('session')).data.verification.link, /t\.me\/MoventisBListVerificationBot\?start=/);
 const start = {update_id:1,message:{message_id:3,chat:{type:'private',id:1001234}, text:'/start '+code}};
 const proof = {update_id:2,message:{message_id:4,chat:start.message.chat,photo:[{file_id:'fake-photo'}]}};
 const headers = {'x-telegram-bot-api-secret-token':f.env.BLIST_TELEGRAM_WEBHOOK_SECRET};
 assert.equal((await f.call('telegram/verification', start, null)).status, 403);
 assert.equal((await f.call('telegram/verification', start, null, headers)).status, 204);
 assert.equal((await f.call('telegram/verification', proof, null, headers)).status, 204);
 assert.equal((await f.call('telegram/verification', proof, null, headers)).status, 204);
 const copied = methods.filter(c => c.method === 'copyMessage');
 assert.equal(copied.length, 1);
 assert.equal(copied[0].params.chat_id, f.env.BLIST_TELEGRAM_CHANNEL_ID);
 assert.match(copied[0].params.caption, /REG-0000-a/);
 assert.ok((await f.call('session')).data.verification.received);
 assert.equal(f.objects.size, 0);
 assert.ok(!methods.some(c => c.method === 'getFile'));
 assert.equal((await f.call('registry?q=Работник')).status, 403);
});

test('author immediately resolves their own incident, closes urgency, and retries safely', async () => {
 const f=fixture();await f.apply(a);await f.apply(b);
 const e=await f.entry({urgent:true,urgentReason:'Просим уточнить сведения о выполнении согласованного заказа.'});
 const path='entries/'+e.id+'/settlement';
 assert.equal((await f.call(path,{},b)).status,403);
 const first=await f.call(path,{message:'Стороны договорились о завершении спорного заказа.'});
 assert.equal(first.status,200);assert.equal(first.data.status,'accepted');
 const retry=await f.call(path,{});
 assert.equal(retry.data.id,first.data.id);
 const entry=(await f.call('workers/'+e.workerId,undefined,b)).data.entries[0];
 assert.equal(entry.settlement.status,'accepted');assert.equal(entry.urgent,false);
 assert.equal(entry.description,f.form().description);assert.equal(entry.settlement.message,undefined);
 assert.equal((await f.call('moderation/settlements',undefined,admin)).data.length,0);
});

test('moderator can publish a pending entry as settled with no comment', async () => {
 const f = fixture();
 await f.apply(a);
 const e = await f.entry({urgent:true,urgentReason:'Просим уточнить сведения о выполнении согласованного заказа.'});
 f.sql.prepare("UPDATE bl_entries SET status='pending',approved=NULL WHERE id=?").run(e.id);
 assert.equal((await f.call('entries/'+e.id+'/review', {status:'settled'}, admin)).status, 200);
 const entry = (await f.call('workers/'+e.workerId)).data.entries[0];
 assert.equal(entry.settlement.status, 'accepted');
 assert.equal(entry.settlement.comment, null);
 assert.equal(entry.urgent, false);
 assert.equal((await f.call('entries')).data[0].settled, 1);
});
test('only designated email is administrator; anonymous and pending users cannot see registry',async()=>{const f=fixture();assert.equal((await f.call('session',undefined,admin)).data.admin,true);assert.equal((await f.call('session',undefined,a)).data.admin,false);assert.equal((await f.call('registry?q=Работник',undefined,null)).status,401);await f.apply(a,false);assert.equal((await f.call('registry?q=Работник')).status,403);assert.equal((await f.call('moderation/companies',undefined,a)).status,403)});
test('company activation requires administrator; suspension revokes data access immediately',async()=>{const f=fixture();await f.apply(a,false);assert.equal((await f.call('moderation/companies',{id:a.id,status:'active',reason:'An unauthorized company cannot activate itself.'},a)).status,403);await f.call('moderation/companies',{id:a.id,status:'active',documentChecked:true,reason:'Company registration and representative checked.'},admin);assert.equal((await f.call('registry?q=Работник')).status,200);await f.call('moderation/companies',{id:a.id,status:'suspended',reason:'Access suspended pending repeat verification.'},admin);assert.equal((await f.call('registry?q=Работник')).status,403)});
test('birth date and phone are mandatory and calendar dates are validated',async()=>{const f=fixture();await f.apply();for(const change of [{birthday:''},{birthday:'1990-02-31'},{birthday:'2990-01-01'},{phone:''},{phone:'12'}])assert.equal((await f.call('entries',{...f.form(),...change})).status,400);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_workers').get().n,0)});
test('verified companies publish immediately and company verification still gates access',async()=>{const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();assert.equal((await f.call('registry?q=Работник')).data.total,1);assert.equal((await f.call('workers/'+e.workerId,undefined,b)).status,200);assert.equal((await f.call('entries/'+e.id+'/review',{status:'approved',reason:'Trying to approve our own report.'})).status,403);await f.approve(e.id);assert.equal((await f.call('registry?q=Работник',undefined,b)).data.total,1);assert.equal((await f.call('workers/'+e.workerId,undefined,b)).status,200)});
test('global identity prevents duplicate across companies; an addition preserves first report',async()=>{const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();await f.approve(e.id);const duplicate=await f.call('entries',f.form(),b);assert.equal(duplicate.status,409);assert.equal(duplicate.data.existingWorker.id,e.workerId);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_workers').get().n,1);const addition=await f.entry({workerId:e.workerId,title:'Другой случай компании Б',description:'Вторая компания добавляет самостоятельное описание другого случая.'},b);assert.notEqual(addition.id,e.id);const authorView=(await f.call('workers/'+e.workerId)).data;assert.equal(authorView.entries.length,2);assert.ok(authorView.entries.some(row=>row.description===f.form().description));await f.approve(addition.id);assert.equal((await f.call('workers/'+e.workerId)).data.entries.length,2)});
test('in-flight duplicate does not disclose another company unpublished identity',async()=>{const f=fixture();await f.apply();await f.apply(b);const pending=await f.entry();f.sql.prepare("UPDATE bl_entries SET status='pending',approved=NULL WHERE id=?").run(pending.id);const duplicate=await f.call('entries',{...f.form(),birthday:'1985-04-12'},b);assert.equal(duplicate.status,409);assert.equal(duplicate.data.existingWorker,undefined);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_workers').get().n,1)});

test('matching normalized phone blocks a new profile despite a different name or birth date',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const first=await f.entry();
 for(const phone of ['050-000-9991','+972 (50) 000-9991','00972500009991']){
  const r=await f.call('entries',{...f.form(),phone,name:'Другое Имя',birthday:'1985-04-12'},b);
  assert.equal(r.status,409);assert.equal(r.data.existingWorker.id,first.workerId);
  assert.equal(r.data.existingWorker.birthday,f.form().birthday);
 }
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_workers').get().n,1);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_entries').get().n,1);
 const addition=await f.entry({workerId:first.workerId},b);assert.equal(addition.workerId,first.workerId);
});

test('admin correction cannot reuse another worker phone; own phone and deleted profiles remain protected',async()=>{
 const f=fixture();await f.apply();const first=await f.entry();
 const second=await f.entry({phone:'0500009992',name:'Другой Работник',birthday:'1980-01-01'});
 assert.equal((await f.call('workers/'+second.workerId+'/update',{...f.form(),birthday:'1980-01-01'},admin)).status,409);
 assert.equal((await f.call('workers/'+first.workerId+'/update',f.form(),admin)).status,200);
 f.sql.prepare('UPDATE bl_workers SET deleted=1 WHERE id=?').run(first.workerId);
 const blocked=await f.call('entries',{...f.form(),name:'Новое Имя',birthday:'1985-04-12'});
 assert.equal(blocked.status,403);assert.equal(blocked.data.existingWorker,undefined);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_workers').get().n,2);
});
test('global search supports name, normalized telephone, and birthday',async()=>{const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();await f.approve(e.id);for(const query of ['тестовый','0500009991','1990-03-15']){const r=await f.call('registry?q='+encodeURIComponent(query),undefined,b);assert.equal(r.status,200);assert.equal(r.data.total,1)}assert.equal((await f.call('registry?birthday=1990-03-15',undefined,b)).data.total,1);assert.equal((await f.call('registry?birthday=1991-03-15',undefined,b)).data.total,0)});
test('urgent internal request publishes immediately, requires a reason, and expires',async()=>{const f=fixture();await f.apply();await f.apply(b);assert.equal((await f.call('entries',{...f.form(),urgent:true,urgentReason:'short'})).status,400);const e=await f.entry({urgent:true,urgentReason:'Просим сообщить сведения о выполнении согласованного заказа.'});assert.equal((await f.call('registry?urgent=1&q=Работник',undefined,b)).data.total,1);await f.approve(e.id);assert.equal((await f.call('registry?urgent=1&q=Работник',undefined,b)).data.total,1);assert.equal((await f.call('entries/'+e.id+'/resolve-urgent',{},b)).status,403);f.sql.prepare("UPDATE bl_entries SET urgent_until='2000-01-01' WHERE id=?").run(e.id);assert.equal((await f.call('registry?urgent=1&q=Работник',undefined,b)).data.total,0)});
test('contacts import is private, renaming is separate from global worker, birthday can be completed later',async()=>{const f=fixture();await f.apply();await f.apply(b);const r=await f.call('contacts',{source:'google-csv',items:[{name:'Рабочее имя контакта',phone:'+972500009991',birthday:''},{name:'Другой контакт',phone:'+972500009992',birthday:'1988-01-01'}]});assert.equal(r.data.created,2);assert.equal((await f.call('contacts',undefined,b)).data.length,0);assert.equal((await f.call('registry?q=Работник')).data.total,0);const c=(await f.call('contacts')).data.find(c=>!c.birthday);assert.equal((await f.call('contacts/'+c.id,{name:'Исправленное имя',phone:c.phone,birthday:'1990-03-15'})).status,200);assert.equal((await f.call('contacts?q='+encodeURIComponent('исправленное'))).data.length,1);assert.equal((await f.call('contacts/'+c.id,{name:'Чужое изменение',phone:c.phone,birthday:'1990-03-15'},b)).status,404)});
test('reimport does not create repeated contacts or overwrite edited names',async()=>{const f=fixture();await f.apply();const payload={source:'google-csv',items:[{name:'Имя из Google',phone:'0500001234',birthday:'1990-01-01'}]};await f.call('contacts',payload);const c=(await f.call('contacts')).data[0];await f.call('contacts/'+c.id,{name:'Имя в BList',phone:c.phone,birthday:c.birthday});const again=await f.call('contacts',payload);assert.equal(again.data.created,0);assert.equal((await f.call('contacts')).data[0].name,'Имя в BList')});
test('materials on published entries are available only to active companies',async()=>{const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();const fd=new FormData();fd.append('file',new File([new Uint8Array([255,216,255,1])],'photo.jpg',{type:'image/jpeg'}));assert.equal((await f.call('entries/'+e.id+'/materials',fd)).status,200);const file=f.sql.prepare('SELECT id FROM bl_materials').get();const viewed=await f.call('materials/'+file.id,undefined,b);assert.equal(viewed.status,200);assert.equal(viewed.response.headers.get('content-type'),'image/jpeg');assert.match(viewed.response.headers.get('content-disposition'),/^inline;/);await f.approve(e.id);assert.equal((await f.call('materials/'+file.id,undefined,b)).status,200);assert.equal((await f.call('materials/'+file.id,undefined,null)).status,401)});

const photoForm=(size=1000)=>{const bytes=new Uint8Array(size);bytes.set([255,216,255]);const fd=new FormData();fd.append('file',new File([bytes],'photo.jpg',{type:'image/jpeg'}));return fd};
test('global registry stays empty without a search, including urgent filter, and does not consume quota',async()=>{
 const f=fixture();await f.apply();await f.entry();
 for(const path of ['registry','registry?urgent=1','registry?q= ','registry?q=a']){const r=await f.call(path);assert.equal(r.status,200);assert.equal(r.data.total,0);assert.deepEqual(r.data.rows,[])}
 assert.equal((await f.call('search-status')).data.remaining,30);
});
test('my workers are company scoped, deduplicated and remain searchable globally',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();
 assert.equal((await f.call('registry?scope=mine')).data.total,1);
 assert.equal((await f.call('registry?scope=mine&company=a',undefined,b)).data.total,0);
 await f.entry({workerId:e.workerId},b);await f.entry({workerId:e.workerId},b);
 const own=(await f.call('registry?scope=mine',undefined,b)).data;assert.equal(own.total,1);assert.equal(own.rows[0].id,e.workerId);
 assert.equal((await f.call('search-status',undefined,b)).data.remaining,30);
 assert.equal((await f.call('registry?q=0500009991',undefined,b)).data.rows[0].id,e.workerId);
 assert.equal((await f.call('search-status',undefined,b)).data.remaining,29);
});
test('daily global search quota is 30 per company, including misses; mine stays available',async()=>{
 const f=fixture();await f.apply();await f.apply(b);await f.entry();
 for(let i=0;i<30;i++)assert.equal((await f.call('registry?q=notfound')).status,200);
 assert.equal((await f.call('registry?q=Работник')).status,429);
 assert.equal((await f.call('search-status')).data.remaining,0);
 assert.equal((await f.call('registry?scope=mine')).data.total,1);
 assert.equal((await f.call('registry?q=Работник',undefined,b)).status,200);
 assert.equal((await f.call('search-status',undefined,b)).data.remaining,29);
 assert.equal((await f.call('registry?q=Работник',undefined,admin)).status,200);
 assert.equal((await f.call('search-status',undefined,admin)).data.limit,null);
});
test('worker photos have a 200 KB server limit and one slot across companies and reports',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();
 assert.equal((await f.call('entries/'+e.id+'/materials',photoForm(200001))).status,413);
 assert.equal((await f.call('entries/'+e.id+'/materials',photoForm(200000))).status,200);
 const addition=await f.entry({workerId:e.workerId},b);
 assert.equal((await f.call('entries/'+addition.id+'/materials',photoForm(),b)).status,409);
 assert.equal((await f.call('workers/'+e.workerId)).data.photoCount,1);
 const txt=new FormData();txt.append('file',new File(['Evidence'],'evidence.txt',{type:'text/plain'}));
 assert.equal((await f.call('entries/'+addition.id+'/materials',txt,b)).status,400);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_materials WHERE type='image/jpeg'").get().n,1);
});
test('photo validation rejects multiple files and fake signatures; simultaneous uploads keep one slot',async()=>{
 const f=fixture();await f.apply();const e=await f.entry(),path='entries/'+e.id+'/materials';
 const many=photoForm();many.append('file',new File(['second'],'other.jpg',{type:'image/jpeg'}));assert.equal((await f.call(path,many)).status,400);
 const fake=new FormData();fake.append('file',new File(['not a photo'],'photo.jpg',{type:'image/jpeg'}));assert.equal((await f.call(path,fake)).status,400);
 const results=await Promise.all([f.call(path,photoForm()),f.call(path,photoForm())]);assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_materials').get().n,1);assert.equal(f.objects.size,1);
});
test('failed photo storage releases the reserved slot and legacy photos still block another upload',async()=>{
 const f=fixture();await f.apply();const e=await f.entry(),path='entries/'+e.id+'/materials',put=f.env.BUCKET.put;
 f.env.BUCKET.put=async()=>{throw new Error('fixture storage failure')};assert.equal((await f.call(path,photoForm())).status,500);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_materials').get().n,0);
 f.env.BUCKET.put=put;assert.equal((await f.call(path,photoForm())).status,200);
 f.sql.prepare('UPDATE bl_materials SET photo_worker=NULL').run();assert.equal((await f.call(path,photoForm())).status,409);
});
test('daily digest includes case details without links and is idempotent for active companies',async()=>{const f=fixture();await f.apply();await f.apply(b);await f.apply(outsider,false);const e=await f.entry();await f.approve(e.id);f.sql.prepare('UPDATE bl_entries SET approved=? WHERE id=?').run(yesterday()+'T12:00:00Z',e.id);const first=await prepareDigest(f.env);assert.equal(first.companies,2);assert.equal(first.entries,1);assert.equal(first.pending.length,2);await prepareDigest(f.env);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_digests').get().n,2);assert.equal(f.sql.prepare("SELECT count(*) AS n FROM bl_notifications WHERE kind='daily'").get().n,2);const claimed=await claimEmail(f.env,first.pending[0].id);assert.equal(claimed.claimed,true);assert.ok(!claimed.text.includes('1990-03-15'));assert.ok(claimed.text.includes('972500009991'));assert.ok(claimed.text.includes('Описание вымышленного случая'));assert.ok(!claimed.text.includes('https://blist.moventis.co.il'));assert.ok(!claimed.html.includes('<a '));assert.equal((await claimEmail(f.env,first.pending[0].id)).claimed,false);assert.equal((await finishEmail(f.env,{id:claimed.id,status:'sent',messageId:'test-message-id'})).ok,true);assert.equal((await finishEmail(f.env,{id:claimed.id,status:'sent',messageId:'repeat'})).ok,false)});
test('queued email cannot be claimed after company suspension',async()=>{const f=fixture();await f.apply();const e=await f.entry();await f.approve(e.id);f.sql.prepare('UPDATE bl_entries SET approved=? WHERE id=?').run(yesterday()+'T12:00:00Z',e.id);const digest=await prepareDigest(f.env);f.sql.prepare("UPDATE bl_companies SET status='suspended' WHERE id=?").run(a.id);assert.equal((await claimEmail(f.env,digest.pending[0].id)).claimed,false)});
test('MCP daily writer rejects non-administrator',async()=>{const f=fixture();await f.apply();const req=()=>new Request('https://blist.test/mcp',{method:'POST',body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'blist_prepare_daily_digest',arguments:{}}})});const denied=await (await handleMcp(req(),f.env,a)).json();assert.equal(denied.result.isError,true);const allowed=await (await handleMcp(req(),f.env,admin)).json();assert.equal(allowed.result.isError,undefined)});
test('Jerusalem daily boundary accounts for summer and winter offsets',()=>{assert.equal(dayStart('2026-11-27'),'2026-11-26T22:00:00.000Z');assert.equal(dayStart('2026-07-15'),'2026-07-14T21:00:00.000Z')});
test('Google CSV handles quoted names, phone columns, birthdays and multiline text',()=>{const rows=parseContactFile('Name,Phone 1 - Value,Phone 2 - Value,Birthday,Notes\r\n"Иванов, Иван",+972500001111,+972500002222,1990-03-15,"line1\nline2"\r\nДругой,0500003333,,--02-01,','contacts.csv');assert.equal(rows.length,3);assert.equal(rows[0].name,'Иванов, Иван');assert.equal(rows[0].birthday,'1990-03-15');assert.equal(rows[2].birthday,'')});
test('CSV supports modern first/last names and semicolon exports',()=>{const rows=parseContactFile('First Name;Last Name;Phone 1 - Value;Birthday\nИван;Тестовый;0500003333;15.03.1990','google.csv');assert.equal(rows[0].name,'Иван Тестовый');assert.equal(rows[0].birthday,'1990-03-15')});
test('vCard imports folded names, multiple phones and full birth dates',()=>{const rows=parseContactFile('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Тестовый\r\n Работник\r\nTEL;TYPE=CELL:+972500001111\r\nTEL;TYPE=WORK:+972500002222\r\nBDAY:19900315\r\nEND:VCARD','contacts.vcf');assert.equal(rows.length,2);assert.equal(rows[0].name,'ТестовыйРаботник');assert.equal(rows[0].birthday,'1990-03-15')});
test('phone picker rows preserve selected names and do not invent birthdays',()=>{const rows=phoneContacts([{name:['Имя в телефоне'],tel:['0500001111','0500002222']}]);assert.equal(rows.length,2);assert.equal(rows[0].birthday,'');assert.equal(rows[0].name,'Имя в телефоне');assert.equal(importBirthday('1990-02-31'),'');assert.throws(()=>parseContactFile('Name,Phone\n"unfinished,123','test.csv'))});
test('cross-origin mutations are rejected',async()=>{const f=fixture();await f.apply();assert.equal((await f.call('contacts',{items:[{name:'Test',phone:'0500001111'}]},a,{origin:'https://evil.test'})).status,403)});
test('resubmitting the same client request does not create a second entry',async()=>{const f=fixture();await f.apply();const body={...f.form(),requestId:crypto.randomUUID()};const first=await f.call('entries',body),second=await f.call('entries',body);assert.equal(first.status,200);assert.equal(second.status,200);assert.equal(first.data.id,second.data.id);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_entries').get().n,1)});
test('only administrator can correct shared name while preserving company entries',async()=>{const f=fixture();await f.apply();const e=await f.entry();await f.approve(e.id);const change={...f.form(),name:'Исправленное имя работника'};assert.equal((await f.call('workers/'+e.workerId+'/update',change,a)).status,403);assert.equal((await f.call('workers/'+e.workerId+'/update',change,admin)).status,200);const w=(await f.call('workers/'+e.workerId)).data;assert.equal(w.name,change.name);assert.equal(w.entries[0].description,f.form().description)});

test('publication filter checks texts before writing and preserves ordinary names',async()=>{
 for(const text of ['ХУЙ','пиздец','х у й','бл*дь','fuck','זונה'])assert.equal(hasProfanity(text),true,text);
 for(const text of ['Сухов','Бляшкин','Страховая компания','Документ подписан','שלום'])assert.equal(hasProfanity(text),false,text);
 const f=fixture();await f.apply();
 const blocked=await f.call('entries',{...f.form(),description:'Этот сотрудник ведет себя как мудак и сорвал заказ.'});
 assert.equal(blocked.status,400);assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_workers').get().n,0);
 const e=await f.entry();
 assert.equal((await f.call('entries/'+e.id+'/settlement',{message:'fuck'})).status,400);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_settlements').get().n,0);
});

test('acquaintance confirmation is company-scoped, reversible, and requires active access',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);await f.apply(outsider,false);
 const e=await f.entry(),path='workers/'+e.workerId+'/acquaintance';
 assert.equal((await f.call(path,{known:true},outsider)).status,403);
 assert.equal((await f.call(path,{known:true},b)).status,200);
 assert.equal((await f.call(path,{known:true},b)).status,200);
 let w=(await f.call('workers/'+e.workerId,undefined,b)).data;
 assert.equal(w.knownByMe,true);assert.equal(w.acquaintances.length,1);
 assert.equal((await f.call('workers/'+e.workerId)).data.knownByMe,false);
 await f.call(path,{known:false},a);
 assert.equal((await f.call('workers/'+e.workerId)).data.acquaintances.length,1);
 f.sql.prepare("UPDATE bl_companies SET status='suspended' WHERE id=?").run(b.id);
 assert.equal((await f.call('workers/'+e.workerId)).data.acquaintances.length,0);
 f.sql.prepare("UPDATE bl_companies SET status='active' WHERE id=?").run(b.id);
 await f.call(path,{known:false},b);
 assert.equal((await f.call('workers/'+e.workerId)).data.acquaintances.length,0);
});

test('new publications create immediate notifications once for active companies',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);await f.apply(outsider,false);
 const body={...f.form(),requestId:crypto.randomUUID()};
 const first=await f.call('entries',body);await f.call('entries',body);
 assert.equal(first.data.status,'approved');
 const notices=(await f.call('notifications',undefined,b)).data;
 assert.equal(notices.length,1);assert.equal(JSON.parse(notices[0].body).workerId,first.data.workerId);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_notifications WHERE company=?').get(outsider.id).n,0);
});

test('new admin routes require designated administrator even for verified companies',async()=>{
 const f=fixture();await f.apply();
 for(const route of ['dashboard','companies','companies/block','company','entries','entry','close-urgent','duplicates','acquaintances','audit','announcement','settings']){
  assert.equal((await f.call('admin/'+route,undefined,a)).status,403,route);
  assert.equal((await f.call('admin/'+route,{},null)).status,401,route);
 }
});

test('admin company notes stay private and quota changes govern actual publication',async()=>{
 const f=fixture();await f.apply();
 const update=body=>f.call('admin/company',{id:a.id,...body},admin);
 assert.equal((await update({action:'note',note:'Внутренняя проверочная заметка.'})).status,200);
 assert.equal((await update({action:'quota',limit:1})).status,200);
 const rows=(await f.call('admin/companies?q=Company',undefined,admin)).data;
 assert.equal(rows[0].note,'Внутренняя проверочная заметка.');assert.equal(rows[0].entry_limit,1);
 assert.ok(!JSON.stringify((await f.call('session')).data).includes('Внутренняя проверочная'));
 await f.entry();
 assert.equal((await f.call('entries',{...f.form(),phone:'0500009992'})).status,429);
 assert.equal((await update({action:'quota',limit:0})).status,400);
 assert.equal((await update({action:'details',name:'Updated company',registration:'UPDATED-123',phone:'0500007777'})).status,200);
 assert.ok((await f.call('admin/company?id=a',undefined,admin)).data.activity.some(row=>row.action==='company_details'));
});

test('bulk company blocking revokes open accounts and is idempotent with per-company audit',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);await f.apply(outsider,false);
 const e=await f.entry(),before=f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='company_suspended'").get().n;
 const blocked=await f.call('admin/companies/block',{ids:[a.id,b.id]},admin);
 assert.equal(blocked.status,200);assert.equal(blocked.data.blocked,2);
 for(const user of [a,b]){
  assert.equal((await f.call('registry?q=Работник',undefined,user)).status,403);
  assert.equal((await f.call('entries',f.form(),user)).status,403);
  assert.equal((await f.call('entries/'+e.id+'/settlement',{message:'Урегулирование вымышленного случая'},user)).status,403);
  assert.equal((await f.call('session',undefined,user)).data.company.status,'suspended');
 }
 assert.equal(f.sql.prepare('SELECT reason FROM bl_companies WHERE id=?').get(a.id).reason,null);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='company_suspended'").get().n,before+2);
 const repeat=await f.call('admin/companies/block',{ids:[a.id,b.id],reason:'Другая причина'},admin);
 assert.equal(repeat.data.blocked,0);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='company_suspended'").get().n,before+2);
 assert.equal(f.sql.prepare('SELECT status FROM bl_companies WHERE id=?').get(outsider.id).status,'pending');
 assert.equal((await f.call('moderation/companies',{id:a.id,status:'active',documentChecked:true},admin)).status,200);
 assert.equal((await f.call('registry?q=Работник',undefined,a)).status,200);
});

test('bulk blocking validates the entire selection before changing any company',async()=>{
 const f=fixture();await f.apply(a);await f.apply(outsider,false);
 for(const ids of [[],[a.id,a.id],[null],[{}],Array.from({length:101},(_,i)=>'id'+i)])assert.equal((await f.call('admin/companies/block',{ids},admin)).status,400);
 assert.equal((await f.call('admin/companies/block',{ids:[a.id,'missing']},admin)).status,404);
 assert.equal((await f.call('admin/companies/block',{ids:[a.id,outsider.id]},admin)).status,409);
 assert.equal((await f.call('admin/companies/block',{ids:[a.id],reason:'x'.repeat(2001)},admin)).status,400);
 assert.equal((await f.call('admin/companies/block',undefined,admin)).status,405);
 assert.equal(f.sql.prepare('SELECT status FROM bl_companies WHERE id=?').get(a.id).status,'active');
 assert.equal((await f.call('admin/companies/block',{ids:[a.id],reason:'Проверка спорного доступа'},admin)).status,200);
 assert.equal((await f.call('session')).data.company.reason,'Проверка спорного доступа');
});

test('bulk blocking is atomic when a database update fails',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);
 f.sql.exec("CREATE TRIGGER reject_company_block BEFORE UPDATE OF status ON bl_companies WHEN NEW.id='b' AND NEW.status='suspended' BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 assert.equal((await f.call('admin/companies/block',{ids:[a.id,b.id]},admin)).status,500);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_companies WHERE status='active'").get().n,2);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='company_suspended'").get().n,0);
});

test('bulk blocking accepts 100 companies in one bounded selection',async()=>{
 const f=fixture(),ids=Array.from({length:100},(_,i)=>'bulk-company-'+i);
 for(const id of ids)f.sql.prepare('INSERT INTO bl_companies (id,email,name,registration,phone,status,created) VALUES (?,?,?,?,?,?,?)').run(id,id+'@example.test',id,'REG-'+id,'972500000000','active',new Date().toISOString());
 const r=await f.call('admin/companies/block',{ids},admin);assert.equal(r.status,200);assert.equal(r.data.blocked,100);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_companies WHERE status='suspended'").get().n,100);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='company_suspended'").get().n,100);
});

test('admin hide and restore affect the normal registry, files and original publication date',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);
 const e=await f.entry();
 const publication=f.sql.prepare('SELECT approved FROM bl_entries WHERE id=?').get(e.id).approved;
 const fd=new FormData();fd.append('file',new File([new Uint8Array([255,216,255,1])],'photo.jpg',{type:'image/jpeg'}));
 await f.call('entries/'+e.id+'/materials',fd);
 const file=f.sql.prepare('SELECT id FROM bl_materials').get().id;
 assert.equal((await f.call('admin/entry',{id:e.id,action:'hide'},admin)).status,200);
 assert.equal((await f.call('registry?q=Работник',undefined,b)).data.total,0);
 assert.equal((await f.call('materials/'+file,undefined,b)).status,404);
 assert.equal((await f.call('admin/entry',{id:e.id,action:'restore'},admin)).status,200);
 assert.equal((await f.call('registry?q=Работник',undefined,b)).data.total,1);
 assert.equal(f.sql.prepare('SELECT approved FROM bl_entries WHERE id=?').get(e.id).approved,publication);
 assert.equal((await f.call('admin/entry',{id:e.id,action:'edit',title:'Исправленная запись',description:'Уточнённое описание случая и обстоятельств заказа.',date:yesterday()},admin)).status,200);
 assert.equal((await f.call('workers/'+e.workerId)).data.entries[0].title,'Исправленная запись');
 assert.ok((await f.call('admin/audit?q=entry_',undefined,admin)).data.length>=3);
});

test('admin broadcasts are idempotent and service settings affect publication entry points',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);await f.apply(outsider,false);
 const body={title:'Работы сервиса',message:'Плановые работы завтра утром.',requestId:crypto.randomUUID()};
 assert.equal((await f.call('admin/announcement',body,admin)).status,200);
 await f.call('admin/announcement',body,admin);
 assert.equal((await f.call('notifications',undefined,b)).data.length,1);
 assert.equal(f.sql.prepare('SELECT count(*) AS n FROM bl_notifications WHERE company=?').get(outsider.id).n,0);
 await f.call('admin/settings',{key:'public_banner',value:'Сервис работает в обычном режиме.'},admin);
 assert.equal((await f.call('session',undefined,null)).data.banner,'Сервис работает в обычном режиме.');
 await f.call('admin/settings',{key:'publication_paused',value:true},admin);
 assert.equal((await f.call('entries',f.form())).status,503);
 await f.call('admin/settings',{key:'publication_paused',value:false},admin);
 assert.equal((await f.call('entries',f.form())).status,200);
});

test('admin verification reset, bulk urgency and acquaintance removal work through actual routes',async()=>{
 const f=fixture();await f.apply(a);await f.apply(b);await f.apply(outsider,false);
 const before=(await f.call('session',undefined,outsider)).data.verification.code;
 await f.call('admin/company',{id:outsider.id,action:'verification'},admin);
 assert.notEqual((await f.call('session',undefined,outsider)).data.verification.code,before);
 const e=await f.entry({urgent:true,urgentReason:'Просим уточнить сведения о выполнении согласованного заказа.'});
 await f.call('workers/'+e.workerId+'/acquaintance',{known:true},b);
 await f.call('admin/acquaintances',{worker:e.workerId,company:b.id},admin);
 assert.equal((await f.call('workers/'+e.workerId)).data.acquaintances.length,0);
 await f.call('admin/close-urgent',{ids:[e.id]},admin);
 assert.equal((await f.call('registry?urgent=1&q=Работник')).data.total,0);
 assert.equal((await f.call('admin/dashboard',undefined,admin)).data.urgent,0);
 assert.deepEqual((await f.call('admin/duplicates',undefined,admin)).data,[]);
});

test('company website is optional, validated and saved with the application',async()=>{
 const f=fixture(),body={name:'Website QA',registration:'SITE-12345',phone:'0500001234'};
 for(const website of ['javascript:alert(1)','ftp://example.com','https://user:pass@example.com','invalid'])assert.equal((await f.call('apply',{...body,website})).status,400);
 assert.equal((await f.call('apply',{...body,website:'https://example.com/about'})).status,200);
 assert.equal((await f.call('session')).data.company.website,'https://example.com/about');
});

test('deleted workers cannot be read or confirmed by direct identifier',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();
 assert.equal((await f.call('admin/workers',{action:'delete',ids:[e.workerId]},admin)).status,200);
 assert.equal((await f.call('workers/'+e.workerId,undefined,b)).status,404);
 assert.equal((await f.call('workers/'+e.workerId+'/acquaintance',{known:true},b)).status,404);
});
test('website and Telegram share the atomic 30 search limit',async t=>{
 const f=telegramFixture(t);await f.apply();const code=f.sql.prepare('SELECT code FROM bl_company_verification WHERE company=?').get(a.id).code;
 await f.send(f.update(101,{text:'/start '+code}));
 for(let i=0;i<29;i++)assert.equal((await f.call('registry?q=missing')).status,200);
 await f.send(f.update(101,{text:'0500001234'}));
 assert.equal((await f.call('search-status')).data.remaining,0);
 await f.send(f.update(101,{text:'0500001234'}));assert.match(f.calls.at(-1).params.text,/Дневной лимит поисков исчерпан/);
 assert.equal((await f.call('registry?q=missing')).status,429);
});

test('worker uploads reject all documents including valid PDF signatures',async()=>{
 const f=fixture();await f.apply();const e=await f.entry(),path='entries/'+e.id+'/materials';
 const form=content=>{const data=new FormData();data.append('file',new Blob([content],{type:'application/pdf'}),'proof.pdf');return data};
 assert.equal((await f.call(path,form('<html>not a PDF</html>'))).status,400);
 assert.equal((await f.call(path,form('%PDF-1.7\nfixture'))).status,400);
});

test('anonymous urgent comments hide identity from companies but preserve administrator attribution',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry({urgent:true,urgentReason:'Нужно уточнить сведения по конкретной ситуации.'}),path='urgent/'+e.id+'/comments';
 const body={text:'Есть сведения, хочу поделиться анонимно.',requestId:crypto.randomUUID(),anonymous:true};
 assert.equal((await f.call(path,{...body,anonymous:'true'},b)).status,400);
 assert.equal((await f.call(path,body,b)).status,200);assert.equal((await f.call(path,body,b)).status,200);
 assert.equal((await f.call(path,{...body,anonymous:false},b)).status,409);
 for(const viewer of [a,b]){const comments=(await f.call(path,undefined,viewer)).data;assert.equal(comments.length,1);assert.equal(comments[0].company_name,'Анонимная компания');assert.equal(comments[0].anonymous,1);assert.equal(comments[0].author_name,null);assert.ok(!JSON.stringify(comments).includes('Company b'));assert.ok(!JSON.stringify(comments).includes(b.email));assert.ok(!('company' in comments[0]));}
 assert.equal((await f.call(path,undefined,admin)).data[0].author_name,'Company b');
 assert.equal(f.sql.prepare('SELECT company,anonymous FROM bl_urgent_comments').get().company,b.id);
 assert.equal((await f.call(path,{text:'Открытый комментарий',requestId:crypto.randomUUID()},b)).status,200);
 assert.equal((await f.call(path)).data.find(c=>!c.anonymous).company_name,'Company b');
});

test('daily mail batch sends through service sender once, skips blocked companies and never retries uncertain delivery',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();f.sql.prepare('UPDATE bl_entries SET approved=? WHERE id=?').run(yesterday()+'T12:00:00Z',e.id);
 let calls=[];const send=async(env,mail)=>{calls.push(mail);if(mail.to===b.email)throw new Error('uncertain');return 'test-confirmed-id'};
 const first=await sendDailyDigest(f.env,send);assert.equal(first.sent,1);assert.equal(first.uncertain,1);assert.equal(first.remaining,0);assert.equal(calls.length,2);assert.ok(calls[0].text.includes('Тестовый Работник'));assert.ok(!calls[0].text.includes('https://blist.moventis.co.il'));
 await sendDailyDigest(f.env,send);assert.equal(calls.length,2);
});
test('digest excludes hidden/deleted entries at send time and escapes HTML',async()=>{
 const f=fixture();await f.apply();const e=await f.entry();f.sql.prepare('UPDATE bl_entries SET approved=?,description=? WHERE id=?').run(yesterday()+'T12:00:00Z','<script>alert(1)</script>',e.id);
 const queued=await prepareDigest(f.env),mail=await claimEmail(f.env,queued.pending[0].id);assert.ok(mail.html.includes('&lt;script&gt;'));assert.ok(!mail.html.includes('<script>'));
 const g=fixture();await g.apply();const x=await g.entry();g.sql.prepare('UPDATE bl_entries SET approved=? WHERE id=?').run(yesterday()+'T12:00:00Z',x.id);const waiting=await prepareDigest(g.env);g.sql.prepare('UPDATE bl_workers SET deleted=1 WHERE id=?').run(x.workerId);assert.equal((await claimEmail(g.env,waiting.pending[0].id)).claimed,false);
});

test('notifications contain daily case details and distinguish related company additions and urgent comments',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();
 const addition=await f.entry({workerId:e.workerId,urgent:true,urgentReason:'Просим срочно поделиться сведениями по случаю.'},b);
 const mine=(await f.call('notifications')).data.find(n=>JSON.parse(n.body).entryId===addition.id);assert.equal(mine.title,'Срочный розыск по работнику из ваших записей');assert.equal(mine.records[0].phone,'972500009991');assert.ok(mine.records[0].description);
 const comment={text:'Анонимные сведения по срочному запросу.',requestId:crypto.randomUUID(),anonymous:true};await f.call('urgent/'+addition.id+'/comments',comment);await f.call('urgent/'+addition.id+'/comments',comment);
 const note=(await f.call('notifications',undefined,b)).data.filter(n=>n.kind==='urgent_comment');assert.equal(note.length,1);assert.equal(note[0].comment.company_name,'Анонимная компания');assert.equal(note[0].comment.author_name,null);assert.ok(!('company' in note[0].comment));
 const second=await f.entry({workerId:e.workerId,title:'Другой конкретный случай'},b);assert.equal((await f.call('notifications')).data.find(n=>JSON.parse(n.body).entryId===second.id).title,'Новая ситуация по работнику из ваших записей');
 f.sql.prepare('UPDATE bl_entries SET approved=?').run(yesterday()+'T12:00:00Z');await prepareDigest(f.env);
 const daily=(await f.call('notifications')).data.find(n=>n.kind==='daily');assert.equal(daily.records.length,3);assert.equal(daily.records[0].name,'Тестовый Работник');
 f.sql.prepare('UPDATE bl_workers SET deleted=1 WHERE id=?').run(e.workerId);assert.equal((await f.call('notifications')).data.find(n=>n.kind==='daily').records.length,0);
});

test('knowledge assistant answers natural questions and troubleshooting in all languages, preserves private context and operator handoff',async()=>{
 for(const [locale,question,match] of [['ru','Не могу импортировать Google контакты',/выбранные/],['en','Google contacts import is not working',/Only selected/],['he','ייבוא אנשי קשר של Google לא עובד',/נשמרים רק/]])assert.match(supportAnswer(question,locale),match);
 assert.match(supportAnswer('Телеграм показывает что компания не прошла проверку','ru'),/привязку/);
 assert.match(supportAnswer('Как добавить сотрудника','ru'),/дату рождения/);
 assert.match(supportAnswer('Фото не загружается','ru'),/200 КБ/);
 assert.equal(supportAnswer('Хочу оператора, Google не работает','ru'),null);
 assert.ok(supportArticles('he').some(a=>a.id==='settlement'));
 const f=fixture(),ask=async(text,who=a)=>f.call('support/send',{text,locale:'ru',clientId:crypto.randomUUID()},who);
 await ask('Как импортировать Google контакты');let chat=(await f.call('support/thread')).data;assert.equal(chat.thread.mode,'bot');assert.match(chat.messages.at(-1).text,/выбранные/);assert.equal((await f.call('support/state',undefined,admin)).data.attention,0);
 await ask('А где это?');chat=(await f.call('support/thread')).data;assert.match(chat.messages.at(-1).text,/Мои контакты/);
 await ask('А где это?',b);assert.equal((await f.call('support/thread',undefined,b)).data.thread.mode,'operator');
 const id=chat.thread.id;await f.call('support/handoff',{clientId:crypto.randomUUID()});assert.equal((await f.call('support/thread')).data.thread.mode,'operator');
 assert.equal((await f.call('support/bot',{threadId:id},b)).status,404);assert.equal((await f.call('support/bot',{},admin)).status,403);
 await f.call('support/bot',{});await ask('Как урегулировать ситуацию');assert.equal((await f.call('support/thread')).data.thread.mode,'bot');assert.match((await f.call('support/thread')).data.messages.at(-1).text,/без модерации/);
 await f.call('support/handoff',{clientId:crypto.randomUUID()});await f.call('support/status',{threadId:id,status:'resolved'},admin);await ask('Фото не загружается');chat=(await f.call('support/thread')).data;assert.equal(chat.thread.mode,'bot');assert.match(chat.messages.at(-1).text,/200 КБ/);
});

test('support answers selected topics in three languages and hands off once to an operator',async()=>{
 const f=fixture();
 for(const [locale,match] of [['ru',/200 КБ/],['en',/200 KB/],['he',/200 ק״ב/]]){
 const user={id:'topic-'+locale,email:locale+'@example.test'},body={text:'photo',topic:'photo',locale,clientId:crypto.randomUUID()};
 assert.equal((await f.call('support/send',body,user)).status,200);await f.call('support/send',body,user);
 const chat=(await f.call('support/thread',undefined,user)).data;assert.equal(chat.messages.length,2);assert.equal(chat.thread.mode,'bot');assert.match(chat.messages[1].text,match);
 const handoff={clientId:crypto.randomUUID(),locale};await f.call('support/handoff',handoff,user);await f.call('support/handoff',handoff,user);
 const next=(await f.call('support/thread',undefined,user)).data;assert.equal(next.messages.length,4);assert.equal(next.thread.mode,'operator');
 await f.call('support/send',{...body,clientId:crypto.randomUUID()},user);assert.equal((await f.call('support/thread',undefined,user)).data.messages.length,5);
 }
 assert.equal((await f.call('support/state',undefined,admin)).data.attention,3);
});

test('legacy documents are not exposed in worker profiles or direct downloads',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();const stamp=new Date().toISOString();
 f.sql.prepare('INSERT INTO bl_materials (id,entry,company,name,type,size,hash,created) VALUES (?,?,?,?,?,?,?,?)').run('old-pdf',e.id,a.id,'old.pdf','application/pdf',20,'hash',stamp);
 assert.equal((await f.call('workers/'+e.workerId)).data.materials.length,0);assert.equal((await f.call('materials/old-pdf',undefined,b)).status,404);
});

test('display counter starts at 16 and changes once per worker without changing real totals',async()=>{
 const f=fixture();await f.apply();assert.equal((await f.call('summary')).data.displayWorkers,16);const e=await f.entry();assert.equal((await f.call('summary')).data.displayWorkers,17);assert.equal((await f.call('summary')).data.workers,1);
 await f.entry({workerId:e.workerId});assert.equal((await f.call('summary')).data.displayWorkers,17);
 await f.call('admin/workers',{action:'delete',ids:[e.workerId]},admin);assert.equal((await f.call('summary')).data.displayWorkers,16);
});
test('participant benefits activate automatically at five workers and revoke below threshold',async()=>{
 const f=fixture();await f.apply();const grant=enabled=>({id:a.id,action:'participant',enabled});
 assert.equal((await f.call('admin/company',grant(true))).status,403);
 assert.equal((await f.call('admin/company',grant(true),admin)).status,409);for(let i=0;i<5;i++)await f.entry({name:'Добавленный Работник '+i,phone:'050900000'+i});assert.equal((await f.call('session')).data.company.activeParticipant,true);assert.equal((await f.call('search-status')).data.limit,50);
 const urgent={urgent:true,urgentReason:'Срочно просим уточнить сведения по случаю.'};await f.entry(urgent);await f.entry({...urgent,phone:'0501234567',name:'Другой тестовый работник'});
 assert.equal((await f.call('urgent')).data.canPublish,false);assert.equal((await f.call('entries',{...f.form(),...urgent,phone:'0501234568',name:'Третий тестовый работник'})).status,429);
 for(let i=0;i<50;i++)assert.equal((await f.call('registry?q=missing')).status,200);assert.equal((await f.call('registry?q=missing')).status,429);
 for(const row of f.sql.prepare('SELECT id FROM bl_workers LIMIT 3').all())f.sql.prepare('UPDATE bl_workers SET deleted=1 WHERE id=?').run(row.id);assert.equal((await f.call('search-status')).data.limit,30);assert.equal((await f.call('session')).data.company.activeParticipant,false);
});
test('participant Telegram searches share the extended site quota',async t=>{
 const f=telegramFixture(t);await f.apply();for(let i=0;i<5;i++)await f.entry({name:'Добавленный Работник '+i,phone:'050900000'+i});const code=f.sql.prepare('SELECT code FROM bl_company_verification WHERE company=?').get(a.id).code;await f.send(f.update(101,{text:'/start '+code}));
 for(let i=0;i<49;i++)await f.call('registry?q=missing');await f.send(f.update(101,{text:'0501234567'}));assert.equal((await f.call('search-status')).data.remaining,0);await f.send(f.update(101,{text:'0501234567'}));assert.match(f.calls.at(-1).params.text,/Дневной лимит поисков исчерпан/);
});

test('automatic bronze gold platinum levels count distinct original published workers only',async()=>{
 const f=fixture();await f.apply();await f.apply(b);let first;f.sql.prepare('INSERT INTO bl_company_admin (company,participant,updated) VALUES (?,?,?)').run(a.id,1,new Date().toISOString());assert.equal((await f.call('session')).data.company.participantTier,null);
 for(let i=0;i<20;i++){
  const e=await f.entry({name:'Отдельный Работник '+i,phone:'05080000'+String(i).padStart(2,'0')});first=first||e;
  const company=(await f.call('session')).data.company,expected=i+1>=20?'platinum':i+1>=10?'gold':i+1>=5?'bronze':null;
  assert.equal(company.participantTier,expected);assert.equal(company.contributions,i+1);
  if([5,10,20].includes(i+1)){const r=(await f.call('search-status')).data,u=(await f.call('urgent')).data;assert.equal(r.limit,i+1===5?50:i+1===10?75:100);assert.equal(u.urgentLimit,i+1===5?2:i+1===10?3:4)}
 }
 const w=(await f.call('workers/'+first.workerId)).data;await f.entry({workerId:w.id,name:w.name,phone:w.phone,birthday:w.birthday});assert.equal((await f.call('session')).data.company.contributions,20);await f.entry({workerId:w.id,name:w.name,phone:w.phone,birthday:w.birthday},b);assert.equal((await f.call('session',undefined,b)).data.company.contributions,0);assert.equal((await f.call('session')).data.company.contributions,20);
 const e=f.sql.prepare('SELECT id FROM bl_entries WHERE worker=? AND company=?').get(first.workerId,a.id);await f.call('admin/entry',{id:e.id,action:'hide'},admin);assert.equal((await f.call('session')).data.company.participantTier,'gold');await f.call('admin/entry',{id:e.id,action:'restore'},admin);assert.equal((await f.call('session')).data.company.participantTier,'platinum');
 const adminRows=(await f.call('admin/companies',undefined,admin)).data;assert.equal(adminRows.find(c=>c.id===a.id).tier,'platinum');
});


test('contribution points combine complete cases helpful replies and timely settlement without duplicate credit',async()=>{
 const f=fixture();await f.apply();await f.apply(b);
 const description='Подробное описание фактов, обстоятельств сотрудничества и результата случая. '.repeat(4);
 const e=await f.entry({description,urgent:true,urgentReason:'Просим уточнить сведения по конкретной ситуации.'});
 const points=async who=>(await f.call('session',undefined,who)).data.company.contributions;
 assert.equal(await points(a),2);
 await f.entry({workerId:e.workerId,description});assert.equal(await points(a),2);
 const path='urgent/'+e.id+'/comments',requestId=crypto.randomUUID();
 await f.call(path,{text:'Полезные сведения о сотрудничестве',requestId},b);
 assert.equal(await points(b),0);
 assert.equal((await f.call(path,{action:'useful',commentId:requestId,useful:true},b)).status,403);
 assert.equal((await f.call(path,{action:'useful',commentId:requestId,useful:true},a)).status,200);
 assert.equal(await points(b),1);
 await f.call(path,{action:'useful',commentId:requestId,useful:true},a);assert.equal(await points(b),1);
 const view=(await f.call(path)).data;assert.equal(view[0].canMarkUseful,1);assert.equal(view[0].useful,1);assert.equal(view[0].company,undefined);
 await f.call(path,{action:'useful',commentId:requestId,useful:false},a);assert.equal(await points(b),0);
 await f.call('entries/'+e.id+'/settlement',{});assert.equal(await points(a),3);
 await f.call('entries/'+e.id+'/settlement',{});assert.equal(await points(a),3);
 const old=await f.entry({name:'Другой Архивный Работник',phone:'0505551234'});f.sql.prepare("UPDATE bl_entries SET created='2000-01-01T00:00:00Z',approved='2000-01-01T00:00:00Z' WHERE id=?").run(old.id);
 await f.call('entries/'+old.id+'/settlement',{});assert.equal(await points(a),4);
 await f.call('admin/workers',{ids:[e.workerId],action:'delete'},admin);assert.equal(await points(a),1);
 const rows=(await f.call('admin/companies',undefined,admin)).data;assert.equal(rows.find(c=>c.id===a.id).contributions,1);
});


test('company profile edits are tenant scoped and validate links without changing verification identity',async()=>{
 const f=fixture();await f.apply();await f.apply(b);await f.apply(outsider,false);
 assert.equal((await f.call('company/profile',undefined,null)).status,401);
 assert.equal((await f.call('company/profile',undefined,outsider)).status,403);
 const before=(await f.call('company/profile')).data;
 const body={id:b.id,name:'Обновлённая Компания',phone:'0501234567',website:'https://example.com',socialLinks:['https://www.facebook.com/example','https://www.instagram.com/example'],registration:'changed',status:'suspended',email:'changed@example.test'};
 assert.equal((await f.call('company/profile',body)).status,200);
 const p=(await f.call('company/profile')).data;assert.equal(p.name,body.name);assert.equal(p.phone,'972501234567');assert.equal(p.website,'https://example.com/');assert.deepEqual(p.socialLinks,body.socialLinks);assert.equal(p.registration,before.registration);assert.equal(p.email,before.email);
 assert.notEqual((await f.call('company/profile',undefined,b)).data.name,body.name);assert.equal((await f.call('session')).data.company.status,'active');
 for(const invalid of [{website:'javascript:alert(1)'},{socialLinks:['data:text/html,bad']},{socialLinks:['https://user:password@example.com']},{socialLinks:Array(6).fill('https://example.com')},{socialLinks:'https://example.com'},{phone:'123'},{name:'x'}])assert.equal((await f.call('company/profile',{...body,...invalid})).status,400);
 assert.equal((await f.call('company/profile')).data.name,body.name);
 assert.equal((await f.call('company/profile',{...body,website:'',socialLinks:[]})).status,200);assert.deepEqual((await f.call('company/profile')).data.socialLinks,[]);
});

test('first publication award counts a published addition even before bronze and excludes hidden records',async()=>{
 const f=fixture();await f.apply();await f.apply(b);
 assert.equal((await f.call('session')).data.company.firstPublication,false);
 const e=await f.entry();assert.equal((await f.call('session')).data.company.firstPublication,true);
 const extra=await f.entry({workerId:e.workerId},b);const c=(await f.call('session',undefined,b)).data.company;assert.equal(c.firstPublication,true);assert.equal(c.contributions,0);assert.equal(c.participantTier,null);
 await f.call('admin/entry',{id:extra.id,action:'hide'},admin);assert.equal((await f.call('session',undefined,b)).data.company.firstPublication,false);
});


test('my reports search is private paginated and independent of shared search quota',async()=>{
 const f=fixture();await f.apply();await f.apply(b);
 const first=await f.entry({name:'Ёлкин Тестовый',phone:'0507771234'});await f.entry({name:'Другой Работник',phone:'0507771235'},b);
 const before=f.sql.prepare('SELECT count(*) n FROM bl_limits WHERE id LIKE ?').get('search:%').n;
 for(const term of ['ёлкин','ЕЛКИН','0507771234','+972 50 777 1234','1990-03-15','15.03.1990',yesterday()]){const r=await f.call('entries/search?q='+encodeURIComponent(term));assert.equal(r.status,200);assert.equal(r.data.total,1);assert.equal(r.data.rows[0].id,first.id)}
 assert.equal((await f.call('entries/search?q=%25')).data.total,0);assert.equal((await f.call('entries/search?q=Другой')).data.total,0);
 assert.equal((await f.call('entries/search',undefined,null)).status,401);assert.equal((await f.call('entries/search',undefined,outsider)).status,403);assert.equal((await f.call('entries/search',{})).status,405);
 const template=f.sql.prepare('SELECT * FROM bl_entries WHERE id=?').get(first.id);for(let i=0;i<205;i++){const copy={...template,id:'my-search-'+String(i).padStart(3,'0')};f.sql.prepare('INSERT INTO bl_entries ('+Object.keys(copy).join(',')+') VALUES ('+Object.keys(copy).map(()=>'?').join(',')+')').run(...Object.values(copy))}
 let r=(await f.call('entries/search')).data;assert.equal(r.total,206);assert.equal(r.rows.length,20);assert.equal(r.pages,11);
 const all=new Set();for(let page=1;page<=11;page++)for(const e of (await f.call('entries/search?page='+page)).data.rows)all.add(e.id);assert.equal(all.size,206);
 assert.equal((await f.call('entries/search?page=999')).data.page,11);assert.equal((await f.call('entries/search?page=NaN')).data.page,1);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_limits WHERE id LIKE ?').get('search:%').n,before);
 await f.call('admin/workers',{ids:[first.workerId],action:'delete'},admin);assert.equal((await f.call('entries/search')).data.total,0);
});


test('own report filters text search and latest updates are scoped to the company',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry({title:'ЗАДЕРЖКА ОПЛАТЫ',description:'Подробное описание вымышленной задержки расчёта после заказа.',eventDate:'2026-01-10'});
 const other=await f.entry({name:'Другой Работник',phone:'0509998887',title:'Other test report',eventDate:'2026-02-10'});
 await f.entry({name:'Чужой Работник',phone:'0509998888',title:'ЗАДЕРЖКА ОПЛАТЫ',eventDate:'2026-01-10'},b);
 for(const q of ['задержка оплаты','ЗАДЕРЖКИ','РАСЧЁТА'])assert.equal((await f.call('entries/search?q='+encodeURIComponent(q))).data.rows[0].id,e.id);
 assert.equal((await f.call('entries/search?from=2026-01-01&to=2026-01-31')).data.total,1);
 assert.equal((await f.call('entries/search?from=2026-02-01&to=2026-01-01')).status,400);
 await f.call('entries/'+e.id+'/settlement',{});assert.equal((await f.call('entries/search?status=settled')).data.total,1);assert.equal((await f.call('entries/search?status=approved')).data.total,1);
 f.sql.prepare('INSERT INTO bl_audit(id,company,actor,action,target,created) VALUES(?,?,?,?,?,?)').run('ux-update',a.id,a.id,'entry_edited',e.id,'2099-01-01T00:00:00Z');assert.equal((await f.call('entries/search')).data.rows[0].id,e.id);
 assert.equal((await f.call('entries/search?status=bad')).status,400);
});

test('phone preflight returns no identity data and does not bypass search allowance',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();const before=f.sql.prepare('SELECT count(*) n FROM bl_limits WHERE id LIKE ?').get('search-day:%').n;
 const r=await f.call('entries/check-phone?phone=0500009991',undefined,b);assert.deepEqual(r.data,{exists:true,available:true,mine:false});assert.equal(r.data.name,undefined);assert.equal(r.data.id,undefined);assert.equal(r.data.birthday,undefined);
 assert.equal((await f.call('entries/check-phone?phone=123')).status,400);assert.equal((await f.call('entries/check-phone?phone=0500009991',undefined,outsider)).status,403);
 assert.equal((await f.call('entries/check-phone?phone=0500009991')).data.mine,true);
 assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_limits WHERE id LIKE ?').get('search-day:%').n,before);
});

test('registry counts additions and distinct contributing companies without hidden cases',async()=>{
 const f=fixture();await f.apply();await f.apply(b);const e=await f.entry();await f.entry({workerId:e.workerId},b);const extra=await f.entry({workerId:e.workerId},b);await f.entry({workerId:e.workerId});let w=(await f.call('registry?q=Тестовый')).data.rows[0];assert.equal(w.additions,3);assert.equal(w.additionCompanies,2);
 await f.call('admin/entry',{id:extra.id,action:'hide'},admin);w=(await f.call('registry?q=Тестовый')).data.rows[0];assert.equal(w.additions,2);assert.equal(w.additionCompanies,2);assert.equal((await f.call('registry')).data.rows.length,0);
});


test('calculated database indicator adds two per completed four-day period without changing worker records',async()=>{
 const f=fixture();await f.apply();f.sql.prepare("UPDATE bl_settings SET value=? WHERE key='worker_counter_started_at'").run(new Date(Date.now()-8*86400000-1000).toISOString());const summary=(await f.call('summary')).data;assert.equal(summary.displayWorkers,20);assert.equal(summary.workers,0);assert.equal(summary.counterMode,'calculated');assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_workers').get().n,0);
});


test('registration and profile both normalize a bare company domain',async()=>{
 const f=fixture();const registration=await f.call('apply',{name:'Компания Домен',registration:'543210987',phone:'0501112233',website:'example.co.il'});assert.equal(registration.status,200);assert.equal(f.sql.prepare('SELECT website FROM bl_companies WHERE id=?').get(a.id).website,'https://example.co.il/');await f.call('moderation/companies',{id:a.id,status:'active',documentChecked:true},admin);assert.equal((await f.call('company/profile',{name:'Компания Домен',phone:'0501112233',website:'www.example.com',socialLinks:[]})).status,200);assert.equal((await f.call('company/profile')).data.website,'https://www.example.com/');
});

test('registration requires current agreement and records acceptance only with successful registration',async()=>{
 const f=fixture(),body={name:'Consent company',registration:'CONSENT-123',phone:'0501112233'};
 for(const override of [{acceptTerms:undefined},{acceptTerms:false},{termsVersion:'old'}])assert.equal((await f.call('apply',{...body,...override})).status,400);
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='terms_accepted'").get().n,0);
 assert.equal((await f.call('apply',{...body,lang:'he'})).status,200);
 const audit=f.sql.prepare("SELECT actor,target,created FROM bl_audit WHERE action='terms_accepted'").get();assert.equal(audit.actor,a.id);assert.deepEqual(JSON.parse(audit.target),{version:TERMS_VERSION,language:'he'});assert.ok(audit.created);
 assert.equal((await f.call('apply',body)).status,400);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='terms_accepted'").get().n,1);
});

test('explicit campaign types partition a mixed group, including pending and suspended registrations',async t=>{
 const f=fixture(),sent=mockSms(t,f);await connectSms(f);const groupId=crypto.randomUUID();await f.call(smsPath+'/groups',{id:groupId,name:'Mixed'},admin);
 const recipients=['0501112233','0502223344','0503334455','0504445566'].map(phone=>({phone}));await f.call(smsPath+'/group/members',{id:groupId,items:recipients},admin);
 for(const [i,status]of ['active','pending','suspended'].entries())f.sql.prepare('INSERT INTO bl_companies(id,email,name,registration,phone,status,created) VALUES(?,?,?,?,?,?,?)').run('mixed'+i,'mixed'+i+'@example.test','Mixed '+i,'MIXED-'+i,invitationPhone(recipients[i].phone).slice(1),status,new Date().toISOString());
 const rows=(await f.call(smsPath+'/group?id='+groupId,undefined,admin)).data.rows;assert.equal(rows.filter(r=>r.registered).length,3);assert.equal(rows.filter(r=>r.informable).length,2);
 const invite=await f.call(smsPath+'/campaign',smsCampaign({groupId,kind:'invitation',recipients}),admin);assert.equal(invite.status,200);assert.deepEqual(f.sql.prepare('SELECT phone FROM bl_sms_recipients WHERE campaign=?').all(invite.data.id).map(r=>r.phone),['+972504445566']);
 const info=await f.call(smsPath+'/campaign',smsCampaign({groupId,kind:'notice',recipients,message:'Новости {компания} {ссылка}'}),admin);assert.equal(info.status,200);assert.equal(f.sql.prepare('SELECT skip_telegram FROM bl_sms_campaigns WHERE id=?').get(info.data.id).skip_telegram,0);
 await f.call(smsPath+'/send',{id:info.data.id},admin);assert.deepEqual(sent.map(r=>r.phoneNumber).sort(),['+972501112233','+972502223344']);assert.ok(sent.every(r=>!r.message.includes('/i/')&&!r.message.includes('{ссылка}')));
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({kind:'notice',recipients:[recipients[3]]}),admin)).status,400);
 assert.equal((await f.call(smsPath+'/campaign',smsCampaign({kind:'invalid'}),admin)).status,400);
});
test('legacy invitations without a group skip registrations both before sending and during device refresh',async t=>{
 const f=fixture();let armed=false;const insert=(id,phone)=>f.sql.prepare("INSERT INTO bl_companies(id,email,name,registration,phone,status,created) VALUES(?,?,?,?,?,'pending',?)").run(id,id+'@example.test',id,id,phone,new Date().toISOString());
 const sent=mockSms(t,f,{onDevices:()=>{if(armed){armed=false;insert('during','972502223344')}}});await connectSms(f);
 const c=await f.call(smsPath+'/campaign',smsCampaign({recipients:[{phone:'0501112233'},{phone:'0502223344'}]}),admin);assert.equal(c.status,200);insert('before','972501112233');armed=true;
 assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).data.remaining,0);assert.equal(sent.length,0);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_sms_recipients WHERE campaign=? AND status='skipped' AND error='Компания уже зарегистрирована'").get(c.data.id).n,2);
});
test('information campaigns recheck registration and blocked access immediately before send',async t=>{
 const f=fixture();let armed=false;const sent=mockSms(t,f,{onDevices:()=>{if(armed){armed=false;f.sql.prepare("UPDATE bl_companies SET status='suspended'").run()}}});await connectSms(f);await f.apply();
 const c=await f.call(smsPath+'/campaign',smsCampaign({kind:'notice',recipients:[{phone:'0500001234'}],message:'Новости'}),admin);assert.equal(c.status,200);armed=true;
 assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).data.remaining,0);assert.equal(sent.length,0);assert.equal(f.sql.prepare('SELECT status FROM bl_sms_recipients WHERE campaign=?').get(c.data.id).status,'skipped');
});

test('custom information SMS uses the current company profile name instead of imported or submitted names',async t=>{
 const f=fixture(),sent=mockSms(t,f);await connectSms(f);const groupId=crypto.randomUUID();await f.call(smsPath+'/groups',{id:groupId,name:'Names'},admin);await f.call(smsPath+'/group/members',{id:groupId,items:[{phone:'0500001234',name:'Old contact person'}]},admin);await f.apply();
 f.sql.prepare('UPDATE bl_companies SET name=? WHERE id=?').run('LikeMoving',a.id);
 assert.equal((await f.call(smsPath+'/group?id='+groupId,undefined,admin)).data.rows[0].company_name,'LikeMoving');
 const c=await f.call(smsPath+'/campaign',smsCampaign({groupId,kind:'notice',message:'Здравствуйте, {компания}! Ваше сообщение для {компания}.',recipients:[{phone:'0500001234',name:'Untrusted old name'}]}),admin);assert.equal(c.status,200);
 const row=f.sql.prepare('SELECT name,message FROM bl_sms_recipients WHERE campaign=?').get(c.data.id);assert.equal(row.name,'LikeMoving');assert.equal(row.message,'Здравствуйте, LikeMoving! Ваше сообщение для LikeMoving.');await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(sent.at(-1).message,row.message);
 const plain=await f.call(smsPath+'/campaign',smsCampaign({kind:'notice',message:'Любой собственный текст без обращения',recipients:[{phone:'0500001234',name:'Not the profile name'}]}),admin);assert.equal(plain.status,200);assert.equal(f.sql.prepare('SELECT message FROM bl_sms_recipients WHERE campaign=?').get(plain.data.id).message,'Любой собственный текст без обращения');
});

test('admin company recognition reflects published contributions and phone proof follows the actual number',async()=>{
 const f=fixture();await f.apply();const e=await f.entry();let row=(await f.call('admin/companies',undefined,admin)).data.find(c=>c.id===a.id);assert.ok(row.phone_verified);assert.equal(row.first_publication,1);assert.ok(row.contributions>=1);
 const moderation=(await f.call('moderation/companies',undefined,admin)).data.find(c=>c.id===a.id);assert.equal(moderation.first_publication,1);assert.equal(moderation.contribution_count,row.contributions);
 await f.call('admin/company',{id:a.id,action:'details',name:'Renamed company',registration:'REG-0000-a',phone:'0500001234'},admin);assert.ok(f.sql.prepare('SELECT phone_verified FROM bl_companies WHERE id=?').get(a.id).phone_verified);
 assert.equal((await f.call('admin/company',{id:a.id,action:'details',name:'Renamed company',registration:'REG-0000-a',phone:'0505556677'},admin)).status,200);row=(await f.call('admin/companies',undefined,admin)).data.find(c=>c.id===a.id);assert.equal(row.phone_verified,null);assert.equal(row.phone,'972505556677');
 await f.call('admin/entry',{id:e.id,action:'hide'},admin);row=(await f.call('admin/companies',undefined,admin)).data.find(c=>c.id===a.id);assert.equal(row.first_publication,0);assert.equal(row.contributions,0);
});

test('companies get one first publication before PIN setup and all further writes require a four-digit PIN',async()=>{
 const f=fixture();await f.apply();f.sql.prepare('DELETE FROM bl_company_pins WHERE company=?').run(a.id);
 const body={...f.form(),requestId:crypto.randomUUID(),pin:''},first=await f.call('entries',body);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal((await f.call('entries',body)).data.id,first.data.id);
 const next=await f.call('entries',{...f.form(),name:'Второй Работник',phone:'0501122334',pin:''});assert.equal(next.status,403);assert.equal(next.data.pinSetupRequired,true);assert.equal((await f.call('entries/'+first.data.id+'/settlement',{pin:''})).data.pinSetupRequired,true);
 assert.equal((await f.call('company/pin',{pin:'123456',confirmPin:'123456'})).status,400);assert.equal((await f.call('company/pin',{pin:'2468',confirmPin:'2468'})).status,200);
 assert.equal((await f.call('entries',{...f.form(),name:'Второй Работник',phone:'0501122334',pin:''})).data.actionPinRequired,true);assert.equal((await f.call('entries',{...f.form(),name:'Второй Работник',phone:'0501122334',pin:'0000'})).status,403);
 assert.equal((await f.call('entries',{...f.form(),name:'Второй Работник',phone:'0501122334',pin:'2468'})).status,200);assert.equal((await f.call('entries/'+first.data.id+'/settlement',{pin:'2468'})).status,200);
});
test('concurrent first publications without a PIN cannot create more than one worker or case',async()=>{
 const f=fixture();await f.apply();f.sql.prepare('DELETE FROM bl_company_pins WHERE company=?').run(a.id);
 const atomicBatch=f.env.DB.batch;let queue=Promise.resolve();f.env.DB.batch=items=>{const result=queue.then(()=>atomicBatch(items));queue=result.catch(()=>{});return result};
 const results=await Promise.all([0,1].map(i=>f.call('entries',{...f.form(),name:'Первый Работник '+i,phone:'050777000'+i,pin:''})));assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.find(r=>r.status!==200).status,403);assert.equal(results.find(r=>r.status!==200).data.pinSetupRequired,true);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_entries').get().n,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_workers').get().n,1);
});
test('company deletion and restoration require the administrator PIN, preserve history and revoke access',async()=>{
 const f=fixture();await f.apply();const e=await f.entry(),body={id:a.id,action:'delete',confirmName:'Company a'};
 assert.equal((await f.call('admin/company-trash',body,a)).status,403);assert.equal((await f.call('admin/company-trash',body,admin)).data.adminPinSetupRequired,true);
 assert.equal((await f.call('admin/pin',{pin:'1357',confirmPin:'1357'},a)).status,403);assert.equal((await f.call('admin/pin',{pin:'1357',confirmPin:'1357'},admin)).status,200);
 const stored=f.sql.prepare('SELECT * FROM bl_admin_pins').get();assert.notEqual(stored.hash,'1357');assert.equal(stored.digits,4);
 assert.equal((await f.call('admin/company-trash',{...body,pin:''},admin)).data.actionPinRequired,true);assert.equal((await f.call('admin/company-trash',{...body,pin:'1234'},admin)).status,403);assert.equal((await f.call('admin/company-trash',{...body,pin:'1357',confirmName:'wrong'},admin)).status,400);
 assert.equal((await f.call('admin/company-trash',{...body,pin:'1357'},admin)).status,200);assert.equal((await f.call('admin/company-trash',{...body,pin:'1357'},admin)).data.changed,0);
 assert.equal((await f.call('admin/companies',undefined,admin)).data.length,0);assert.equal((await f.call('admin/companies?status=deleted',undefined,admin)).data.length,1);assert.equal((await f.call('registry?q=Работник')).status,403);
 assert.equal((await f.call('moderation/companies',{id:a.id,status:'active',documentChecked:true},admin)).status,404);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_entries WHERE id=?').get(e.id).n,1);
 assert.equal((await f.call('admin/company-trash',{...body,action:'restore',pin:'1357'},admin)).status,200);assert.equal((await f.call('registry?q=Работник')).status,200);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='company_deleted'").get().n,1);
});
test('administrator PIN lockout applies to deletion attempts and cannot be bypassed with the company PIN',async()=>{
 const f=fixture();await f.apply();await f.call('admin/pin',{pin:'1357',confirmPin:'1357'},admin);const body={id:a.id,action:'delete',confirmName:'Company a',pin:'1234'};
 for(let i=0;i<5;i++)assert.equal((await f.call('admin/company-trash',body,admin)).status,403);assert.equal((await f.call('admin/company-trash',body,admin)).status,429);assert.equal((await f.call('admin/company-trash',{...body,pin:'1357'},admin)).status,429);assert.equal(f.sql.prepare('SELECT deleted_at FROM bl_companies WHERE id=?').get(a.id).deleted_at,null);
});

test('trusted exemptions are unavailable for archived groups, expired invitations and informational campaigns',async t=>{
 for(const mode of ['archived','expired','notice']){const f=fixture();mockSms(t,f);await connectSms(f);const groupId=crypto.randomUUID();await f.call(smsPath+'/groups',{id:groupId,name:'Trusted'},admin);await f.call(smsPath+'/group/members',{id:groupId,items:[{phone:'0501112233'}]},admin);const c=(await f.call(smsPath+'/campaign',smsCampaign({groupId}),admin)).data;await f.call(smsPath+'/send',{id:c.id},admin);
 if(mode==='archived')await f.call(smsPath+'/groups',{id:groupId,name:'Trusted',archived:true},admin);if(mode==='expired')f.sql.prepare('UPDATE bl_sms_recipients SET invite_expires=?').run('2000-01-01T00:00:00Z');if(mode==='notice')f.sql.prepare("UPDATE bl_sms_campaigns SET kind='notice'").run();
 assert.equal((await f.call('apply',{name:'Ordinary company',registration:'ORDINARY-'+mode,phone:'0501112233'},outsider)).status,200);assert.equal((await f.call('session',undefined,outsider)).data.company.status,'pending');}
});


test('reimported spreadsheet phone variants stay unique and preserve the first contact name',async()=>{
 const f=fixture(),id=crypto.randomUUID();await f.call(smsPath+'/groups',{id,name:'Excel'},admin);
 const items=[{phone:'0531234567',name:'First'},{phone:'+972 53-123-4567',name:'Second'},{phone:'00972531234567',name:'Third'},{phone:531234567,name:'Fourth'},{phone:'0541234567',name:'Another'}];
 const first=await f.call(smsPath+'/group/members',{id,items},admin);assert.equal(first.status,200,JSON.stringify(first.data));assert.equal(first.data.added,2);assert.equal(first.data.excluded,3);
 const again=await f.call(smsPath+'/group/members',{id,items},admin);assert.equal(again.data.added,0);assert.equal(again.data.excluded,5);
 const rows=(await f.call(smsPath+'/group?id='+id,undefined,admin)).data.rows;assert.equal(rows.length,2);assert.equal(rows.find(r=>r.phone==='+972531234567').name,'First');
 assert.equal((await f.call(smsPath+'/group/members',{id,items:[{phone:'+12025550123'}]},admin)).status,400);
});

test('all contacts deduplicate registered group members and contact edits stay inside the address book',async()=>{
 const f=fixture(),id=crypto.randomUUID();await f.call(smsPath+'/groups',{id,name:'Contacts'},admin);
 await f.call(smsPath+'/group/members',{id,items:[{phone:'0500001234',name:'Imported'},{phone:'0531234567',name:'Other'}]},admin);await f.apply();
 const all=await f.call(smsPath+'/group?id=all',undefined,admin);assert.equal(all.status,200,JSON.stringify(all.data));assert.equal(all.data.rows.length,2);assert.equal(all.data.rows.filter(r=>r.phone==='+972500001234').length,1);
 const groups=(await f.call(smsPath+'/groups',undefined,admin)).data;assert.equal(groups.find(g=>g.id==='all').total,2);assert.equal(groups.find(g=>g.id==='registered').total,1);
 assert.equal((await f.call(smsPath+'/group/contact',{id,phone:'00972500001234',name:'Renamed'},admin)).status,200);
 assert.equal((await f.call(smsPath+'/group?id='+id,undefined,admin)).data.rows.find(r=>r.phone==='+972500001234').name,'Renamed');assert.notEqual(f.sql.prepare('SELECT name FROM bl_companies WHERE id=?').get(a.id).name,'Renamed');
 assert.equal((await f.call(smsPath+'/group/contact',{id,phone:'0531234567',name:'Intrusion'},outsider)).status,403);
 assert.equal((await f.call(smsPath+'/group/members',{id:'all',items:[{phone:'0551234567'}]},admin)).status,400);
 await f.call(smsPath+'/groups',{id,name:'Contacts',archived:true},admin);assert.equal((await f.call(smsPath+'/group/contact',{id,phone:'0531234567',name:'No'},admin)).status,404);
 assert.equal((await f.call(smsPath+'/group?id=all',undefined,admin)).data.rows.length,1);
});


test('SMS verification recovers a removed saved phone and prefers configured primary and backup devices',async t=>{
 const f=fixture();f.env.GOOGLE_CLIENT_SECRET='fixture';let list=[],ambiguous=false;const sends=[];
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  assert.equal(opts.redirect,'manual');
  if(String(url).endsWith('/devices'))return Response.json({items:list});
  sends.push(JSON.parse(opts.body));if(ambiguous)throw new Error('lost response');return Response.json({id:'remote-'+sends.length,status:'queued'});
 });
 list=[{id:'old',name:'Old',online:true}];await connectSms(f);await f.call(smsPath+'/devices',{primary:'old'},admin);
 list=[{id:'other-offline',name:'Offline',online:false},{id:'current',name:'Current',online:true}];
 const status=await f.call(smsPath,undefined,admin);assert.equal(status.data.senderNeedsSave,true);assert.equal(status.data.senders.primary,'current');assert.equal(status.data.codeSender.id,'current');
 assert.equal((await f.call('phone/request',{phone:'0531234567'},outsider)).status,200);assert.equal(sends.at(-1).deviceId,'current');
 const save=async(primary,fallback)=>f.sql.prepare("UPDATE bl_settings SET value=? WHERE key='simbridge_senders'").run(JSON.stringify({primary,fallback}));
 list=[{id:'primary',online:true},{id:'backup',online:true},{id:'current',online:true}];await save('primary','backup');
 assert.equal((await f.call('phone/request',{phone:'0531234568'},a)).status,200);assert.equal(sends.at(-1).deviceId,'primary');
 list[0].online=false;assert.equal((await f.call('phone/request',{phone:'0531234569'},b)).status,200);assert.equal(sends.at(-1).deviceId,'backup');
 list[1].online=false;assert.equal((await f.call('phone/request',{phone:'0531234570'},{id:'four',email:'four@example.test'})).status,200);assert.equal(sends.at(-1).deviceId,'current');
 list=[{id:'false-string',online:'false'},{id:'offline',online:false}];const before=sends.length;
 const offline=await f.call('phone/request',{phone:'0531234571'},{id:'five',email:'five@example.test'});assert.equal(offline.status,503);assert.equal(sends.length,before);
 list=[{id:'current',online:true},{id:'backup',online:true}];ambiguous=true;
 assert.equal((await f.call('phone/request',{phone:'0531234572'},{id:'six',email:'six@example.test'})).status,502);assert.equal(sends.length,before+1);
});


test('administrator resets one normalized phone and its associated request counters without affecting other SMS or security limits',async t=>{
 const f=fixture(),sends=mockSms(t,f);await connectSms(f);const number='972531234567',day=localDay(),utc=String(Math.floor(Date.now()/86400000)),timestamp=Date.now();
 const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join('');const h=await digest(number),other=await digest('972541234567');
 f.sql.prepare("INSERT INTO bl_phone_challenges(id,owner,phone,hash,expires,created,status,attempts) VALUES (?,?,?,?,?,?,?,?)").run('failed-code',a.id,number,'not-a-code',0,timestamp-1000,'failed',3);
 const removed=['phone-code:'+a.id+':'+day,'sms-phone:'+h+':'+utc],kept=['phone-code:'+b.id+':'+day,'sms-phone:'+other+':'+utc,'phone-verify:'+a.id+':'+day,'search-day:'+a.id+':'+day,'email-daily:'+a.id+':'+day,'sms-ip:shared:'+Math.floor(timestamp/3600000),'phone-code:'+a.id+':2000-01-01'];
 for(const id of [...removed,...kept])f.sql.prepare('INSERT INTO bl_limits(id,count) VALUES (?,6)').run(id);
 assert.equal((await f.call('phone/request',{phone:'0531234567'},a)).status,429);assert.equal(sends.length,0);
 assert.equal((await f.call('admin/sms-limits/reset',{scope:'phone',phone:'0531234567'},a)).status,403);
 assert.equal((await f.call('admin/sms-limits/reset',{scope:'phone',phone:'0531234567'},admin,{origin:'https://evil.test'})).status,403);
 for(const body of [{scope:'phone'},{scope:'phone',phone:'+12025550123'},{scope:'unexpected'},{scope:'all',phone:'0531234567'}])assert.equal((await f.call('admin/sms-limits/reset',body,admin)).status,400);
 const r=await f.call('admin/sms-limits/reset',{scope:'phone',phone:'00972531234567'},admin);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.reset,2);assert.equal(r.data.phone,'+972531234567');
 for(const id of removed)assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_limits WHERE id=?').get(id).n,0);
 for(const id of kept)assert.equal(f.sql.prepare('SELECT count FROM bl_limits WHERE id=?').get(id).count,6);
 const prior=f.sql.prepare('SELECT attempts,created,status FROM bl_phone_challenges WHERE id=?').get('failed-code');assert.equal(prior.attempts,3);assert.equal(prior.created,timestamp-1000);assert.equal(prior.status,'failed');
 assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_audit WHERE action='sms_phone_limits_reset'").get().n,1);
 assert.equal((await f.call('phone/request',{phone:'0531234567'},a)).status,200);assert.equal(sends.length,1);
});

test('SMS phone reset finds a registered company or a verified claim even before a new challenge exists',async()=>{
 const f=fixture(),day=localDay();await f.apply();
 f.sql.prepare('INSERT INTO bl_phone_claims(phone,owner,verified,method,expires) VALUES (?,?,?,?,?) ON CONFLICT(phone) DO UPDATE SET owner=excluded.owner').run('972531234567',b.id,new Date().toISOString(),'code',0);
 for(const owner of [a.id,b.id])f.sql.prepare('INSERT INTO bl_limits(id,count) VALUES (?,5)').run('phone-code:'+owner+':'+day);
 assert.equal((await f.call('admin/sms-limits/reset',{scope:'phone',phone:'0500001234'},admin)).data.reset,1);
 assert.equal((await f.call('admin/sms-limits/reset',{scope:'phone',phone:'0531234567'},admin)).data.reset,1);
 const again=await f.call('admin/sms-limits/reset',{scope:'phone',phone:'0531234567'},admin);assert.equal(again.status,200);assert.equal(again.data.reset,0);
});


test('phone limit reset includes attempts from the start of the Israeli local day across UTC midnight',async()=>{
 const f=fixture(),day=localDay();f.sql.prepare("INSERT INTO bl_phone_challenges(id,owner,phone,hash,expires,created,status) VALUES (?,?,?,?,?,?,?)").run('midnight','midnight-owner','972531234567','unused',0,Date.parse(dayStart(day)),'failed');
 const key='phone-code:midnight-owner:'+day;f.sql.prepare('INSERT INTO bl_limits(id,count) VALUES (?,5)').run(key);
 assert.equal((await f.call('admin/sms-limits/reset',{scope:'phone',phone:'0531234567'},admin)).data.reset,1);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_limits WHERE id=?').get(key).n,0);
});


test('changing a company phone requires a fresh SMS code proof and preserves the confirmed phone on failure',async t=>{
 const f=fixture();await f.apply();f.env.fixtureAutoPhoneProof=false;const sent=mockSms(t,f);await connectSms(f);
 const body={name:'Company A',phone:'0531234567',website:'',socialLinks:[]},original=f.sql.prepare('SELECT phone,phone_verified FROM bl_companies WHERE id=?').get(a.id);
 assert.equal((await f.call('company/profile',body)).status,400);
 f.sql.prepare("INSERT INTO bl_phone_claims(phone,owner,verified,method,expires) VALUES (?,?,?,'link',0)").run('972531234567',a.id,new Date().toISOString());
 assert.equal((await f.call('company/profile',body)).status,400);assert.equal((await f.call('phone/status',{phone:body.phone})).data.verified,false);
 assert.deepEqual(f.sql.prepare('SELECT phone,phone_verified FROM bl_companies WHERE id=?').get(a.id),original);
 const challenge=await f.call('phone/request',{phone:body.phone});assert.equal(challenge.status,200);const code=sent.at(-1).message.match(/BList: (\d{6})/)[1];
 assert.equal((await f.call('phone/verify',{id:challenge.data.id,phone:body.phone,code})).status,200);
 assert.equal((await f.call('company/profile',body)).status,200);assert.equal((await f.call('phone/status',{phone:body.phone})).data.verified,true);
 assert.equal(f.sql.prepare('SELECT phone FROM bl_companies WHERE id=?').get(a.id).phone,'972531234567');assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_phone_claims WHERE phone=?').get(original.phone).n,0);
});


test('requesting the same confirmed phone reuses the owner proof without another SMS or quota charge',async t=>{
 const f=fixture();await f.apply();const sends=mockSms(t,f,{offline:true});const number='972500001234',day=localDay();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(number)))).map(v=>v.toString(16).padStart(2,'0')).join('');
 const ids=['phone-code:'+a.id+':'+day,'sms-phone:'+hash+':'+Math.floor(Date.now()/86400000),'sms-ip:existing:'+Math.floor(Date.now()/3600000)];for(const id of ids)f.sql.prepare('INSERT INTO bl_limits(id,count) VALUES (?,99)').run(id);
 for(const phone of ['0500001234','+972 50-000-1234','00972500001234']){const r=await f.call('phone/request',{phone},a);assert.equal(r.status,200,JSON.stringify(r.data));assert.equal(r.data.verified,true);assert.equal(r.data.phone,'+'+number);assert.equal(r.data.id,undefined)}
 assert.equal(sends.length,0);assert.equal(f.sql.prepare('SELECT count(*) n FROM bl_phone_challenges').get().n,0);for(const id of ids)assert.equal(f.sql.prepare('SELECT count FROM bl_limits WHERE id=?').get(id).count,99);
 assert.equal((await f.call('phone/request',{phone:'0500001234'},b)).status,409);
 const different=await f.call('phone/request',{phone:'0531234567'},a);assert.equal(different.status,429);assert.notEqual(different.data.verified,true);
});

test('only current SMS code proofs skip a new send; expired and legacy link proofs require a code',async t=>{
 const f=fixture(),sends=mockSms(t,f);await connectSms(f);const now=Date.now();
 for(const [owner,phone,method,expires] of [['current','972531111111','code',now+600000],['expired','972532222222','code',now-1],['legacy','972533333333','link',0]]){
  f.sql.prepare('INSERT INTO bl_phone_claims(phone,owner,verified,method,expires) VALUES (?,?,?,?,?)').run(phone,owner,new Date().toISOString(),method,expires);
  const r=await f.call('phone/request',{phone},{id:owner,email:owner+'@example.test'});assert.equal(r.status,200,JSON.stringify(r.data));if(owner==='current'){assert.equal(r.data.verified,true);assert.equal(sends.length,0)}else{assert.equal(r.data.verified,undefined);assert.equal(typeof r.data.id,'string')}
 }
 assert.equal(sends.length,2);
});


test('SMS campaigns default to two seconds and enforce the saved pause before another send',async t=>{
 const f=fixture(),sends=mockSms(t,f);await connectSms(f);let clock=Date.now();t.mock.method(Date,'now',()=>clock);
 const form=smsCampaign({recipients:[{phone:'0501112233'},{phone:'0502223344'},{phone:'0503334455'}]});delete form.intervalSeconds;
 const c=await f.call(smsPath+'/campaign',form,admin);assert.equal(c.status,200,JSON.stringify(c.data));assert.equal((await f.call(smsPath+'/campaign?id='+c.data.id,undefined,admin)).data.interval_seconds,2);
 const first=await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(first.data.processed,1);assert.equal(first.data.remaining,2);assert.equal(first.data.retryAfterMs,2000);assert.equal(sends.length,1);
 const early=await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(early.data.processed,0);assert.equal(early.data.retryAfterMs,2000);assert.equal(sends.length,1);
 clock+=1999;assert.ok((await f.call(smsPath+'/send',{id:c.data.id},admin)).data.retryAfterMs>=1);assert.equal(sends.length,1);
 clock++;assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).data.processed,1);assert.equal(sends.length,2);
 clock+=2000;const last=await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(last.data.remaining,0);assert.equal(last.data.retryAfterMs,0);assert.equal(sends.length,3);
});

test('SMS interval is validated, idempotent and shared by campaigns using the same connection',async t=>{
 const f=fixture(),sends=mockSms(t,f);await connectSms(f);let clock=Date.now();t.mock.method(Date,'now',()=>clock);
 for(const intervalSeconds of [-1,301,1.5,'2']){const form=smsCampaign({intervalSeconds});assert.equal((await f.call(smsPath+'/campaign',form,admin)).status,400)}
 const form=smsCampaign({intervalSeconds:5}),first=await f.call(smsPath+'/campaign',form,admin);assert.equal(first.status,200);assert.equal((await f.call(smsPath+'/campaign',form,admin)).data.duplicate,true);assert.equal((await f.call(smsPath+'/campaign',{...form,intervalSeconds:3},admin)).status,409);
 const second=await f.call(smsPath+'/campaign',smsCampaign({intervalSeconds:3,recipients:[{phone:'0502223344'},{phone:'0503334455'}]}),admin);await f.call(smsPath+'/send',{id:first.data.id},admin);
 const blocked=await f.call(smsPath+'/send',{id:second.data.id},admin);assert.equal(blocked.data.processed,0);assert.equal(blocked.data.retryAfterMs,5000);assert.equal(sends.length,1);
 clock+=5000;const next=await f.call(smsPath+'/send',{id:second.data.id},admin);assert.equal(next.data.processed,1);assert.equal(next.data.retryAfterMs,3000);
 await f.call(smsPath+'/cancel',{id:second.data.id},admin);clock+=3000;assert.equal((await f.call(smsPath+'/send',{id:second.data.id},admin)).data.remaining,0);assert.equal(sends.length,2);
});

test('concurrent SMS sending tabs cannot bypass the connection lease or claim an extra recipient',async t=>{
 const f=fixture();let blocked=false,enter,release;const entered=new Promise(r=>{enter=r}),unblock=new Promise(r=>{release=r});
 const sends=mockSms(t,f,{onDevices:async()=>{if(blocked){enter();await unblock}}});await connectSms(f);
 const c=await f.call(smsPath+'/campaign',smsCampaign({intervalSeconds:2,recipients:[{phone:'0501112233'},{phone:'0502223344'}]}),admin);blocked=true;
 const active=f.call(smsPath+'/send',{id:c.data.id},admin);await entered;
 const parallel=await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(parallel.data.processed,0);assert.ok(parallel.data.retryAfterMs>=1000);assert.equal(sends.length,0);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_sms_recipients WHERE status='pending'").get().n,2);
 release();const result=await active;assert.equal(result.data.processed,1);assert.equal(sends.length,1);assert.equal(f.sql.prepare('SELECT lease_until FROM bl_sms_dispatch').get().lease_until,0);
});

test('an interrupted SMS sender lease expires and uncertain recipients are never resent',async t=>{
 const f=fixture(),sends=mockSms(t,f,{uncertain:true});await connectSms(f);let clock=Date.now();t.mock.method(Date,'now',()=>clock);
 const c=await f.call(smsPath+'/campaign',smsCampaign({intervalSeconds:2,recipients:[{phone:'0501112233'},{phone:'0502223344'}]}),admin);
 const connection=JSON.parse(f.sql.prepare("SELECT value FROM bl_settings WHERE key='simbridge_connection'").get().value).id;
 f.sql.prepare('INSERT INTO bl_sms_dispatch(connection,next_allowed,lease_until,token) VALUES(?,?,?,?)').run(connection,0,clock+60000,'interrupted');
 assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).data.processed,0);clock+=60001;
 assert.equal((await f.call(smsPath+'/send',{id:c.data.id},admin)).data.processed,1);assert.equal(sends.length,1);assert.equal(f.sql.prepare("SELECT count(*) n FROM bl_sms_recipients WHERE status='unknown'").get().n,1);
 clock+=2000;await f.call(smsPath+'/send',{id:c.data.id},admin);assert.equal(sends.length,2);assert.equal(new Set(sends.map(s=>s.externalId)).size,2);
});
