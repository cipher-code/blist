import {checkPin,savePin} from './company-pin.mjs';
import {participantBenefits} from './participant-levels.mjs';
import {contributionScore,firstPublicationSql} from './search-policy.mjs';
import {checkPublicationText} from './profanity.mjs';
import {israelSmsPhone} from './sms-import.mjs';

export async function adminHandle({path,method,body,url,q,user,now,uuid,str,error,phone,validDate,localDay,dayStart}) {
 const audit=(action,target)=>['INSERT INTO bl_audit (id,company,actor,action,target,created) VALUES (?,?,?,?,?,?)',uuid(),'admin',user.id,action,target,now()];
 const write=async(action,target,operations)=>{
  await q.batch([...operations,audit(action,target)]);
  return {ok:true};
 };
 const search=(url.searchParams.get('q')||'').trim().slice(0,120);
 const pattern='%'+search.replace(/[!%_]/g,'!$&')+'%';
 const status=url.searchParams.get('status')||'';
 const company=async (id,includeDeleted=false)=>{
  const row=await q.one('SELECT * FROM bl_companies WHERE id=?',str(id,1,100));
  if(!row||row.deleted_at&&!includeDeleted)error('Компания не найдена',404);
  return row;
 };
 if(path==='admin/pin'){
  if(method==='GET')return {configured:!!await q.one('SELECT company FROM bl_admin_pins WHERE company=?',user.id)};
  await savePin(q,user.id,body,error,'admin');await q.batch([audit('admin_pin_changed','admin')]);return {ok:true};
 }
 if(path==='admin/company-trash'){
  if(method!=='POST')error('Метод не поддерживается',405);
  const c=await company(body.id,true);
  if(!['delete','restore'].includes(body.action))error('Выберите действие');
  if(body.confirmName!==c.name)error('Введите точное название компании');
  await checkPin(q,user.id,body.pin,error,'admin');
  if(c.email.toLowerCase()===user.email.toLowerCase())error('Нельзя удалить учётную запись администратора',403);
  const timestamp=now();
  if(body.action==='delete'){
   const results=await q.batch([
    ["INSERT INTO bl_audit(id,company,actor,action,target,created) SELECT ?,?,?, 'company_deleted',?,? WHERE EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND deleted_at IS NULL)",uuid(),'admin',user.id,c.id,timestamp,c.id],
    ["UPDATE bl_company_verification SET telegram_sender=NULL WHERE company=? AND EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND deleted_at IS NULL)",c.id,c.id],
    ["UPDATE bl_companies SET deleted_at=?,deleted_status=status,status='suspended',reviewed=? WHERE id=? AND deleted_at IS NULL",timestamp,timestamp,c.id],
   ]);return {ok:true,changed:results[2].meta.changes};
  }
  const results=await q.batch([
   ["INSERT INTO bl_audit(id,company,actor,action,target,created) SELECT ?,?,?, 'company_restored',?,? WHERE EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND deleted_at IS NOT NULL)",uuid(),'admin',user.id,c.id,timestamp,c.id],
   ["UPDATE bl_companies SET status=coalesce(deleted_status,'suspended'),deleted_at=NULL,deleted_status=NULL,reviewed=? WHERE id=? AND deleted_at IS NOT NULL",timestamp,c.id],
  ]);return {ok:true,changed:results[1].meta.changes};
 }
 if(path==='admin/sms-limits/reset'&&method==='POST'){
  const day=localDay(),utcDay=String(Math.floor(Date.now()/86400000));
  if(body.scope!==undefined&&!['phone','all'].includes(body.scope))error('Выберите область сброса SMS');
  if(body.scope==='all'&&body.phone!==undefined)error('Выберите область сброса SMS');
  if(body.scope==='phone'||body.phone!==undefined){
   const number=israelSmsPhone(body.phone);if(!number)error('Укажите израильский мобильный номер: 0531234567 или +972531234567');
   const normalized=number.slice(1),todayStart=Date.parse(dayStart(day));
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normalized)))).map(x=>x.toString(16).padStart(2,'0')).join('');
   const owners=await q.all('SELECT owner FROM bl_phone_challenges WHERE phone=? AND created>=? UNION SELECT owner FROM bl_phone_claims WHERE phone=? UNION SELECT id owner FROM bl_companies WHERE phone=?',normalized,todayStart,normalized,normalized);
   const ownerKeys=JSON.stringify(owners.map(row=>'phone-code:'+row.owner+':'+day));
   const result=await q.batch([["DELETE FROM bl_limits WHERE id=? OR id IN (SELECT value FROM json_each(?))",'sms-phone:'+hash+':'+utcDay,ownerKeys],audit('sms_phone_limits_reset',hash+':'+day)]);
   return {ok:true,scope:'phone',phone:number,reset:result[0].meta.changes,day};
  }
  const result=await q.batch([["DELETE FROM bl_limits WHERE id LIKE ? OR id LIKE ?",'phone-code:%:'+day,'sms-phone:%:'+utcDay],audit('sms_daily_limits_reset',day)]);
  return {ok:true,scope:'all',reset:result[0].meta.changes,day};
 }
 if(path==='admin/workers'){
  if(method==='GET')return q.all("SELECT w.*,(SELECT count(*) FROM bl_entries e WHERE e.worker=w.id) AS entries FROM bl_workers w WHERE w.deleted=? AND (w.normal_name LIKE ? ESCAPE '!' OR w.phone LIKE ? ESCAPE '!' OR w.birthday=?) ORDER BY w.created DESC LIMIT 500",url.searchParams.get('deleted')==='1'?1:0,'%'+search.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/[!%_]/g,'!$&')+'%', search.replace(/[^0-9]/g,'')?'%'+search.replace(/[^0-9]/g,'')+'%':'__no_phone_match__',search);
  if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100||!body.ids.every(id=>typeof id==='string'&&id.length<100))error('Выберите от 1 до 100 работников');
  if(!['delete','restore'].includes(body.action))error('Выберите действие');
  return write('workers_'+body.action,body.ids.join(','),body.ids.map(id=>['UPDATE bl_workers SET deleted=? WHERE id=?',body.action==='delete'?1:0,id]));
 }
 if(path==='admin/company-pin-reset'&&method==='POST'){const c=await company(body.id);return write('company_pin_reset',c.id,[['DELETE FROM bl_company_pins WHERE company=?',c.id]])}
 if(path==='admin/companies/block'){
  if(method!=='POST')error('Метод не поддерживается',405);
  const ids=body.ids;
  if(!Array.isArray(ids)||!ids.length||ids.length>100||!ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=100)||new Set(ids).size!==ids.length)error('Выберите от 1 до 100 компаний');
  const encoded=JSON.stringify(ids),rows=await q.all('SELECT id,status FROM bl_companies WHERE id IN (SELECT value FROM json_each(?))',encoded);
  if(rows.length!==ids.length)error('Компания не найдена',404);
  if(rows.some(c=>!['active','suspended'].includes(c.status)))error('Массовая блокировка доступна только для проверенных компаний',409);
  const reason=body.reason==null?null:str(body.reason,0,2000)||null,timestamp=now();
  // Audit and state change share one transaction. Replaying a request skips
  // already suspended companies without duplicating their audit events.
  const result=await q.batch([
   ["INSERT INTO bl_audit (id,company,actor,action,target,created) SELECT ?||':'||id,'admin',?,'company_suspended',id,? FROM bl_companies WHERE status='active' AND id IN (SELECT value FROM json_each(?))",uuid(),user.id,timestamp,encoded],
   ["UPDATE bl_company_verification SET telegram_sender=NULL WHERE company IN (SELECT id FROM bl_companies WHERE status='active' AND id IN (SELECT value FROM json_each(?)))",encoded],
   ["UPDATE bl_companies SET status='suspended',reason=?,reviewed=? WHERE status='active' AND id IN (SELECT value FROM json_each(?))",reason,timestamp,encoded],
  ]);
  return {ok:true,blocked:result[2].meta.changes};
 }
 if(path==='admin/dashboard'){
  return {
   companies:await q.all('SELECT status,count(*) AS total FROM bl_companies WHERE deleted_at IS NULL GROUP BY status'),
   entries:await q.all('SELECT status,count(*) AS total FROM bl_entries GROUP BY status'),
   recent:await q.all("SELECT substr(created,1,10) AS day,count(*) AS total FROM bl_entries WHERE created>=? GROUP BY day ORDER BY day DESC",new Date(Date.now()-30*86400000).toISOString()),
   urgent:(await q.one("SELECT count(*) AS n FROM bl_entries WHERE status='approved' AND urgent=1 AND urgent_until>?",now())).n,
   confirmations:(await q.one('SELECT count(*) AS n FROM bl_acquaintances')).n,
  };
 }
 if(path==='admin/companies'){
  const args=[pattern,pattern,pattern,pattern];
  let where="(c.name LIKE ? ESCAPE '!' OR c.registration LIKE ? ESCAPE '!' OR c.email LIKE ? ESCAPE '!' OR c.phone LIKE ? ESCAPE '!')";
  where+=status==='deleted'?' AND c.deleted_at IS NOT NULL':' AND c.deleted_at IS NULL';
  if(status&&status!=='deleted'){if(!['pending','active','rejected','suspended'].includes(status))error('Выберите статус');where+=' AND c.status=?';args.push(status)}
  const rows=await q.all(`SELECT c.*,coalesce(a.note,'') AS note,coalesce(a.entry_limit,50) AS entry_limit,v.code verification_code,v.received document_received,${contributionScore} AS contribution_count,${firstPublicationSql} first_publication,
   (SELECT count(*) FROM bl_entries e WHERE e.company=c.id) AS entries
   FROM bl_companies c LEFT JOIN bl_company_admin a ON a.company=c.id LEFT JOIN bl_company_verification v ON v.company=c.id
   WHERE ${where} ORDER BY c.created DESC LIMIT 2000`,...args);
  return rows.map(row=>({...row,...participantBenefits(row.contribution_count,row.status==='active')}));
 }
 if(path==='admin/company'){
  const c=await company(method==='GET'?url.searchParams.get('id'):body.id);
  if(method==='GET')return {
   company:c,
   activity:await q.all('SELECT action,target,created FROM bl_audit WHERE company=? OR target=? ORDER BY created DESC LIMIT 200',c.id,c.id),
   entries:await q.all('SELECT id,title,status,created FROM bl_entries WHERE company=? ORDER BY created DESC LIMIT 100',c.id),
  };
  const action=body.action;
  if(action==='participant')error('Уровень участника определяется автоматически по опубликованным карточкам',409);
  if(action==='details'){
   const name=str(body.name,2,150),registration=str(body.registration,5,40),tel=phone(body.phone);
   checkPublicationText(name);
   if(await q.one('SELECT id FROM bl_companies WHERE registration=? AND id!=?',registration,c.id))error('Компания с таким номером уже существует',409);
   return write('company_details',c.id,[['UPDATE bl_companies SET name=?,registration=?,phone=?,phone_verified=CASE WHEN phone=? THEN phone_verified ELSE NULL END WHERE id=?',name,registration,tel,tel,c.id]]);
  }
  if(action==='note'||action==='quota'){
   if(action==='note'){
    const note=str(body.note??'',0,4000);
    return write('company_note',c.id,[['INSERT INTO bl_company_admin (company,note,updated) VALUES (?,?,?) ON CONFLICT(company) DO UPDATE SET note=excluded.note,updated=excluded.updated',c.id,note,now()]]);
   }
   const limit=Number(body.limit);
   if(!Number.isInteger(limit)||limit<1||limit>500)error('Лимит должен быть от 1 до 500');
   return write('company_quota',c.id,[['INSERT INTO bl_company_admin (company,entry_limit,updated) VALUES (?,?,?) ON CONFLICT(company) DO UPDATE SET entry_limit=excluded.entry_limit,updated=excluded.updated',c.id,limit,now()]]);
  }
  if(action==='verification'){
   if(c.status!=='pending')error('Новая ссылка нужна только компании на проверке',409);
   return write('company_verification_reset',c.id,[['INSERT INTO bl_company_verification (company,code) VALUES (?,?) ON CONFLICT(company) DO UPDATE SET code=excluded.code,telegram_sender=NULL,received=NULL',c.id,uuid()]]);
  }
  error('Выберите действие');
 }
 if(path==='admin/entries'){
  const args=[pattern,pattern,pattern];
  let where="(w.name LIKE ? ESCAPE '!' OR e.title LIKE ? ESCAPE '!' OR c.name LIKE ? ESCAPE '!')";
  if(status){if(!['approved','pending','rejected','hidden'].includes(status))error('Выберите статус');where+=' AND e.status=?';args.push(status)}
  return q.all(`SELECT e.*,w.name,c.name AS company_name FROM bl_entries e
   JOIN bl_workers w ON w.id=e.worker LEFT JOIN bl_companies c ON c.id=e.company
   WHERE ${where} ORDER BY e.created DESC LIMIT 2000`,...args);
 }
 if(path==='admin/entry'){
  const e=await q.one('SELECT * FROM bl_entries WHERE id=?',str(body.id,1,100));
  if(!e)error('Запись не найдена',404);
  if(body.action==='edit'){
   const title=str(body.title,3,150),description=str(body.description,20,6000);
   if(!validDate(body.date)||body.date>localDay())error('Проверьте дату случая');
   checkPublicationText(title,description);
   return write('entry_corrected',e.id,[['UPDATE bl_entries SET title=?,description=?,event_date=? WHERE id=?',title,description,body.date,e.id]]);
  }
  if(body.action==='hide'||body.action==='restore'){
   const from=body.action==='hide'?'approved':'hidden',to=body.action==='hide'?'hidden':'approved';
   if(e.status!==from)error('Статус записи изменился. Обновите список.',409);
   if(to==='approved')checkPublicationText(e.title,e.description,e.urgent_reason);
   // Keep the original publication timestamp so restoration does not resend the daily digest.
   return write('entry_'+body.action,e.id,[['UPDATE bl_entries SET status=? WHERE id=? AND status=?',to,e.id,from]]);
  }
  error('Выберите действие');
 }
 if(path==='admin/close-urgent'){
  if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>100)error('Выберите от 1 до 100 записей');
  const ids=[...new Set(body.ids.map(id=>str(id,1,100)))];
  return write('urgent_bulk_closed',String(ids.length),ids.map(id=>['UPDATE bl_entries SET urgent=0 WHERE id=?',id]));
 }
 if(path==='admin/duplicates'){
  // Candidates require manual inspection. Matching contact information alone does not merge identities.
  return q.all(`SELECT a.id AS first_id,a.name AS first_name,a.birthday AS first_birthday,a.phone AS first_phone,
   b.id AS second_id,b.name AS second_name,b.birthday AS second_birthday,b.phone AS second_phone
   FROM bl_workers a JOIN bl_workers b ON a.id<b.id
   AND (a.phone=b.phone OR (a.normal_name=b.normal_name AND a.birthday=b.birthday)) LIMIT 300`);
 }
 if(path==='admin/acquaintances'){
  if(method==='GET')return q.all(`SELECT a.*,w.name AS worker_name,c.name AS company_name FROM bl_acquaintances a
   JOIN bl_workers w ON w.id=a.worker JOIN bl_companies c ON c.id=a.company
   WHERE w.name LIKE ? ESCAPE '!' OR c.name LIKE ? ESCAPE '!' ORDER BY a.created DESC LIMIT 1000`,pattern,pattern);
  const worker=str(body.worker,1,100),companyId=str(body.company,1,100);
  return write('acquaintance_removed',worker,[['DELETE FROM bl_acquaintances WHERE worker=? AND company=?',worker,companyId]]);
 }
 if(path==='admin/audit'){
  const args=[pattern,pattern,pattern];
  let where="(a.action LIKE ? ESCAPE '!' OR a.target LIKE ? ESCAPE '!' OR coalesce(c.name,'') LIKE ? ESCAPE '!')";
  for(const [parameter,comparison] of [['from','>='],['to','<=']]){
   const value=url.searchParams.get(parameter);
   if(value){if(!validDate(value))error('Проверьте дату');where+=` AND substr(a.created,1,10)${comparison}?`;args.push(value)}
  }
  return q.all(`SELECT a.action,a.target,a.created,coalesce(c.name,'Администратор BList') AS company_name
   FROM bl_audit a LEFT JOIN bl_companies c ON c.id=a.company WHERE ${where} ORDER BY a.created DESC LIMIT 5000`,...args);
 }
 if(path==='admin/announcement'){
  const title=str(body.title,3,150),message=str(body.message,1,3000),id=str(body.requestId,36,36);
  if(!/^[0-9a-f-]{36}$/i.test(id))error('Неверный идентификатор запроса');
  checkPublicationText(title,message);
  return write('announcement_sent',id,[["INSERT INTO bl_notifications (id,company,kind,title,body,created) SELECT ?||':'||id,id,'announcement',?,?,? FROM bl_companies WHERE status='active' ON CONFLICT(id) DO NOTHING",'announcement:'+id,title,JSON.stringify({message}),now()]]);
 }
 if(path==='admin/settings'){
  if(method==='GET'){
   const rows=await q.all("SELECT key,value FROM bl_settings WHERE key IN ('public_banner','publication_paused')");
   return Object.fromEntries(rows.map(row=>[row.key,row.value]));
  }
  if(!['public_banner','publication_paused'].includes(body.key))error('Выберите настройку');
  const value=body.key==='public_banner'?str(body.value??'',0,500):body.value===true?'1':'0';
  checkPublicationText(value);
  return write('setting_updated',body.key,[['INSERT INTO bl_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',body.key,value]]);
 }
 error('Не найдено',404);
}
