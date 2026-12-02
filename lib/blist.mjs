import {TERMS_VERSION} from './user-agreement.mjs';
import {serviceLocale,requestLanguage,digestCopy} from './service-locale.mjs';
import {companyWebsite} from './company-url.mjs';
import {simbridgeHandle,smsInvite} from './simbridge.mjs';
import {phoneVerification} from './phone-verification.mjs';
import {invitationPhone,israelSmsPhone} from './sms-import.mjs';
import {databaseCounter} from './database-counter.mjs';
import {foldedTextSql} from './text-search.mjs';
import {notificationFeed} from './notification-feed.mjs';
import {sendServiceMail} from './service-mail.mjs';
import {companyBenefits,SEARCH_LIMIT_MESSAGE,contributionScore,firstPublicationSql} from './search-policy.mjs';
import {readJsonBody,checkMutationOrigin} from './security.mjs';
import {uploadMaterial} from './material-upload.mjs';
import {supportHandle} from './support.mjs';
import {syncGoogleContacts,previewGoogleContacts} from './google-contacts.mjs';
import {checkPin,savePin} from './company-pin.mjs';
import {checkPublicationText} from './profanity.mjs';
import {adminHandle} from './admin.mjs';
import {connectVerificationBot, telegramConfigured, verificationWebhook} from './telegram-verification.mjs';

export const ADMIN_EMAIL='dmitryvnovikoff@gmail.com';
export const TIMEZONE='Asia/Jerusalem';
const uuid=()=>crypto.randomUUID(),now=()=>new Date().toISOString(),DAY=86400000;
const error=(message,status=400,extra={})=>{throw Object.assign(new Error(message),{status,...extra})};
const str=(v,min=1,max=500)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)error('Заполните обязательные поля');return v.trim()};
const moderationComment=(value,max)=>value==null?null:str(value,0,max)||null;
export const normalizeName=s=>String(s||'').trim().toLocaleLowerCase('ru-RU').replace(/ё/g,'е').replace(/\s+/g,' ');
export function normalizePhone(s){let n=String(s||'').replace(/[^0-9]/g,'');if(n.startsWith('00'))n=n.slice(2);if(/^0[2-9]\d{7,8}$/.test(n))n='972'+n.slice(1);return n}
export function validDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const d=new Date(value+'T12:00:00Z');return Number.isFinite(d.valueOf())&&d.toISOString().slice(0,10)===value}
export const localDay=(value=new Date())=>new Intl.DateTimeFormat('en-CA',{timeZone:TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(value);
export function dayStart(day){const date=new Date(day+'T00:00:00Z'),offset=new Intl.DateTimeFormat('en-US',{timeZone:TIMEZONE,timeZoneName:'shortOffset'}).formatToParts(date).find(p=>p.type==='timeZoneName').value;const m=offset.match(/GMT([+-])(\d+)(?::(\d+))?/),minutes=m?(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3]||0)):0;return new Date(date.valueOf()-minutes*60000).toISOString()}
const shiftDay=(d,n)=>new Date(new Date(d+'T12:00:00Z').valueOf()+n*DAY).toISOString().slice(0,10);
const birthday=v=>{if(!validDate(v)||v<'1900-01-01'||v>localDay())error('Укажите полную корректную дату рождения');return v};
const phone=v=>{const n=normalizePhone(v);if(n.length<8||n.length>15)error('Укажите корректный телефон');return n};
export const sha=async input=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof input==='string'?new TextEncoder().encode(input):input))).map(b=>b.toString(16).padStart(2,'0')).join('');
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin'}});
function queries(DB){return {one:(s,...a)=>DB.prepare(s).bind(...a).first(),all:async(s,...a)=>(await DB.prepare(s).bind(...a).all()).results||[],run:(s,...a)=>DB.prepare(s).bind(...a).run(),batch:(items)=>DB.batch(items.map(([s,...a])=>DB.prepare(s).bind(...a)))}}
export async function prepareDigest(env,day=localDay()){
 if(!validDate(day)||day>localDay()||day<shiftDay(localDay(),-31))error('Сводку можно подготовить за последние 31 день');
 const q=queries(env.DB),from=dayStart(shiftDay(day,-1)),to=dayStart(day);
 const entries=await q.all("SELECT id,urgent,urgent_until FROM bl_entries WHERE status='approved' AND worker IN (SELECT id FROM bl_workers WHERE deleted=0) AND approved>=? AND approved<? ORDER BY approved",from,to);
 const companies=await q.all("SELECT id,email FROM bl_companies WHERE status='active'"),urgent=entries.filter(e=>e.urgent&&e.urgent_until>now()).length;
 if(entries.length){for(const c of companies){const key=day+':'+c.id,created=now();await q.batch([
  ["INSERT INTO bl_digests (id,company,day,recipient,count,urgent_count,entry_ids,created) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(company,day) DO NOTHING",key,c.id,day,c.email,entries.length,urgent,JSON.stringify(entries.map(e=>e.id)),created],
  ["INSERT INTO bl_notifications (id,company,kind,title,body,created) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING",'digest:'+key,c.id,'daily',`Новые записи в общей базе: ${entries.length}`,JSON.stringify({day,count:entries.length,urgent,entryIds:entries.map(e=>e.id)}),created]
 ])}}
 await q.run('INSERT INTO bl_digest_runs (day,entries,companies,created) VALUES (?,?,?,?) ON CONFLICT(day) DO UPDATE SET entries=excluded.entries,companies=excluded.companies',day,entries.length,companies.length,now());
 return {day,entries:entries.length,companies:companies.length,pending:await q.all("SELECT d.id,d.day,d.recipient,d.count,d.urgent_count FROM bl_digests d JOIN bl_companies c ON c.id=d.company WHERE d.email_status='pending' AND c.status='active' AND d.day<=? ORDER BY d.day LIMIT 10",day)};
}
const htmlEscape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export async function claimEmail(env,id){
 const q=queries(env.DB),d=await q.one("SELECT d.*,c.email current_email FROM bl_digests d JOIN bl_companies c ON c.id=d.company WHERE d.id=? AND d.email_status='pending' AND c.status='active'",str(id,1,200));
 if(!d)return {claimed:false};
 const entries=await q.all("SELECT e.id,e.title,e.description,e.event_date,e.urgent,e.urgent_until,w.name,w.phone,coalesce(c.name,'BList') company_name,EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted') settled FROM bl_entries e JOIN bl_workers w ON w.id=e.worker LEFT JOIN bl_companies c ON c.id=e.company WHERE e.id IN (SELECT value FROM json_each(?)) AND e.status='approved' AND w.deleted=0 ORDER BY e.approved,e.id",d.entry_ids);
 if(!entries.length){await q.run("UPDATE bl_digests SET email_status='skipped',error='Нет доступных опубликованных записей' WHERE id=? AND email_status='pending'",d.id);return {claimed:false}}
 const changed=await q.run("UPDATE bl_digests SET email_status='sending',claimed=? WHERE id=? AND email_status='pending' AND EXISTS(SELECT 1 FROM bl_companies c WHERE c.id=bl_digests.company AND c.status='active')",now(),d.id);if(!changed.meta.changes)return {claimed:false};
 const lang=serviceLocale((await q.one('SELECT value FROM bl_settings WHERE key=?','service-language:'+d.company))?.value),copy=digestCopy(lang),dir=lang==='he'?'rtl':'ltr';
 const label=e=>e.settled?copy.settled:e.urgent&&e.urgent_until>now()?copy.urgent:copy.published;
 const text=entries.map(e=>[e.name,copy.phone+': +'+e.phone,copy.date+': '+e.event_date,copy.company+': '+e.company_name,copy.status+': '+label(e),e.title,e.description].join('\n')).join('\n\n──────────\n\n');
 const html=entries.map(e=>'<section><h2>'+htmlEscape(e.name)+'</h2><p>'+copy.phone+': <bdi>+'+htmlEscape(e.phone)+'</bdi><br>'+copy.date+': '+htmlEscape(e.event_date)+'<br>'+copy.company+': '+htmlEscape(e.company_name)+'<br>'+copy.status+': '+htmlEscape(label(e))+'</p><h3>'+htmlEscape(e.title)+'</h3><p dir="auto" style="white-space:pre-wrap">'+htmlEscape(e.description)+'</p></section>').join('<hr>');
 return {claimed:true,id:d.id,to:d.current_email,subject:'BList: '+copy.subject+' '+shiftDay(d.day,-1),html:'<div dir="'+dir+'" lang="'+lang+'"><p>'+copy.heading+'</p>'+html+'</div>',text:copy.intro+' '+shiftDay(d.day,-1)+'\n\n'+text,day:d.day};
}
export async function sendDailyDigest(env,send=sendServiceMail){
 const digest=await prepareDigest(env),result={day:digest.day,entries:digest.entries,sent:0,uncertain:0,remaining:0};
 for(const item of digest.pending){const mail=await claimEmail(env,item.id);if(!mail.claimed)continue;
  try{const messageId=await send(env,{to:mail.to,subject:mail.subject,text:mail.text});await finishEmail(env,{id:mail.id,status:'sent',messageId});result.sent++}
  catch{await finishEmail(env,{id:mail.id,status:'uncertain',error:'Доставка не подтверждена; автоматический повтор отключён'});result.uncertain++}
 }
 result.remaining=(await queries(env.DB).one("SELECT count(*) n FROM bl_digests d JOIN bl_companies c ON c.id=d.company WHERE d.email_status='pending' AND c.status='active' AND d.day<=?",digest.day)).n;
 return result;
}
export async function finishEmail(env,args){const q=queries(env.DB);if(!['sent','failed','uncertain'].includes(args.status))error('Неверный статус доставки');if(args.status==='sent'&&!args.messageId)error('Нужен идентификатор подтверждённой отправки');const result=await q.run("UPDATE bl_digests SET email_status=?,message_id=?,sent=?,error=? WHERE id=? AND email_status='sending'",args.status,args.messageId?str(args.messageId,1,200):null,args.status==='sent'?now():null,args.error?str(args.error,1,1000):null,str(args.id,1,200));return {ok:!!result.meta.changes}}
export async function simpleHandle(req,env,user){
 const url=new URL(req.url),path=url.pathname.replace(/^\/api\//,''),method=req.method;
 try{
  if(path==='health')return response({ok:true,version:6});
  if(!env.DB)error('База данных ещё подключается',503);
  if(path==='telegram/verification')return verificationWebhook(req,env);
  const q=queries(env.DB),admin=!!user&&user.email?.toLowerCase()===ADMIN_EMAIL;
  const signed=()=>{if(!user)error('Войдите в кабинет',401)};
  const company=user?await q.one('SELECT * FROM bl_companies WHERE id=?',user.id):null;
  const benefits=user?await companyBenefits(env.DB,user.id):{participant:false,searchLimit:30,urgentLimit:1};
  const allowed=()=>{signed();if(!admin&&company?.status!=='active')error('Доступ откроется после проверки компании',403)};
  const moderate=()=>{allowed();if(!admin)error('Действие доступно администратору',403)};
  const own=id=>{if(!admin&&id!==user?.id)error('Эта запись принадлежит другой компании',403)};
  const audit=(action,target)=>q.run('INSERT INTO bl_audit (id,company,actor,action,target,created) VALUES (?,?,?,?,?,?)',uuid(),company?.id||'admin',user.id,action,target,now());
  const notify=(id,title,data,kind='status')=>q.run('INSERT INTO bl_notifications (id,company,kind,title,body,created) VALUES (?,?,?,?,?,?)',uuid(),id,kind,title,JSON.stringify(data),now());
  const rate=async(action,max)=>{const key=action+':'+(user?.id||'anonymous')+':'+localDay();const r=await q.one('INSERT INTO bl_limits (id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',key);if(r.count>max)error('Достигнут дневной лимит запросов',429)};
  if(!['GET','POST'].includes(method))error('Метод не поддерживается',405);
  checkMutationOrigin(req);
  let body={};if(method==='POST'&&!path.endsWith('/materials'))body=await readJsonBody(req,350000);
  if(path==='language'&&method==='POST'){signed();const lang=serviceLocale(body.lang);await q.run('INSERT INTO bl_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value<>excluded.value','service-language:'+user.id,lang);return response({language:lang})}
  if(path==='session'){
   let verification=null;
   if(company?.status==='pending'){
    const record=await q.one('SELECT code,received FROM bl_company_verification WHERE company=?',company.id);
    const bot=telegramConfigured(env)?await q.one("SELECT value FROM bl_settings WHERE key='telegram_verification_bot'"):null;
    if(record)verification={...record,link:bot?bot.value+'?start='+record.code:null};
   }
   const banner=await q.one("SELECT value FROM bl_settings WHERE key='public_banner'");
   return response({user:user?{email:user.email}:null,admin,company:company?{...company,activeParticipant:benefits.participant,participantTier:benefits.tier,contributions:benefits.contributions,firstPublication:benefits.firstPublication}:null,verification,banner:banner?.value||'',timezone:TIMEZONE});
  }
  if(path.startsWith('phone/'))return response(await phoneVerification({path,body,method,env,q,user,req,rate}));
  if(path==='apply'&&method==='POST'){
   signed();
   if(admin)error('Вы уже являетесь администратором');
   if(company)error('Заявка уже существует');
   if(body.acceptTerms!=='yes'||body.termsVersion!==TERMS_VERSION)error('Примите актуальное пользовательское соглашение и правила публикации');
   await rate('apply',5);
   const name=str(body.name,2,150),registration=str(body.registration,5,40),contact=israelSmsPhone(body.phone)?.slice(1);if(!contact)error('Укажите израильский мобильный номер: 0531234567 или +972531234567');
   let website;try{website=companyWebsite(body.website)}catch(e){error(e.message)}
   const invitation=body.invite?await smsInvite(env,body.invite,contact):null,invite=invitation?.skip_telegram&&(invitation.group_id||(await q.one("SELECT value FROM bl_settings WHERE key='sms_invite_skip_telegram'"))?.value==='true')?invitation:null;
   if(body.invite&&!invitation)error('Приглашение недействительно или телефон не совпадает. Проверьте номер из SMS либо подайте обычную заявку.');
   if(await q.one('SELECT id FROM bl_companies WHERE phone=? AND phone_verified IS NOT NULL LIMIT 1',contact))error('Телефон уже подтверждён за другой компанией. Войдите в её кабинет или обратитесь в поддержку.',409);
   const proof=await q.one('SELECT owner,expires FROM bl_phone_claims WHERE phone=?',contact),time=Date.now();
   if(proof&&proof.owner!==user.id&&(proof.expires===0||proof.expires>time))error('Телефон уже привязан к другому кабинету',409);
   if(!invitation&&(!proof||proof.owner!==user.id||proof.expires!==0&&proof.expires<=time))error('Подтвердите телефон по SMS');
   const result=await q.batch([
    ["INSERT INTO bl_companies (id,email,name,registration,phone,website,status,phone_verified,created) SELECT ?,?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM bl_companies WHERE phone=? AND phone_verified IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM bl_phone_claims WHERE phone=? AND owner<>? AND (expires=0 OR expires>?)) AND (EXISTS(SELECT 1 FROM bl_phone_claims WHERE phone=? AND owner=? AND (expires=0 OR expires>?)) OR EXISTS(SELECT 1 FROM bl_sms_recipients WHERE id=? AND claimed_by IS NULL AND invite_expires>?)) ON CONFLICT DO NOTHING",user.id,user.email.toLowerCase(),name,registration,contact,website,invite?'active':'pending',now(),now(),contact,contact,user.id,time,contact,user.id,time,invitation?.id||'',now()],
    ["INSERT INTO bl_phone_claims (phone,owner,verified,method,expires) SELECT ?,?,?,?,0 WHERE EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND phone=?) ON CONFLICT(phone) DO UPDATE SET owner=excluded.owner,verified=excluded.verified,method=excluded.method,expires=0",contact,user.id,now(),invitation?'link':'code',user.id,contact],
    ["UPDATE bl_sms_recipients SET claimed_by=? WHERE id=? AND claimed_by IS NULL AND EXISTS(SELECT 1 FROM bl_companies WHERE id=?)",user.id,invitation?.id||'',user.id],
    ["INSERT INTO bl_audit (id,company,actor,action,target,created) SELECT ?,?,?, 'sms_invite_registered',?,? WHERE EXISTS(SELECT 1 FROM bl_sms_recipients WHERE id=? AND claimed_by=?)",uuid(),user.id,user.id,invitation?.id||'',now(),invitation?.id||'',user.id],
    ["INSERT INTO bl_audit (id,company,actor,action,target,created) SELECT ?,?,?, 'terms_accepted',?,? WHERE EXISTS(SELECT 1 FROM bl_companies WHERE id=?)",uuid(),user.id,user.id,JSON.stringify({version:TERMS_VERSION,language:requestLanguage(req,body.lang)}),now(),user.id],
    ["INSERT INTO bl_company_verification (company,code) SELECT id,? FROM bl_companies WHERE id=? AND status='pending' ON CONFLICT(company) DO NOTHING",uuid(),user.id],
   ]);
   if(!result[0].meta.changes)error('Заявка с таким аккаунтом или номером компании уже существует',409);
   await q.run('INSERT INTO bl_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value','service-language:'+user.id,requestLanguage(req,body.lang));
   return response({ok:true});
  }
  if(path.startsWith('support/'))return response(await supportHandle({path,method,body,url,q,user,company,admin,error,str,uuid,now,rate}));
  allowed();
  if(path==='company/profile'){
   if(!company||company.status!=='active')error('Профиль доступен проверенной компании',403);
   if(method==='GET')return response({name:company.name,phone:company.phone,phoneVerified:company.phone_verified,website:company.website||'',socialLinks:JSON.parse(company.social_links||'[]'),registration:company.registration,email:company.email});
   const name=str(body.name,2,150),contact=israelSmsPhone(body.phone)?.slice(1);if(!contact)error('Укажите израильский мобильный номер: 0531234567 или +972531234567');checkPublicationText(name);
   const web=value=>{if(value==null||value==='')return null;const text=str(value,1,500);try{const u=new URL(text);if(!['https:','http:'].includes(u.protocol)||!u.hostname.includes('.')||u.username||u.password)throw new Error();return u.href}catch{error('Укажите корректный адрес сайта (https://example.com)')}};
   let website;try{website=companyWebsite(body.website)}catch(e){error(e.message)}
   if(!Array.isArray(body.socialLinks)||body.socialLinks.length>5||body.socialLinks.some(x=>typeof x!=='string'||!x.trim()))error('Укажите не более 5 ссылок на соцсети');
   const socialLinks=[...new Set(body.socialLinks.map(web))];
   if(contact!==company.phone){if(await q.one('SELECT id FROM bl_companies WHERE phone=? AND phone_verified IS NOT NULL AND id<>?',contact,user.id))error('Телефон уже подтверждён за другой компанией. Войдите в её кабинет или обратитесь в поддержку.',409);if(!await q.one('SELECT phone FROM bl_phone_claims WHERE phone=? AND owner=? AND (expires=0 OR expires>?)',contact,user.id,Date.now()))error('Подтвердите новый телефон по SMS')}
   await rate('profile',30);
   const saved=await q.batch([["UPDATE bl_companies SET name=?,phone=?,website=?,social_links=?,phone_verified=CASE WHEN phone=? THEN phone_verified ELSE (SELECT verified FROM bl_phone_claims WHERE phone=? AND owner=?) END WHERE id=? AND (phone=? OR EXISTS(SELECT 1 FROM bl_phone_claims WHERE phone=? AND owner=? AND (expires=0 OR expires>?)))",name,contact,website,JSON.stringify(socialLinks),contact,contact,user.id,user.id,contact,contact,user.id,Date.now()],["UPDATE bl_phone_claims SET expires=0 WHERE phone=? AND owner=? AND EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND phone=?)",contact,user.id,user.id,contact],["DELETE FROM bl_phone_claims WHERE owner=? AND phone=? AND phone<>? AND EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND phone=?)",user.id,company.phone,contact,user.id,contact],['INSERT INTO bl_audit (id,company,actor,action,target,created) VALUES (?,?,?,?,?,?)',uuid(),company.id,user.id,'company_profile_updated',company.id,now()]]);if(!saved[0].meta.changes)error('Подтвердите новый телефон по SMS');
   return response({ok:true});
  }
  if(path==='urgent'){
   if(method!=='GET')error('Метод не поддерживается',405);
   const page=Math.max(1,Math.min(10000,Number(url.searchParams.get('page'))||1)),stamp=now();
   const where="e.status='approved' AND e.urgent=1 AND e.urgent_until>? AND w.deleted=0";
   const total=(await q.one('SELECT count(*) n FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE '+where,stamp)).n;
   const rows=await q.all("SELECT e.id,e.worker,e.company,e.title,e.urgent_reason,e.urgent_until,e.created,w.name,w.phone,coalesce(c.name,'BList') company_name,(SELECT count(*) FROM bl_urgent_comments x WHERE x.entry=e.id) comments FROM bl_entries e JOIN bl_workers w ON w.id=e.worker LEFT JOIN bl_companies c ON c.id=e.company WHERE "+where+' ORDER BY e.created DESC,e.id LIMIT 20 OFFSET ?',stamp,(Math.floor(page)-1)*20);
   const quota=await q.all('SELECT created FROM bl_urgent_quota WHERE company=? AND created>? ORDER BY created',user.id,Date.now()-7*DAY),nextAllowed=quota.length>=benefits.urgentLimit?quota[quota.length-benefits.urgentLimit].created+7*DAY:0;
   return response({rows,total,urgentLimit:benefits.urgentLimit,remainingPublications:Math.max(0,benefits.urgentLimit-quota.length),page:Math.floor(page),pages:Math.max(1,Math.ceil(total/20)),canPublish:Date.now()>=nextAllowed,nextAllowed:nextAllowed?new Date(nextAllowed).toISOString():null});
  }
  const urgentComments=path.match(/^urgent\/([^/]+)\/comments$/);
  if(urgentComments){
   const entry=await q.one("SELECT e.id,e.company FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE e.id=? AND e.status='approved' AND e.urgent=1 AND e.urgent_until>? AND w.deleted=0",urgentComments[1],now());
   if(!entry)error('Срочный розыск закрыт или недоступен',404);
   if(method==='GET')return response((await q.all("SELECT x.id,x.body,x.created,x.anonymous,x.useful,(?=1 AND x.company<>?) AS canMarkUseful,CASE WHEN x.anonymous=1 THEN 'Анонимная компания' ELSE coalesce(c.name,'BList') END company_name,CASE WHEN ?=1 AND x.anonymous=1 THEN c.name ELSE NULL END author_name FROM bl_urgent_comments x LEFT JOIN bl_companies c ON c.id=x.company WHERE x.entry=? ORDER BY x.created DESC,x.id DESC LIMIT 50",(admin||entry.company===user.id)?1:0,entry.company,admin?1:0,entry.id)).reverse());
   if(!admin&&company?.status!=='active')error('Комментарии доступны проверенным компаниям',403);
   if(body.action==='useful'){
    if(!admin&&entry.company!==user.id)error('Только автор розыска может отметить полезный ответ',403);
    if(typeof body.useful!=='boolean')error('Неверный формат запроса');
    const comment=await q.one('SELECT id,company FROM bl_urgent_comments WHERE id=? AND entry=?',str(body.commentId,1,100),entry.id);
    if(!comment)error('Комментарий не найден',404);
    if(comment.company===entry.company||comment.company===user.id)error('Собственные ответы не учитываются',409);
    await q.run('UPDATE bl_urgent_comments SET useful=? WHERE id=?',body.useful?1:0,comment.id);
    await audit('urgent_comment_useful',comment.id);
    return response({ok:true});
   }
   const text=str(body.text,1,2000),id=str(body.requestId,36,36);if(!/^[a-f0-9-]{36}$/i.test(id))error('Неверный идентификатор запроса');checkPublicationText(text);
   if(body.anonymous!==undefined&&typeof body.anonymous!=='boolean')error('Неверный формат запроса');
   const anonymous=body.anonymous===true?1:0;
   const prior=await q.one('SELECT entry,company,body,anonymous FROM bl_urgent_comments WHERE id=?',id);if(prior){if(prior.company!==user.id||prior.entry!==entry.id||prior.body!==text||prior.anonymous!==anonymous)error('Идентификатор сообщения уже использован',409);return response({ok:true})}
   await rate('urgent-comment',50);
   await q.batch([['INSERT INTO bl_urgent_comments (id,entry,company,body,anonymous,created) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING',id,entry.id,user.id,text,anonymous,now()],["INSERT INTO bl_notifications (id,company,kind,title,body,created) SELECT ?,?,'urgent_comment','Новый комментарий к вашему срочному розыску',?,? WHERE ?<>? AND EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND status='active') ON CONFLICT(id) DO NOTHING",'urgent-comment:'+id,entry.company,JSON.stringify({entryId:entry.id,commentId:id}),now(),entry.company,user.id,entry.company]]);
   return response({ok:true});
  }
  if(path==='company/pin'){if(!company||company.status!=='active')error('Нужна активная компания',403);if(method==='GET')return response({configured:!!await q.one('SELECT company FROM bl_company_pins WHERE company=?',user.id)});await rate('pin-change',20);await savePin(q,user.id,body,error);await audit('company_pin_changed',user.id);return response({ok:true})}
  if(!admin&&/^workers\//.test(path)&&await q.one('SELECT id FROM bl_workers WHERE id=? AND deleted=1',path.split('/')[1]))error('Карточка не найдена',404);
  const requirePin=async()=>{if(!admin)await checkPin(q,user.id,body.pin,error)};

  if(path.startsWith('admin/')){
   moderate();
   if(path==='admin/simbridge'||path.startsWith('admin/simbridge/'))return response(await simbridgeHandle({path,method,body,q,env,user,rate,url}));
   return response(await adminHandle({path,method,body,url,q,user,now,uuid,str,error,phone,validDate,localDay}));
  }
  if(path==='moderation/telegram'){
   moderate();
   if(method==='GET'){
    const bot=await q.one("SELECT value FROM bl_settings WHERE key='telegram_verification_bot'");
    return response({configured:telegramConfigured(env),link:telegramConfigured(env)?bot?.value||null:null});
   }
   let link;
   try { link=await connectVerificationBot(env); }
   catch(e){error(e.message.startsWith('Telegram отклонил запрос')||e.message.startsWith('Задайте')||e.message.startsWith('Добавьте')||e.message.startsWith('Нужен')?e.message:'Не удалось подключиться к Telegram',502)}
   await q.run("INSERT INTO bl_settings (key,value) VALUES ('telegram_verification_bot',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",link);
   await audit('telegram_verification_connected','telegram');
   return response({link,configured:true});
  }
  if(path==='summary'){const counts=await q.one("SELECT count(*) AS total FROM bl_workers w WHERE w.deleted=0 AND EXISTS (SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.status='approved')");const urgent=await q.one("SELECT count(DISTINCT worker) AS total FROM bl_entries WHERE status='approved' AND worker IN (SELECT id FROM bl_workers WHERE deleted=0) AND urgent=1 AND urgent_until>?",now());const offset=Number((await q.one("SELECT value FROM bl_settings WHERE key='worker_counter_offset'"))?.value||0);const startedAt=(await q.one("SELECT value FROM bl_settings WHERE key='worker_counter_started_at'"))?.value;return response({workers:counts.total,counterMode:'calculated',counterStartedAt:startedAt,displayWorkers:databaseCounter(counts.total,offset,startedAt),urgent:urgent.total,pending:admin?(await q.one("SELECT count(*) AS n FROM bl_entries WHERE status='pending'")).n:(await q.one("SELECT count(*) AS n FROM bl_entries WHERE company=? AND status='pending'",user.id)).n})}
  if(path==='search-status')return response({limit:admin?null:benefits.searchLimit,remaining:admin?null:Math.max(0,benefits.searchLimit-((await q.one('SELECT count FROM bl_limits WHERE id=?','search-day:'+user.id+':'+localDay()))?.count||0)),timezone:TIMEZONE});
  if(path==='registry'){
   if(method!=='GET')error('Метод не поддерживается',405);
   const mine=url.searchParams.get('scope')==='mine';let remaining=null;
   const search=(url.searchParams.get('q')||'').trim().slice(0,120),dob=url.searchParams.get('birthday')||'',page=Math.max(1,Math.min(10000,Number(url.searchParams.get('page'))||1)),urgent=url.searchParams.get('urgent')==='1';let where="w.deleted=0 AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.status='approved')",args=[];
   if(dob)birthday(dob);
   if(mine){where="w.deleted=0 AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.company=?)";args.push(user.id)}
   else{
    if(search.length<2&&!dob)return response({rows:[],total:0,page:1,pages:1,searchRequired:true});
    if(!admin){const counter=await q.one(`INSERT INTO bl_limits (id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 WHERE count<${benefits.searchLimit} RETURNING count`,'search-day:'+user.id+':'+localDay());if(!counter)error(SEARCH_LIMIT_MESSAGE,429);remaining=benefits.searchLimit-counter.count}
   }
   if(search){where+=" AND (w.normal_name LIKE ? ESCAPE '!' OR w.phone=? OR w.birthday=?)";args.push('%'+normalizeName(search).replace(/[!%_]/g,'!$&')+'%',normalizePhone(search),search)}
   if(dob){birthday(dob);where+=' AND w.birthday=?';args.push(dob)}
   if(urgent){where+=" AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.status='approved' AND e.urgent=1 AND e.urgent_until>?)";args.push(now())}
   const total=(await q.one('SELECT count(*) AS n FROM bl_workers w WHERE '+where,...args)).n;
   const rows=await q.all("SELECT w.id,w.name,w.birthday,w.phone,(SELECT count(*) FROM bl_materials pm JOIN bl_entries pe ON pe.id=pm.entry WHERE pe.worker=w.id AND pm.type IN ('image/png','image/jpeg')) AS photoCount,(SELECT count(*) FROM bl_entries e WHERE e.worker=w.id AND e.status='approved') AS entries,(SELECT count(*) FROM bl_entries e WHERE e.worker=w.id AND e.status='approved' AND e.kind='addition') AS additions,(SELECT count(DISTINCT company) FROM bl_entries e WHERE e.worker=w.id AND e.status='approved' AND e.kind='addition') AS additionCompanies,(SELECT count(*) FROM bl_entries e WHERE e.worker=w.id AND e.status='approved' AND NOT EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted')) AS openCases,(SELECT max(approved) FROM bl_entries e WHERE e.worker=w.id AND e.status='approved') AS updated,EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.status='approved' AND e.urgent=1 AND e.urgent_until>?) AS urgent FROM bl_workers w WHERE "+where+' ORDER BY updated DESC,w.id LIMIT 30 OFFSET ?',now(),...args,(page-1)*30);return response({rows,total,page,pages:Math.max(1,Math.ceil(total/30)),remaining});
  }
  const acquaintanceMatch=path.match(/^workers\/([^/]+)\/acquaintance$/);
  if(acquaintanceMatch){
   if(method!=='POST')error('Метод не поддерживается',405);
   if(company?.status!=='active')error('Подтвердить знакомство может проверенная компания',403);
   const worker=acquaintanceMatch[1];
   if(!await q.one("SELECT id FROM bl_entries WHERE worker=? AND status='approved' AND EXISTS(SELECT 1 FROM bl_workers w WHERE w.id=bl_entries.worker AND w.deleted=0)",worker))error('Карточка недоступна',404);
   if(typeof body.known!=='boolean')error('Укажите подтверждение знакомства');
   if(body.known)await q.run('INSERT INTO bl_acquaintances (worker,company,created) VALUES (?,?,?) ON CONFLICT DO NOTHING',worker,user.id,now());
   else await q.run('DELETE FROM bl_acquaintances WHERE worker=? AND company=?',worker,user.id);
   return response({ok:true});
  }
  const editWorker=path.match(/^workers\/([^/]+)\/update$/);if(editWorker){moderate();if(method!=='POST')error('Метод не поддерживается',405);const w=await q.one('SELECT * FROM bl_workers WHERE id=?',editWorker[1]);if(!w)error('Карточка не найдена',404);const name=str(body.name,2,150),dob=birthday(body.birthday),tel=phone(body.phone),identityKey=tel+'|'+dob;const duplicate=await q.one('SELECT id FROM bl_workers WHERE phone=? AND id!=?',tel,w.id);if(duplicate)error('Другая карточка уже содержит этот телефон. Сверьте имя и дату рождения.',409);const updated=await q.run('UPDATE bl_workers SET name=?,normal_name=?,birthday=?,phone=?,identity_key=? WHERE id=? AND NOT EXISTS(SELECT 1 FROM bl_workers other WHERE other.phone=? AND other.id!=?)',name,normalizeName(name),dob,tel,identityKey,w.id,tel,w.id);if(!updated.meta.changes)error('Другая карточка уже содержит этот телефон. Сверьте имя и дату рождения.',409);await audit('worker_corrected',w.id);return response({ok:true})}
  const workerMatch=path.match(/^workers\/([^/]+)$/);
  if(workerMatch){
   const w=await q.one('SELECT id,name,birthday,phone FROM bl_workers WHERE id=? AND deleted=0',workerMatch[1]);
   if(!w)error('Карточка не найдена',404);
   const entries=await q.all(`SELECT e.*,max(e.created,coalesce(e.approved,e.created),coalesce(s.reviewed,e.created),coalesce((SELECT max(created) FROM bl_urgent_comments WHERE entry=e.id),e.created),coalesce((SELECT max(created) FROM bl_audit WHERE target=e.id),e.created)) last_activity,coalesce(c.name,'Администратор BList') AS company_name,
     s.id AS settlement_id,s.status AS settlement_status,s.message AS settlement_message,
     s.comment AS settlement_comment,s.reviewed AS settlement_reviewed
     FROM bl_entries e LEFT JOIN bl_companies c ON c.id=e.company
     LEFT JOIN bl_settlements s ON s.id=(SELECT id FROM bl_settlements
       WHERE entry=e.id ORDER BY created DESC,rowid DESC LIMIT 1)
     WHERE e.worker=? AND (e.status='approved' OR e.company=? OR ?=1)
     ORDER BY coalesce(e.approved,e.created) DESC`,w.id,user.id,admin?1:0);
   if(!entries.length)error('Карточка недоступна',404);
   const rows=entries.map(({settlement_id,settlement_status,settlement_message,settlement_comment,settlement_reviewed,...e})=>{
    const canEdit=admin||e.company===user.id;
    let settlement=null;
    if(settlement_id&&(canEdit||settlement_status==='accepted')){
     settlement={status:settlement_status,reviewed:settlement_reviewed};
     if(canEdit)Object.assign(settlement,{id:settlement_id,message:settlement_message,comment:settlement_comment});
    }
    return {...e,canEdit,settlement,urgent:!!(e.status==='approved'&&e.urgent&&e.urgent_until>now()),urgentRequested:!!e.urgent};
   });
   const materials=await q.all("SELECT id,entry,name,type,size,hash FROM bl_materials WHERE type IN ('image/png','image/jpeg') AND entry IN ("+entries.map(()=>'?').join(',')+')',...entries.map(e=>e.id));
   const acquaintances=await q.all("SELECT a.company,c.name,a.created FROM bl_acquaintances a JOIN bl_companies c ON c.id=a.company WHERE a.worker=? AND c.status='active' ORDER BY a.created",w.id);
   return response({...w,photoCount:(await q.one("SELECT count(*) n FROM bl_materials m JOIN bl_entries e ON e.id=m.entry WHERE e.worker=? AND m.type IN ('image/png','image/jpeg')",w.id)).n,entries:rows,materials,acquaintances,knownByMe:acquaintances.some(a=>a.company===user.id)});
  }
  if(path==='entries/check-phone'){
   if(method!=='GET')error('Метод не поддерживается',405);
   const tel=phone(url.searchParams.get('phone'));await rate('entry-check',60);
   const found=await q.one("SELECT w.id,EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND (e.company=? OR e.status='approved')) visible,EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.company=?) mine FROM bl_workers w WHERE w.phone=? AND w.deleted=0",user.id,user.id,tel);
   return response({exists:!!found,available:!!found?.visible,mine:!!found?.mine});
  }
  if(path==='entries/search'){
   if(method!=='GET')error('Метод не поддерживается',405);
   const search=(url.searchParams.get('q')||'').trim().slice(0,120),pattern='%'+normalizeName(search).replace(/[!%_]/g,'!$&')+'%',digits=search.replace(/[^0-9]/g,''),tel=digits.startsWith('00')?digits.slice(2):digits.startsWith('0')?'972'+digits.slice(1):digits;
   const dateQuery=search.replace(/^(\d{2})[./](\d{2})[./](\d{4})$/,'$3-$2-$1');
   const args=[user.id];let where="e.company=? AND w.deleted=0";
   if(search){where+=" AND (w.normal_name LIKE ? ESCAPE '!' OR w.phone LIKE ? ESCAPE '!' OR w.birthday=? OR e.event_date=? OR "+foldedTextSql("e.title||' '||e.description")+" LIKE ? ESCAPE '!')";args.push(pattern,digits.length>=2?'%'+tel+'%':'__no_phone__',dateQuery,dateQuery,pattern)}
   const state=url.searchParams.get('status')||'',from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
   const isSettled="EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted')";
   if(state){if(!['approved','pending','hidden','rejected','settled'].includes(state))error('Выберите статус');if(state==='settled')where+=' AND '+isSettled;else{where+=' AND e.status=?';args.push(state);if(state==='approved')where+=' AND NOT '+isSettled}}
   if(from){if(!validDate(from))error('Проверьте период');where+=' AND e.event_date>=?';args.push(from)}if(to){if(!validDate(to)||from&&to<from)error('Проверьте период');where+=' AND e.event_date<=?';args.push(to)}
   const total=(await q.one('SELECT count(*) n FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE '+where,...args)).n,pages=Math.max(1,Math.ceil(total/20)),requested=Number(url.searchParams.get('page')||1),page=Math.min(pages,Number.isSafeInteger(requested)&&requested>0?requested:1);
   const updated="max(coalesce(e.approved,e.created),e.created,coalesce((SELECT max(created) FROM bl_audit a WHERE a.target=e.id),e.created),coalesce((SELECT max(reviewed) FROM bl_settlements s WHERE s.entry=e.id),e.created),coalesce((SELECT max(created) FROM bl_urgent_comments x WHERE x.entry=e.id),e.created))";
   const rows=await q.all("SELECT e.*,w.name,w.phone,w.birthday,"+isSettled+" settled,"+updated+" updated FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE "+where+' ORDER BY updated DESC,e.id LIMIT 20 OFFSET ?',...args,(page-1)*20);
   return response({rows,total,page,pages});
  }
  if(path==='entries'){
   if(method==='GET')return response(await q.all("SELECT e.*,EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted') AS settled,w.name,w.birthday,w.phone,coalesce(c.name,'Администратор BList') AS company_name FROM bl_entries e JOIN bl_workers w ON w.id=e.worker LEFT JOIN bl_companies c ON c.id=e.company WHERE e.company=? AND w.deleted=0 ORDER BY e.created DESC LIMIT 200",user.id));
   const pinConfigured=admin||!!await q.one('SELECT company FROM bl_company_pins WHERE company=?',user.id),firstWithoutPin=!pinConfigured;
   const setupPin=()=>error('Создайте PIN из 4 цифр для следующих действий',403,{pinSetupRequired:true});
   const entryId=body.requestId?str(body.requestId,36,36):uuid();if(!/^[0-9a-f-]{36}$/i.test(entryId))error('Неверный идентификатор запроса');const previous=await q.one('SELECT id,worker,status FROM bl_entries WHERE id=? AND company=?',entryId,user.id);if(previous)return response({id:previous.id,workerId:previous.worker,status:previous.status});
   if(firstWithoutPin){if(await q.one('SELECT id FROM bl_entries WHERE company=? LIMIT 1',user.id))setupPin()}else await requirePin();

   if((await q.one("SELECT value FROM bl_settings WHERE key='publication_paused'"))?.value==='1')error('Публикации временно приостановлены администратором',503);
   const limits=await q.one('SELECT entry_limit FROM bl_company_admin WHERE company=?',user.id);
   await rate('entry',limits?.entry_limit||50);const title=str(body.title,3,150),description=str(body.description,20,6000),eventDate=str(body.eventDate,10,10);if(!validDate(eventDate)||eventDate>localDay())error('Проверьте дату случая');const name=str(body.name,3,150),dob=birthday(body.birthday),tel=phone(body.phone),urgent=body.urgent===true;let urgentReason=null,urgentUntil=null;if(urgent){urgentReason=str(body.urgentReason,20,2000);const until=body.urgentUntil||shiftDay(localDay(),7);if(!validDate(until)||until<localDay()||until>shiftDay(localDay(),14))error('Срочный запрос действует не более 14 дней');urgentUntil=dayStart(shiftDay(until,1))}
   checkPublicationText(name,title,description,urgentReason);
   if(await q.one('SELECT id FROM bl_workers WHERE deleted=1 AND (phone=? OR id=?)',tel,body.workerId||''))error('Карточка удалена администратором',403);
   const identityKey=tel+'|'+dob;let worker,newWorker=null;
   if(body.workerId){worker=await q.one('SELECT * FROM bl_workers WHERE id=?',str(body.workerId,1,80));if(!worker||!await q.one("SELECT id FROM bl_entries WHERE worker=? AND (status='approved' OR company=? OR ?=1)",worker.id,user.id,admin?1:0))error('Карточка недоступна',403);if(worker.birthday!==dob||worker.phone!==tel||worker.normal_name!==normalizeName(name))error('Данные должны соответствовать выбранной карточке. Для исправления обратитесь к администратору')}
   else{worker=await q.one('SELECT * FROM bl_workers WHERE phone=? ORDER BY CASE WHEN identity_key=? THEN 0 ELSE 1 END,created,id LIMIT 1',tel,identityKey);if(worker){const visible=admin||!!await q.one("SELECT id FROM bl_entries WHERE worker=? AND (status='approved' OR company=?)",worker.id,user.id);error(visible?'Этот телефон уже есть в базе. Сверьте имя и дату рождения перед дополнением.':'Этот телефон уже есть в недоступной карточке. Обратитесь к администратору.',409,visible?{existingWorker:{id:worker.id,name:worker.name,birthday:worker.birthday,phone:worker.phone}}:{})}
    if(await q.one("SELECT w.id FROM bl_workers w WHERE w.normal_name=? AND w.birthday=? AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND (e.status='approved' OR e.company=?))",normalizeName(name),dob,user.id))error('Есть карточка с таким именем и датой рождения. Найдите её в общей базе и сверьте телефон.',409);
    const workerId=uuid();worker={id:workerId};newWorker=['INSERT INTO bl_workers (id,name,normal_name,birthday,phone,identity_key,creator,created) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM bl_workers WHERE phone=?) ON CONFLICT(identity_key) DO NOTHING',workerId,name,normalizeName(name),dob,tel,identityKey,user.id,now(),tel]
   }
   const timestamp=now();
   const insertion=['INSERT INTO bl_entries (id,worker,company,title,description,event_date,kind,status,urgent,urgent_reason,urgent_until,created,approved) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM bl_workers WHERE id=?)',entryId,worker.id,user.id,title,description,eventDate,body.workerId?'addition':'new','approved',urgent?1:0,urgentReason,urgentUntil,timestamp,timestamp,worker.id];
   if(firstWithoutPin){const firstGuard=' AND NOT EXISTS(SELECT 1 FROM bl_entries WHERE company=?)';insertion[0]+=firstGuard;insertion.push(user.id);if(newWorker){newWorker[0]=newWorker[0].replace(' ON CONFLICT(identity_key)',firstGuard+' ON CONFLICT(identity_key)');newWorker.push(user.id)}}
   const notice=["INSERT INTO bl_notifications (id,company,kind,title,body,created) SELECT 'publication:'||?||':'||c.id,c.id,'publication',CASE WHEN EXISTS(SELECT 1 FROM bl_entries old WHERE old.worker=? AND old.company=c.id AND old.id<>?) AND c.id<>? THEN CASE WHEN ?=1 THEN 'Срочный розыск по работнику из ваших записей' ELSE 'Новая ситуация по работнику из ваших записей' END ELSE CASE WHEN ?=1 THEN 'Новый срочный розыск' ELSE 'Новая запись в чёрном списке' END END,?,? FROM bl_companies c WHERE c.status='active' AND EXISTS(SELECT 1 FROM bl_entries WHERE id=?) ON CONFLICT(id) DO NOTHING",entryId,worker.id,entryId,user.id,urgent?1:0,urgent?1:0,JSON.stringify({workerId:worker.id,entryId}),timestamp,entryId];
   if(urgent){
    const guard=' AND EXISTS(SELECT 1 FROM bl_urgent_quota WHERE company=? AND entry=?)';
    insertion[0]+=guard;insertion.push(user.id,entryId);
    if(newWorker){newWorker[0]=newWorker[0].replace(' ON CONFLICT(identity_key)',guard+' ON CONFLICT(identity_key)');newWorker.push(user.id,entryId)}
    const reserved=['INSERT INTO bl_urgent_quota (company,entry,created) SELECT ?,?,? WHERE (SELECT count(*) FROM bl_urgent_quota WHERE company=? AND created>?)<? ON CONFLICT(entry) DO NOTHING',user.id,entryId,Date.now(),user.id,Date.now()-7*DAY,benefits.urgentLimit];
    const result=await q.batch([reserved,...(newWorker?[newWorker]:[]),insertion,notice]);
    if(!result[0].meta.changes)error('Лимит публикаций срочного розыска за 7 дней исчерпан',429);
    if(!await q.one('SELECT id FROM bl_entries WHERE id=?',entryId)){await q.run('DELETE FROM bl_urgent_quota WHERE company=? AND entry=?',user.id,entryId);if(firstWithoutPin)setupPin();error('Карточка только что создана. Повторите поиск и добавьте дополнение.',409)}
   }else if(newWorker){
    const result=await q.batch([newWorker,insertion,notice]);
    if(!result[0].meta.changes||!result[1].meta.changes){if(firstWithoutPin)setupPin();error('Карточка только что создана. Повторите поиск и добавьте дополнение.',409);}
   }else await q.batch([insertion,notice]);
   if(firstWithoutPin&&!await q.one('SELECT id FROM bl_entries WHERE id=? AND company=?',entryId,user.id))setupPin();
   await audit('entry_created',entryId);
   return response({id:entryId,workerId:worker.id,status:'approved'});
  }
  const entryMatch=path.match(/^entries\/([^/]+)\/(review|materials|resolve-urgent|settlement)$/);
  if(entryMatch){const entry=await q.one('SELECT * FROM bl_entries WHERE id=?',entryMatch[1]);if(!entry||await q.one('SELECT id FROM bl_workers WHERE id=? AND deleted=1',entry.worker))error('Запись не найдена',404);const action=entryMatch[2];
   if(action==='review'){
    moderate();
    if(method!=='POST')error('Метод не поддерживается',405);
    if(entry.status!=='pending')error('Запись уже рассмотрена',409);
    if(!['approved','rejected','settled'].includes(body.status))error('Выберите решение');
    const reason=moderationComment(body.reason,3000), reviewed=now(), settled=body.status==='settled';checkPublicationText(reason);
    const status=settled?'approved':body.status;
    const update=["UPDATE bl_entries SET status=?,moderation_reason=?,approved=?,reviewed=?,urgent=CASE WHEN ? THEN 0 ELSE urgent END WHERE id=? AND status='pending'",
     status,settled?null:reason,status==='approved'?reviewed:null,reviewed,settled?1:0,entry.id];
    if(settled){
     const [created,changed]=await q.batch([
      ["INSERT INTO bl_settlements (id,entry,message,status,created,reviewed,comment) SELECT ?,id,'','accepted',?,?,? FROM bl_entries WHERE id=? AND status='pending'",
       uuid(),reviewed,reviewed,reason,entry.id],
      update,
     ]);
     if(!created.meta.changes||!changed.meta.changes)error('Запись уже рассмотрена',409);
    }else if(!(await q.run(...update)).meta.changes)error('Запись уже рассмотрена',409);
    const label=settled?'Ситуация отмечена как урегулированная':status==='approved'?'Запись опубликована в общей базе':'Запись отклонена';
    await notify(entry.company,label,{entryId:entry.id,workerId:entry.worker,reason});
    await audit('entry_'+body.status,entry.id);
    return response({ok:true});
   }
   if(action==='settlement'){
    await requirePin();
    own(entry.company);
    if(method!=='POST')error('Метод не поддерживается',405);
    if(entry.status!=='approved')error('Запрос можно подать по опубликованной записи',409);
    const message=moderationComment(body.message,3000)||'';
    checkPublicationText(message);
    const accepted=await q.one("SELECT id FROM bl_settlements WHERE entry=? AND status='accepted'",entry.id);
    if(accepted)return response({id:accepted.id,status:'accepted'});
    const id=uuid(),timestamp=now();
    await q.batch([
     ["INSERT INTO bl_settlements (id,entry,message,status,created,reviewed) VALUES (?,?,?,'accepted',?,?) ON CONFLICT DO UPDATE SET status='accepted',message=excluded.message,reviewed=excluded.reviewed WHERE bl_settlements.status='pending'",id,entry.id,message,timestamp,timestamp],
     ["UPDATE bl_entries SET urgent=0 WHERE id=?",entry.id],
    ]);
    const result=await q.one("SELECT id FROM bl_settlements WHERE entry=? AND status='accepted'",entry.id);
    await audit('settlement_accepted',entry.id);
    return response({id:result.id,status:'accepted'});
   }
   if(action==='resolve-urgent'){own(entry.company);if(method!=='POST')error('Метод не поддерживается',405);await q.run('UPDATE bl_entries SET urgent=0 WHERE id=?',entry.id);await audit('urgent_closed',entry.id);return response({ok:true})}
   if(action==='materials'){own(entry.company);if(method!=='POST')error('Метод не поддерживается',405);if(!['pending','approved'].includes(entry.status))error('Материалы добавляются к опубликованным записям');return response(await uploadMaterial({req,env,q,entry,user,error,uuid,sha,now,checkPublicationText}))}
  }
  if(path.startsWith('materials/')){const f=await q.one('SELECT m.* FROM bl_materials m JOIN bl_entries e ON e.id=m.entry WHERE NOT EXISTS(SELECT 1 FROM bl_workers w WHERE w.id=e.worker AND w.deleted=1) AND m.type IN (\'image/png\',\'image/jpeg\') AND m.id=? AND (e.status=\'approved\' OR e.company=? OR ?=1)',path.slice(10),user.id,admin?1:0);if(!f)error('Файл недоступен',404);const object=await env.BUCKET?.get(f.id);if(!object)error('Файл не найден',404);return new Response(object.body,{headers:{'content-type':f.type,'content-disposition':`inline; filename*=UTF-8''${encodeURIComponent(f.name)}`,'cache-control':'no-store','x-content-type-options':'nosniff'}})}
  if(path==='moderation/settlements'){
   moderate();
   if(method==='GET')return response(await q.all(`SELECT s.id,s.message,s.created,e.id AS entry,e.worker,e.title,w.name,
      coalesce(c.name,'Администратор BList') AS company_name
     FROM bl_settlements s JOIN bl_entries e ON e.id=s.entry JOIN bl_workers w ON w.id=e.worker
     LEFT JOIN bl_companies c ON c.id=e.company
     WHERE s.status='pending' ORDER BY s.created LIMIT 200`));
   const settlement=await q.one('SELECT s.*,e.company,e.worker FROM bl_settlements s JOIN bl_entries e ON e.id=s.entry WHERE s.id=?',str(body.id,1,100));
   if(!settlement)error('Запрос на урегулирование не найден',404);
   if(!['accepted','rejected'].includes(body.status))error('Выберите решение');
   const comment=moderationComment(body.reason,3000),reviewed=now();checkPublicationText(comment);
   const decision=["UPDATE bl_settlements SET status=?,reviewed=?,comment=? WHERE id=? AND status='pending'",body.status,reviewed,comment,settlement.id];
   if(body.status==='accepted'){
    const [,changed]=await q.batch([
     ["UPDATE bl_entries SET urgent=0 WHERE id=? AND EXISTS(SELECT 1 FROM bl_settlements WHERE id=? AND status='pending')",settlement.entry,settlement.id],
     decision,
    ]);
    if(!changed.meta.changes)error('Запрос уже рассмотрен',409);
   }else if(!(await q.run(...decision)).meta.changes)error('Запрос уже рассмотрен',409);
   await notify(settlement.company,body.status==='accepted'?'Ситуация отмечена как урегулированная':'Запрос на урегулирование отклонён',
    {entryId:settlement.entry,workerId:settlement.worker,reason:comment});
   await audit('settlement_'+body.status,settlement.entry);
   return response({ok:true});
  }
  if(path==='moderation/companies'){
   moderate();
   if(method==='GET')return response(await q.all(`SELECT c.*,${contributionScore} contribution_count,${firstPublicationSql} first_publication,v.code AS verification_code,v.received AS document_received FROM bl_companies c LEFT JOIN bl_company_verification v ON v.company=c.id WHERE c.deleted_at IS NULL ORDER BY c.created DESC`));
   const c=await q.one('SELECT * FROM bl_companies WHERE id=?',str(body.id,1,100));
   if(!c||c.deleted_at)error('Компания не найдена',404);
   if(!['active','rejected','suspended'].includes(body.status))error('Выберите статус');
   if(body.status==='active'&&c.status!=='active'&&body.documentChecked!==true)error('Перед активацией подтвердите, что номер компании совпадает с номером на документе');
   const reason=moderationComment(body.reason,2000);
   await q.batch([
    ['UPDATE bl_companies SET status=?,reason=?,reviewed=? WHERE id=?',body.status,reason,now(),c.id],
    ["UPDATE bl_company_verification SET telegram_sender=NULL WHERE company=? AND ?<>'active'",c.id,body.status],
   ]);
   await audit('company_'+body.status,c.id);
   return response({ok:true});
  }
  if(path==='moderation/entries'){moderate();return response(await q.all("SELECT e.*,w.name,w.birthday,w.phone,coalesce(c.name,'Администратор BList') AS company_name FROM bl_entries e JOIN bl_workers w ON w.id=e.worker LEFT JOIN bl_companies c ON c.id=e.company ORDER BY CASE e.status WHEN 'pending' THEN 0 ELSE 1 END,e.created DESC LIMIT 300"))}
  if(path==='contacts/google/preview'&&method==='POST'){await rate('google-contacts-preview',300);return response(await previewGoogleContacts(env,user.id,body.pageToken))}
  if(path==='contacts/google'){
   if(method==='POST'){if(body.action==='disconnect'){await q.run('DELETE FROM bl_google_contacts WHERE company=?',user.id);return response({ok:true})}await rate('google-contacts-sync',500);return response(await syncGoogleContacts(env,user.id))}
   const c=await q.one('SELECT email,last_sync,page_token FROM bl_google_contacts WHERE company=?',user.id);return response({connected:!!c,email:c?.email||null,lastSync:c?.last_sync||null,due:!!c&&(!c.last_sync||!!c.page_token||Date.now()-Date.parse(c.last_sync)>15*60000)})
  }
  if(path==='contacts'){
   if(method==='GET'){const search=(url.searchParams.get('q')||'').trim().toLocaleLowerCase('ru').slice(0,120);const normalized=normalizeName(search).replace(/[!%_]/g,'!$&'),digits=normalizePhone(search);const rows=search?await q.all("SELECT id,name,phone,birthday,source,updated FROM bl_contacts WHERE company=? AND (normal_name LIKE ? ESCAPE '!' OR phone LIKE ? ESCAPE '!') ORDER BY updated DESC LIMIT 2000",user.id,'%'+normalized+'%',digits?'%'+digits+'%':'__no_number__'):await q.all('SELECT id,name,phone,birthday,source,updated FROM bl_contacts WHERE company=? ORDER BY updated DESC LIMIT 2000',user.id);return response(rows)}
   const items=body.items;if(!Array.isArray(items)||!items.length||items.length>200)error('Выберите от 1 до 200 контактов за один импорт');await rate('import',20);let created=0;for(const item of items){const name=str(item.name,1,150),tel=normalizePhone(item.phone||''),dob=item.birthday?birthday(item.birthday):null;if(tel.length>15)error('Проверьте телефон контакта');const source=['google','google-csv','phone','vcard','csv'].includes(body.source)?body.source:'csv',sourceKey=await sha((tel||normalizeName(item.originalName||name))+'|'+(dob||''));if(source==='google'&&tel&&await q.one('SELECT id FROM bl_contacts WHERE company=? AND phone=?',user.id,tel))continue;const result=await q.run('INSERT INTO bl_contacts (id,company,source_key,source,name,normal_name,phone,birthday,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(company,source_key) DO NOTHING',uuid(),user.id,sourceKey,source,name,normalizeName(name),tel,dob,now(),now());created+=result.meta.changes}await audit('contacts_imported',String(created));return response({created,skipped:items.length-created})
  }
  const contactMatch=path.match(/^contacts\/([^/]+)$/);if(contactMatch){if(method!=='POST')error('Метод не поддерживается',405);const c=await q.one('SELECT * FROM bl_contacts WHERE id=? AND company=?',contactMatch[1],user.id);if(!c)error('Контакт не найден',404);const name=str(body.name,1,150),tel=normalizePhone(body.phone||''),dob=body.birthday?birthday(body.birthday):null;if(tel.length>15)error('Проверьте телефон');await q.run('UPDATE bl_contacts SET name=?,normal_name=?,phone=?,birthday=?,updated=? WHERE id=?',name,normalizeName(name),tel,dob,now(),c.id);return response({ok:true})}
  if(path==='notifications'){if(method==='POST'){await q.run('UPDATE bl_notifications SET read=1 WHERE company=?',user.id);return response({ok:true})}return response(await notificationFeed(q,user.id,admin))}
  if(path==='digests'){moderate();return response({runs:await q.all('SELECT * FROM bl_digest_runs ORDER BY day DESC LIMIT 14'),emails:await q.all('SELECT id,day,recipient,count,urgent_count,email_status,error,sent FROM bl_digests ORDER BY created DESC LIMIT 100')})}
  if(path==='audit'){moderate();return response(await q.all('SELECT action,target,created FROM bl_audit ORDER BY created DESC LIMIT 200'))}
  error('Не найдено',404);
 }catch(e){if(!e.status)console.error('BList operation failed:',path,e.message);const extra=e.existingWorker?{existingWorker:e.existingWorker}:e.actionPinRequired?{actionPinRequired:true,pinDigits:e.pinDigits===6?6:4}:e.pinSetupRequired?{pinSetupRequired:true}:e.adminPinSetupRequired?{adminPinSetupRequired:true}:{};return response({error:e.status?e.message:'Не удалось выполнить действие. Повторите попытку.',...extra},e.status||500)}
}
const tools=[
 {name:'blist_send_daily_digest',description:'Подготовить и отправить до 10 ежедневных сводок активным проверенным компаниям с blist@moventis.co.il. Сведения включены в письмо без ссылок. Возвращает только итоги доставки. Повторять, пока remaining>0; uncertain не повторяются.',inputSchema:{type:'object',properties:{},additionalProperties:false}},
 {name:'blist_prepare_daily_digest',description:'Подготовить ежедневную сводку BList для активных проверенных компаний. Создаёт уведомления в кабинетах и очередь писем; не отправляет email.',inputSchema:{type:'object',properties:{day:{type:'string',description:'Дата сводки YYYY-MM-DD, по умолчанию сегодня в Израиле. Сводка содержит публикации предыдущего дня.'}},additionalProperties:false}},
 {name:'blist_claim_email',description:'Один раз взять письмо из очереди. Содержит сведения работника и опубликованного случая, без ссылки. Только администратор.',inputSchema:{type:'object',properties:{id:{type:'string'}},required:['id'],additionalProperties:false}},
 {name:'blist_finish_email',description:'Зафиксировать подтверждённую отправку письма либо ошибку. Не отправляет письмо. После неопределённого результата использовать uncertain, чтобы не допустить дубля.',inputSchema:{type:'object',properties:{id:{type:'string'},status:{type:'string',enum:['sent','failed','uncertain']},messageId:{type:'string'},error:{type:'string'}},required:['id','status'],additionalProperties:false}},
 {name:'blist_digest_status',description:'Прочитать состояние ежедневных сводок BList. Только администратор.',inputSchema:{type:'object',properties:{},additionalProperties:false}}
];
export async function handleMcp(req,env,user){let rpc;try{checkMutationOrigin(req);rpc=await readJsonBody(req,16384);let result;if(rpc.method==='server/discover')result={supportedVersions:['2026-07-28'],capabilities:{tools:{}}};else if(rpc.method==='initialize')result={protocolVersion:'2026-07-28',capabilities:{tools:{}},serverInfo:{name:'BList daily digests',version:'2.0'}};else if(rpc.method==='notifications/initialized')return new Response(null,{status:204});else if(rpc.method==='tools/list')result={tools};else if(rpc.method==='tools/call'){if(user?.email?.toLowerCase()!==ADMIN_EMAIL)error('Доступно только администратору',403);if(!env.DB)error('База недоступна',503);const a=rpc.params?.arguments||{};let data;switch(rpc.params?.name){case 'blist_send_daily_digest':data=await sendDailyDigest(env);break;case 'blist_prepare_daily_digest':data=await prepareDigest(env,a.day);break;case 'blist_claim_email':data=await claimEmail(env,a.id);break;case 'blist_finish_email':data=await finishEmail(env,a);break;case 'blist_digest_status':{const q=queries(env.DB);data={runs:await q.all('SELECT * FROM bl_digest_runs ORDER BY day DESC LIMIT 7'),queued:(await q.one("SELECT count(*) AS n FROM bl_digests WHERE email_status='pending'")).n,sending:(await q.one("SELECT count(*) AS n FROM bl_digests WHERE email_status='sending'")).n};break}default:error('Инструмент не найден',404)}result={content:[{type:'text',text:JSON.stringify(data)}]}}else return response({jsonrpc:'2.0',id:rpc.id??null,error:{code:-32601,message:'Method not found'}});return response({jsonrpc:'2.0',id:rpc.id??null,result})}catch(e){return response({jsonrpc:'2.0',id:rpc?.id??null,result:{isError:true,content:[{type:'text',text:e.status?e.message:'Ошибка сервиса BList'}]}})}}
