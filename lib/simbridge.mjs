import {renderSmsMessage} from './sms-message.mjs';
import {phoneCodeMessage,serviceLocale} from './service-locale.mjs';
import {previewGoogleContacts} from './google-contacts.mjs';
import {invitationPhone,israelSmsPhone,israelMobilePrefixes} from './sms-import.mjs';
import {readJsonBody} from './security.mjs';
import {smsGroupsHandle,groupMembers,REGISTERED_GROUP,ALL_GROUP} from './sms-groups.mjs';
const BASE='https://api.simbridge24.com',enc=new TextEncoder();
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const id=()=>crypto.randomUUID(),stamp=()=>new Date().toISOString();
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
async function key(env){if(!env.GOOGLE_CLIENT_SECRET)fail('Хранилище ключа отправки ещё не настроено',503);return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('blist:simbridge:v1:'+env.GOOGLE_CLIENT_SECRET)),'AES-GCM',false,['encrypt','decrypt'])}
async function seal(env,text){const iv=crypto.getRandomValues(new Uint8Array(12)),cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('sms-company-key')},await key(env),enc.encode(text)));return btoa(String.fromCharCode(...iv,...cipher))}
async function unseal(env,text){try{const raw=Uint8Array.from(atob(text),c=>c.charCodeAt(0));return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:enc.encode('sms-company-key')},await key(env),raw.slice(12)))}catch{fail('Подключите SimBridge повторно',503)}}
async function remote(token,path,body,requestId,workspaceId){
 let res;try{res=await fetch(BASE+path,{method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(12000),headers:{'x-api-key':token,'content-type':'application/json',...(workspaceId?{'X-Workspace-Id':workspaceId}:{}),...(requestId?{'Idempotency-Key':requestId}:{})},...(body?{body:JSON.stringify(body)}:{})})}catch{fail('Ответ SimBridge не получен. Проверьте доступность сервиса и повторите подключение.',502)}
 // Supported on the hosting compatibility date; never forward API keys on redirects.
 if(res.status>=300&&res.status<400)fail('SimBridge вернул перенаправление. Подключение остановлено для защиты ключа.',502);
 if(!res.ok)fail(res.status===401||res.status===403?'Проверьте API-ключ и разрешения SimBridge':res.status===429?'SimBridge ограничил отправку. Повторите позже.':'SimBridge отклонил запрос',res.status>=500?502:res.status);
 try{return await readJsonBody(res,100000)}catch{fail('Некорректный ответ SimBridge',502)}
}
const text=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)fail('Заполните обязательные поля');return v.trim()};
const validId=v=>{if(typeof v!=='string'||!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(v))fail('Неверный идентификатор запроса');return v};
export const validInviteToken=v=>typeof v==='string'&&(/^[a-f0-9]{64}$/.test(v)||/^[A-Za-z0-9_-]{22}$/.test(v));
export const trustedRegistrationSql="SELECT r.id FROM bl_sms_recipients r JOIN bl_sms_campaigns c ON c.id=r.campaign LEFT JOIN bl_sms_groups g ON g.id=c.group_id WHERE r.phone=? AND c.kind='invitation' AND c.skip_telegram=1 AND (c.group_id IS NOT NULL AND g.archived=0 AND g.skip_documents=1 OR c.group_id IS NULL AND (SELECT value FROM bl_settings WHERE key='sms_invite_skip_telegram')='true') AND r.claimed_by IS NULL AND r.invite_expires>? AND r.status IN ('queued','claimed','sent','delivered','unknown')";
export async function trustedSmsRegistration(q,phone){return q.one(trustedRegistrationSql+' ORDER BY r.created DESC,r.id LIMIT 1',invitationPhone(phone),stamp())}
export async function smsInvite(env,token,phone){
 if(!validInviteToken(token))return null;
 const row=await env.DB.prepare("SELECT r.id,r.phone,r.invite_expires,CASE WHEN c.group_id IS NULL THEN c.skip_telegram ELSE c.skip_telegram AND g.skip_documents=1 END skip_telegram,c.group_id FROM bl_sms_recipients r JOIN bl_sms_campaigns c ON c.id=r.campaign LEFT JOIN bl_sms_groups g ON g.id=c.group_id WHERE r.invite_hash=? AND c.kind='invitation' AND (c.group_id IS NULL OR g.archived=0) AND r.claimed_by IS NULL AND r.invite_expires>? AND r.status IN ('queued','claimed','sent','delivered','unknown')").bind(await digest(token),stamp()).first();
 return row&&(phone===undefined||row.phone===invitationPhone(phone))?row:null;
}
async function currentDevices(token,workspaceId){
 const response=await remote(token,'/v1/devices',undefined,undefined,workspaceId);
 if(!Array.isArray(response.items)||response.items.length>500)fail('Некорректный список устройств',502);
 return response.items.filter(d=>typeof d.id==='string').map(d=>({id:d.id,name:String(d.name||'Телефон').slice(0,150),online:d.online===true,workspaceId:d.workspaceId}));
}
function serviceCodeSender(devices,senders){
 // Only devices returned for this connection/workspace are eligible. A removed
 // saved ID must not make verification unavailable while another phone is online.
 return devices.find(d=>d.id===senders.primary&&d.online)||devices.find(d=>d.id===senders.fallback&&d.online)||devices.find(d=>d.online)||null;
}
function availableSenders(devices,senders){
 const primary=devices.find(d=>d.id===senders.primary)||devices.find(d=>d.online)||devices[0];
 const fallback=devices.find(d=>d.id===senders.fallback&&d.id!==primary?.id);
 return {primary:primary?.id||null,fallback:fallback?.id||null};
}
export async function sendPhoneCode(env,phone,code,requestId,locale){
 if(!israelSmsPhone(phone))fail('SMS доступны только для израильских мобильных номеров');
 const raw=await env.DB.prepare("SELECT value FROM bl_settings WHERE key='simbridge_connection'").first();if(!raw)fail('Подтверждение по SMS временно недоступно',503);
 const connection=JSON.parse(raw.value),token=await unseal(env,connection.secret),settings=await env.DB.prepare("SELECT value FROM bl_settings WHERE key='simbridge_senders'").first(),senders=JSON.parse(settings?.value||'{}'),list=await currentDevices(token,connection.workspaceId);
 const sender=serviceCodeSender(list,senders);
 if(!sender)fail('Подтверждение по SMS временно недоступно: телефон отправителя не в сети',503);
 const result=await remote(token,'/v1/sms/send',{deviceId:sender.id,phoneNumber:phone,message:phoneCodeMessage(code,locale),externalId:requestId,metadata:{source:'blist-phone-verification'}},requestId,connection.workspaceId);
 if(typeof result.id!=='string'||['failed','cancelled'].includes(result.status))fail('Не удалось отправить SMS-код',502);return result.id;
}
// Called only after the main API has checked the signed administrator and Origin.
export async function simbridgeHandle({path,method,body,q,env,user,rate,url}){
 const route=path.slice('admin/simbridge'.length);
 if(['/groups','/group','/group/members','/group/check','/group/contact'].includes(route))return smsGroupsHandle({route,method,body,q,url,user,rate});
 if(route==='/google/preview'&&method==='POST'){await rate('sms-google-preview',300);return previewGoogleContacts(env,user.id,body.pageToken)}
 const getConnection=async()=>{const row=await q.one("SELECT value FROM bl_settings WHERE key='simbridge_connection'");if(!row)return null;try{return JSON.parse(row.value)}catch{fail('Подключите SimBridge повторно',503)}};
 const connection=await getConnection();
 const connected=async()=>{if(!connection)fail('Сначала подключите SimBridge');return unseal(env,connection.secret)};
 const devices=currentDevices;
 const audit=action=>q.run('INSERT INTO bl_audit (id,company,actor,action,target,created) VALUES (?,?,?,?,?,?)',id(),'admin',user.id,action,'simbridge',stamp());
 if(route===''&&method==='GET'){let list=[],connectionError='';if(connection)try{list=await devices(await connected(),connection.workspaceId)}catch(e){connectionError=e.message}const saved=await q.one("SELECT value FROM bl_settings WHERE key='simbridge_senders'");let senders={};try{senders=JSON.parse(saved?.value||'{}')}catch{}const effective=availableSenders(list,senders),codeSender=serviceCodeSender(list,senders);return {connected:!!connection,reachable:!!connection&&!connectionError,devices:list,senders:effective,senderNeedsSave:!connectionError&&!!senders.primary&&senders.primary!==effective.primary,codeSender:codeSender?{id:codeSender.id,name:codeSender.name}:null,workspaceName:connection?.workspaceName||'',connectionError,skipTelegram:(await q.one("SELECT value FROM bl_settings WHERE key='sms_invite_skip_telegram'"))?.value==='true',campaigns:await q.all('SELECT id,message,device_name,fallback_name,created,skip_telegram,(SELECT count(*) FROM bl_sms_recipients r WHERE r.campaign=c.id) total FROM bl_sms_campaigns c ORDER BY created DESC LIMIT 30')}}
 if(route==='/connect'&&method==='POST'){
  await rate('sms-connect',20);const token=text(body.apiKey,1000).replace(/^Bearer\s+/i,'');if(/\s/.test(token)||token.length<16)fail('Укажите API-ключ компании SimBridge');
  let workspaceId=null,workspaceName='',list;
  const workspaces=async()=>{const r=await remote(token,'/v1/workspaces');if(!Array.isArray(r.items)||r.items.length>500)fail('Не удалось получить компании SimBridge',502);return r.items.filter(x=>typeof x.id==='string').map(x=>({id:x.id,name:String(x.name||x.id).slice(0,150)}))};
  if(body.workspaceId){const selected=(await workspaces()).find(w=>w.id===body.workspaceId);if(!selected)fail('Эта компания недоступна для данного ключа',403);workspaceId=selected.id;workspaceName=selected.name;list=await devices(token,workspaceId)}
  else try{list=await devices(token)}catch(e){if(e.status!==400)throw e;const available=await workspaces();if(!available.length)fail('По этому ключу нет доступных компаний');if(available.length>1)return {connected:false,needsWorkspace:true,workspaces:available};workspaceId=available[0].id;workspaceName=available[0].name;list=await devices(token,workspaceId)}
  const secret=await seal(env,token),value=JSON.stringify({id:await digest(token+(workspaceId?':'+workspaceId:'')),secret,workspaceId,workspaceName});
  await q.run("INSERT INTO bl_settings (key,value) VALUES ('simbridge_connection',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",value);await audit('sms_connected');return {ok:true,devices:list};
 }
 if(route==='/disconnect'&&method==='POST'){await q.run("DELETE FROM bl_settings WHERE key='simbridge_connection'");await audit('sms_disconnected');return {ok:true}}
 if(route==='/devices'&&method==='POST'){
  const list=await devices(await connected(),connection.workspaceId),primary=text(body.primary,150),fallback=body.fallback?text(body.fallback,150):null;
  if(primary===fallback||![primary,...(fallback?[fallback]:[])].every(k=>list.some(d=>d.id===k)))fail('Выберите разные доступные устройства');
  await q.run("INSERT INTO bl_settings (key,value) VALUES ('simbridge_senders',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify({primary,fallback}));await audit('sms_senders_updated');return {ok:true};
 }
 if(route==='/settings'&&method==='POST'){
  if(typeof body.skipTelegram!=='boolean')fail('Неверный формат настройки');
  await q.run("INSERT INTO bl_settings (key,value) VALUES ('sms_invite_skip_telegram',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",JSON.stringify(body.skipTelegram));await audit('sms_invite_settings');return {ok:true};
 }
 if(route==='/campaign'&&method==='POST'){
  const intervalSeconds=body.intervalSeconds??2;if(!Number.isInteger(intervalSeconds)||intervalSeconds<0||intervalSeconds>300)fail('Укажите интервал от 0 до 300 секунд');
  const prefix=body.prefix??'';if(typeof prefix!=='string'||prefix&&!israelMobilePrefixes.includes(prefix))fail('Выберите код израильского номера');
  const campaignId=validId(body.requestId),message=text(body.message,1400),deviceId=text(body.deviceId,150);
  if(!Array.isArray(body.recipients)||!body.recipients.length||body.recipients.length>500)fail('Выберите от 1 до 500 получателей');
  const seen=new Set();let rows=body.recipients.map(r=>{const phone=invitationPhone(r?.phone);if(!phone||seen.has(phone))fail('Исправьте неверные или повторяющиеся телефоны');if(!israelSmsPhone(phone))fail('SMS доступны только для израильских мобильных номеров');if(prefix&&!israelSmsPhone(phone,prefix))fail('Телефон не соответствует выбранному коду');seen.add(phone);return {phone,name:typeof r.name==='string'?r.name.trim().slice(0,150):''}});
  const groupId=body.groupId||null,kind=body.kind??(groupId===REGISTERED_GROUP?'notice':'invitation');let group=null;
  if(!['invitation','notice'].includes(kind))fail('Выберите тип рассылки');
  if(groupId===REGISTERED_GROUP&&kind!=='notice')fail('Для зарегистрированных компаний выберите информационное сообщение');
  if(groupId){const members=await groupMembers(q,groupId),allowed=new Map(members.map(m=>[m.phone,m]));if(rows.some(r=>!allowed.has(r.phone)))fail('Получатель не входит в выбранную группу');rows=rows.map(r=>({phone:r.phone,name:allowed.get(r.phone).name}));if(kind==='invitation')group=await q.one('SELECT * FROM bl_sms_groups WHERE id=? AND archived=0',groupId)}
  const companies=await q.all("SELECT '+'||phone phone,name,status FROM bl_companies WHERE '+'||phone IN (SELECT value FROM json_each(?)) ORDER BY (phone_verified IS NOT NULL) DESC,created,id",JSON.stringify(rows.map(r=>r.phone)));
  const registered=new Set(companies.map(c=>c.phone)),informable=new Set(companies.filter(c=>c.status!=='suspended').map(c=>c.phone));
  const companyNames=new Map();for(const c of companies)if(c.status!=='suspended'&&!companyNames.has(c.phone))companyNames.set(c.phone,c.name);
  rows=rows.filter(r=>kind==='notice'?informable.has(r.phone):!registered.has(r.phone)).map(r=>kind==='notice'?{...r,name:companyNames.get(r.phone)}:r);
  if(!rows.length)fail(kind==='notice'?'Нет зарегистрированных компаний для информационной рассылки':'Все выбранные компании уже зарегистрировались');
  const fallbackDevice=body.fallbackDeviceId?text(body.fallbackDeviceId,150):null;if(fallbackDevice===deviceId)fail('Основное и резервное устройства должны отличаться');
  const fingerprint=await digest(JSON.stringify({message,deviceId,fallbackDevice,rows,groupId,kind,intervalSeconds})),prior=await q.one('SELECT fingerprint FROM bl_sms_campaigns WHERE id=?',campaignId);
  if(prior){if(prior.fingerprint!==fingerprint)fail('Идентификатор уже использован',409);return {id:campaignId,duplicate:true}}
  await rate('sms-campaign',20);const token=await connected(),list=await devices(token,connection.workspaceId),sender=list.find(x=>x.id===deviceId),fallback=list.find(x=>x.id===fallbackDevice);if(!sender||fallbackDevice&&!fallback)fail('Выберите доступный телефон');if(!sender.online&&!fallback?.online)fail('Основное и резервное устройства не в сети');
  const skipTelegram=kind==='invitation'&&(groupId?!!group?.skip_documents:(await q.one("SELECT value FROM bl_settings WHERE key='sms_invite_skip_telegram'"))?.value==='true'),created=stamp();
  const statements=[['INSERT INTO bl_sms_campaigns (id,actor,connection,device,device_name,fallback_device,fallback_name,message,fingerprint,group_id,kind,skip_telegram,interval_seconds,created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',campaignId,user.id,connection.id,deviceId,sender.name,fallbackDevice,fallback?.name||null,message,fingerprint,groupId,kind,skipTelegram?1:0,intervalSeconds,created]];
  for(const r of rows){const raw=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,''),link='https://blist.moventis.co.il/';
   const rendered=renderSmsMessage({template:message,company:r.name,kind,link,language:body.lang});
   if(rendered.length>1600)fail('Сократите текст сообщения');
   statements.push(['INSERT INTO bl_sms_recipients (id,campaign,phone,name,message,status,invite_hash,invite_expires,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)',id(),campaignId,r.phone,r.name,rendered,'pending',await digest(raw),new Date(Date.now()+30*86400000).toISOString(),created,created]);
  }
  // D1 batches are atomic; cap statements to the platform batch size.
  // Each insertion is grouped into a single JSON-driven insert below.
  const recipients=statements.slice(1).map(s=>s.slice(1));
  await q.batch([statements[0],["INSERT INTO bl_sms_recipients (id,campaign,phone,name,message,status,invite_hash,invite_expires,created,updated) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),json_extract(value,'$[4]'),json_extract(value,'$[5]'),json_extract(value,'$[6]'),json_extract(value,'$[7]'),json_extract(value,'$[8]'),json_extract(value,'$[9]') FROM json_each(?)",JSON.stringify(recipients)]]);
  await audit('sms_campaign_created');return {id:campaignId};
 }
 if(route==='/campaign'&&method==='GET'){
  const campaign=await q.one('SELECT id,message,device_name,fallback_name,group_id,kind,created,skip_telegram,interval_seconds FROM bl_sms_campaigns WHERE id=?',validId(url.searchParams.get('id')));if(!campaign)fail('Рассылка не найдена',404);
  return {...campaign,recipients:await q.all("SELECT id,phone,name,message,status,device_name,remote_id,error,(SELECT c.phone_verified FROM bl_companies c WHERE '+'||c.phone=bl_sms_recipients.phone AND c.phone_verified IS NOT NULL LIMIT 1) verified,(claimed_by IS NOT NULL OR EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=bl_sms_recipients.phone)) registered FROM bl_sms_recipients WHERE campaign=? ORDER BY created,id",campaign.id)};
 }
 if(route==='/send'&&method==='POST'){
  const campaign=await q.one('SELECT * FROM bl_sms_campaigns WHERE id=?',validId(body.id));if(!campaign)fail('Рассылка не найдена',404);
  if(connection?.id!==campaign.connection)fail('Восстановите исходное подключение SimBridge',409);
  const token=await connected();
  let processed=0;
  if(campaign.group_id&&![REGISTERED_GROUP,ALL_GROUP].includes(campaign.group_id)){
   if(!await q.one('SELECT id FROM bl_sms_groups WHERE id=? AND archived=0',campaign.group_id))fail('Группа архивирована');
  }
  if(campaign.kind!=='notice')await q.run("UPDATE bl_sms_recipients SET status='skipped',error='Компания уже зарегистрирована',updated=? WHERE campaign=? AND status='pending' AND EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=bl_sms_recipients.phone)",stamp(),campaign.id);
  if(campaign.kind==='notice')await q.run("UPDATE bl_sms_recipients SET status='skipped',error='Телефон больше не входит в подтверждённую группу',updated=? WHERE campaign=? AND status='pending' AND NOT EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=bl_sms_recipients.phone AND c.status<>'suspended')",stamp(),campaign.id);
  await q.run("UPDATE bl_sms_recipients SET status='skipped',error='SMS доступны только для израильских мобильных номеров',updated=? WHERE campaign=? AND status='pending' AND NOT (length(phone)=13 AND substr(phone,1,5)='+9725' AND substr(phone,2) NOT GLOB '*[^0-9]*')",stamp(),campaign.id);
  const remaining=async()=>(await q.one("SELECT count(*) n FROM bl_sms_recipients WHERE campaign=? AND status='pending'",campaign.id)).n;
  if(!await remaining())return {processed:0,remaining:0,retryAfterMs:0};
  const clock=Date.now(),leaseToken=id();
  // One bulk sender per connection, even across campaigns and browser tabs.
  // A crashed request releases itself after the lease expires; sending rows are never replayed.
  const lease=await q.one("INSERT INTO bl_sms_dispatch(connection,next_allowed,lease_until,token) VALUES (?,0,?,?) ON CONFLICT(connection) DO UPDATE SET lease_until=excluded.lease_until,token=excluded.token WHERE bl_sms_dispatch.next_allowed<=? AND bl_sms_dispatch.lease_until<=? RETURNING connection",connection.id,clock+60000,leaseToken,clock,clock);
  if(!lease){const gate=await q.one('SELECT next_allowed,lease_until FROM bl_sms_dispatch WHERE connection=?',connection.id);return {processed:0,remaining:await remaining(),retryAfterMs:Math.max(100,gate.next_allowed-clock,gate.lease_until>clock?1000:0)}}
  let attempted=false;
  try{
   await rate('sms-batch',600);
   for(let i=0;i<(campaign.interval_seconds>0?1:3);i++){
   if(!(await q.one("SELECT id FROM bl_sms_recipients WHERE campaign=? AND status='pending' LIMIT 1",campaign.id)))break;
   const list=await devices(token,connection.workspaceId),primary=list.find(x=>x.id===campaign.device),fallback=list.find(x=>x.id===campaign.fallback_device),sender=primary?.online?primary:fallback?.online?fallback:null;
   if(!sender)fail('Основное и резервное устройства не в сети');
   const r=await q.one("UPDATE bl_sms_recipients SET status='sending',device=?,device_name=?,updated=? WHERE id=(SELECT id FROM bl_sms_recipients WHERE campaign=? AND status='pending' ORDER BY created,id LIMIT 1) AND status='pending' RETURNING *",sender.id,sender.name,stamp(),campaign.id);if(!r)break;
   if(!israelSmsPhone(r.phone)){await q.run("UPDATE bl_sms_recipients SET status='skipped',error='SMS доступны только для израильских мобильных номеров',updated=? WHERE id=? AND status='sending'",stamp(),r.id);processed++;continue}
   const registered=await q.one("SELECT 1 found FROM bl_companies WHERE '+'||phone=? LIMIT 1",r.phone),informable=campaign.kind==='notice'?await q.one("SELECT 1 found FROM bl_companies WHERE '+'||phone=? AND status<>'suspended' LIMIT 1",r.phone):null;
   if(campaign.kind==='notice'?!informable:registered){await q.run("UPDATE bl_sms_recipients SET status='skipped',error=?,updated=? WHERE id=? AND status='sending'",campaign.kind==='notice'?'Телефон больше не входит в подтверждённую группу':'Компания уже зарегистрирована',stamp(),r.id);processed++;continue}
   try{
    attempted=true;
    const result=await remote(token,'/v1/sms/send',{deviceId:sender.id,phoneNumber:r.phone,message:r.message,externalId:r.id,metadata:{source:'blist',campaign:campaign.id}},r.id,connection.workspaceId);
    const record=result.message&&typeof result.message==='object'?result.message:result;
    if(typeof record.id!=='string')fail('Доставка не подтверждена',502);
    const status=['queued','claimed','sent','delivered','failed','unknown','cancelled'].includes(record.status)?record.status:'queued';
    await q.run("UPDATE bl_sms_recipients SET status=?,remote_id=?,updated=? WHERE id=? AND status='sending'",status,record.id,stamp(),r.id);
   }catch(e){await q.run("UPDATE bl_sms_recipients SET status=?,error=?,updated=? WHERE id=? AND status='sending'",e.status>=500?'unknown':'failed',e.status>=500?'Ответ не получен. Проверьте отправку в SimBridge; автоматического повтора нет.':e.message,stamp(),r.id)}processed++;
  }
  }finally{await q.run('UPDATE bl_sms_dispatch SET next_allowed=?,lease_until=0 WHERE connection=? AND token=?',Date.now()+(attempted?campaign.interval_seconds*1000:0),connection.id,leaseToken)}
  const pending=await remaining(),gate=await q.one('SELECT next_allowed FROM bl_sms_dispatch WHERE connection=?',connection.id);
  return {processed,remaining:pending,retryAfterMs:pending?Math.max(0,gate.next_allowed-Date.now()):0};
 }
 if(route==='/cancel'&&method==='POST'){await q.run("UPDATE bl_sms_recipients SET status='cancelled',updated=? WHERE campaign=? AND status='pending'",stamp(),validId(body.id));await audit('sms_campaign_cancelled');return {ok:true}}
 if(route==='/sync'&&method==='POST'){
  const token=await connected();await rate('sms-sync',100);
  const rows=await q.all("SELECT r.id,r.remote_id FROM bl_sms_recipients r JOIN bl_sms_campaigns c ON c.id=r.campaign WHERE c.id=? AND c.connection=? AND r.remote_id IS NOT NULL AND r.status IN ('queued','claimed','sent','unknown') LIMIT 10",validId(body.id),connection.id);
  for(const r of rows){const raw=await remote(token,'/v1/messages/'+encodeURIComponent(r.remote_id),undefined,undefined,connection.workspaceId),m=raw.message&&typeof raw.message==='object'?raw.message:raw;if(m.id!==r.remote_id)continue;if(['queued','claimed','sent','delivered','failed','unknown','cancelled'].includes(m.status))await q.run('UPDATE bl_sms_recipients SET status=?,updated=? WHERE id=?',m.status,stamp(),r.id)}
  // Interrupted network requests remain uncertain rather than being sent twice.
  await q.run("UPDATE bl_sms_recipients SET status='unknown',error='Проверьте отправку в SimBridge',updated=? WHERE status='sending' AND updated<?",stamp(),new Date(Date.now()-120000).toISOString());return {ok:true};
 }
 fail('Раздел не найден',404);
}
