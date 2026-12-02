import {invitationPhone} from './sms-import.mjs';
export const CONTACTS_SCOPE='https://www.googleapis.com/auth/contacts.readonly';
const enc=new TextEncoder(),norm=s=>String(s||'').trim().toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/\s+/g,' ');
const phone=s=>{let n=String(s||'').replace(/\D/g,'');if(n.startsWith('00'))n=n.slice(2);if(/^0[2-9]\d{7,8}$/.test(n))n='972'+n.slice(1);return n.slice(0,15)};
const fail=(message,status=502)=>{throw Object.assign(new Error(message),{status})};
async function key(env){if(!env.GOOGLE_CLIENT_SECRET)fail('Подключение Google недоступно',503);return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode('blist:google-contacts:v1:'+env.GOOGLE_CLIENT_SECRET)),'AES-GCM',false,['encrypt','decrypt'])}
export async function sealContactToken(env,owner,value){const iv=crypto.getRandomValues(new Uint8Array(12)),data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(owner)},await key(env),enc.encode(value)));return btoa(String.fromCharCode(...iv,...data))}
async function unseal(env,owner,value){const raw=Uint8Array.from(atob(value),c=>c.charCodeAt(0));return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:enc.encode(owner)},await key(env),raw.slice(12)))}
export async function saveGoogleContactsGrant(env,owner,email,tokens){
 if(!String(tokens.scope||'').split(' ').includes(CONTACTS_SCOPE))fail('Разрешите чтение Google Контактов',400);
 if(!tokens.refresh_token)fail('Подключите Google Контакты повторно',400);
 const refresh=await sealContactToken(env,owner,tokens.refresh_token);
 await env.DB.prepare('INSERT INTO bl_google_contacts (company,email,refresh) VALUES (?,?,?) ON CONFLICT(company) DO UPDATE SET email=excluded.email,refresh=excluded.refresh,last_sync=NULL,page_token=NULL,sync_token=NULL,locked_until=0').bind(owner,email,refresh).run();
}
export async function syncGoogleContacts(env,owner){
 const connection=await env.DB.prepare('SELECT * FROM bl_google_contacts WHERE company=?').bind(owner).first();if(!connection)fail('Сначала подключите Google Контакты',400);
 const acquired=await env.DB.prepare('UPDATE bl_google_contacts SET locked_until=? WHERE company=? AND locked_until<? AND refresh=? RETURNING company').bind(Date.now()+90000,owner,Date.now(),connection.refresh).first();if(!acquired)return {busy:true,more:true};
 try{
  let refresh;try{refresh=await unseal(env,owner,connection.refresh)}catch{fail('Подключите Google Контакты повторно',400)}
  const tokenResponse=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:refresh,grant_type:'refresh_token'}),signal:AbortSignal.timeout(15000)});
  if(!tokenResponse.ok)fail('Подключите Google Контакты повторно',400);const token=await tokenResponse.json();if(!token.access_token)fail('Google не выдал доступ к контактам');
  const params=new URLSearchParams({personFields:'names,phoneNumbers,birthdays,metadata',pageSize:'200',requestSyncToken:'true','sources':'READ_SOURCE_TYPE_CONTACT'});
  if(connection.page_token)params.set('pageToken',connection.page_token);if(connection.sync_token)params.set('syncToken',connection.sync_token);
  const result=await fetch('https://people.googleapis.com/v1/people/me/connections?'+params,{headers:{authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(20000)});
  if(result.status===410){await env.DB.prepare('UPDATE bl_google_contacts SET page_token=NULL,sync_token=NULL,last_sync=NULL WHERE company=? AND refresh=?').bind(owner,connection.refresh).run();return {more:true,restarted:true}}
  if(!result.ok)fail(result.status===403?'Google не разрешил чтение контактов. Проверьте People API и разрешение аккаунта.':result.status===429?'Google временно ограничил синхронизацию. Повторите позже.':'Не удалось получить Google Контакты');
  const data=await result.json();let imported=0;const statements=[];
  // One provider page per request; the cursor persists so large books can resume.
  for(const person of data.connections||[]){
   if(!/^people\/[a-zA-Z0-9_-]+$/.test(person.resourceName||'')||person.metadata?.deleted)continue;
   const name=String(person.names?.find(n=>n.metadata?.primary)?.displayName||person.names?.[0]?.displayName||'').trim().slice(0,150),tel=phone(person.phoneNumbers?.find(n=>n.metadata?.primary)?.value||person.phoneNumbers?.[0]?.value),d=person.birthdays?.[0]?.date;
   if(!name&&!tel)continue;const label=name||'+'+tel;let birthday=d?.year&&d?.month&&d?.day?`${String(d.year).padStart(4,'0')}-${String(d.month).padStart(2,'0')}-${String(d.day).padStart(2,'0')}`:null;
   if(birthday&&(!Number.isFinite(Date.parse(birthday))||new Date(birthday).toISOString().slice(0,10)!==birthday||birthday<'1900-01-01'||birthday>new Date().toISOString().slice(0,10)))birthday=null;
   const timestamp=new Date().toISOString();
   statements.push(env.DB.prepare(`INSERT INTO bl_contacts (id,company,source_key,source,name,normal_name,phone,birthday,created,updated,google_name,google_phone,google_birthday)
    SELECT ?,?,?,'google',?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM bl_google_contacts WHERE company=? AND refresh=?)
    ON CONFLICT(company,source_key) DO UPDATE SET
    name=CASE WHEN name=google_name THEN excluded.name ELSE name END,
    normal_name=CASE WHEN name=google_name THEN excluded.normal_name ELSE normal_name END,
    phone=CASE WHEN phone=google_phone THEN excluded.phone ELSE phone END,
    birthday=CASE WHEN birthday IS google_birthday THEN excluded.birthday ELSE birthday END,
    google_name=excluded.google_name,google_phone=excluded.google_phone,google_birthday=excluded.google_birthday,updated=excluded.updated`).bind(crypto.randomUUID(),owner,'google:'+person.resourceName,label,norm(label),tel,birthday,timestamp,timestamp,label,tel,birthday,owner,connection.refresh));imported++;
  }
  for(let i=0;i<statements.length;i+=50)await env.DB.batch(statements.slice(i,i+50));
  await env.DB.prepare('UPDATE bl_google_contacts SET page_token=?,sync_token=?,last_sync=? WHERE company=? AND refresh=?').bind(data.nextPageToken||null,data.nextPageToken?connection.sync_token:data.nextSyncToken||null,data.nextPageToken?connection.last_sync:new Date().toISOString(),owner,connection.refresh).run();
  return {more:!!data.nextPageToken,imported};
 }finally{await env.DB.prepare('UPDATE bl_google_contacts SET locked_until=0 WHERE company=? AND refresh=?').bind(owner,connection.refresh).run()}
}

// Read-only preview: SMS imports must not persist the address book before selection.
export async function previewGoogleContacts(env,owner,pageToken){
 if(pageToken!==undefined&&(typeof pageToken!=='string'||pageToken.length>4096))fail('Неверный формат запроса',400);
 const connection=await env.DB.prepare('SELECT refresh FROM bl_google_contacts WHERE company=?').bind(owner).first();if(!connection)fail('Сначала подключите Google Контакты',400);
 let refresh;try{refresh=await unseal(env,owner,connection.refresh)}catch{fail('Подключите Google Контакты повторно',400)}
 const tokenResponse=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,refresh_token:refresh,grant_type:'refresh_token'}),signal:AbortSignal.timeout(15000)});
 if(!tokenResponse.ok)fail('Подключите Google Контакты повторно',400);const token=await tokenResponse.json();if(!token.access_token)fail('Google не выдал доступ к контактам');
 const params=new URLSearchParams({personFields:'names,phoneNumbers,metadata',pageSize:'200',sources:'READ_SOURCE_TYPE_CONTACT'});if(pageToken)params.set('pageToken',pageToken);
 const result=await fetch('https://people.googleapis.com/v1/people/me/connections?'+params,{headers:{authorization:'Bearer '+token.access_token},signal:AbortSignal.timeout(20000)});
 if(!result.ok)fail(result.status===403?'Google не разрешил чтение контактов. Проверьте People API и разрешение аккаунта.':result.status===429?'Google временно ограничил синхронизацию. Повторите позже.':'Не удалось получить Google Контакты');
 const data=await result.json(),items=[],seen=new Set();
 for(const person of data.connections||[]){if(person.metadata?.deleted)continue;const name=String(person.names?.find(n=>n.metadata?.primary)?.displayName||person.names?.[0]?.displayName||'').trim().slice(0,150);for(const number of (person.phoneNumbers||[]).slice(0,20)){const phone=invitationPhone(number.canonicalForm||number.value);if(!phone||seen.has(phone))continue;seen.add(phone);items.push({name:name||phone,phone})}}
 if(!await env.DB.prepare('SELECT company FROM bl_google_contacts WHERE company=? AND refresh=?').bind(owner,connection.refresh).first())fail('Подключите Google Контакты повторно',400);
 return {items,nextPageToken:typeof data.nextPageToken==='string'?data.nextPageToken:null};
}
