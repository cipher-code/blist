import {requestLanguage} from './service-locale.mjs';
import {israelSmsPhone} from './sms-import.mjs';
import {sendPhoneCode,smsInvite,trustedSmsRegistration} from './simbridge.mjs';
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))).map(x=>x.toString(16).padStart(2,'0')).join('');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export async function phoneVerification({path,body,method,env,q,user,req,rate}){
 if(!user)fail('Войдите в кабинет',401);if(method!=='POST')fail('Метод не поддерживается',405);
 if(path==='phone/invite'){const invite=await smsInvite(env,body.invite);if(!invite||!israelSmsPhone(invite.phone))fail('Приглашение недействительно или уже использовано');return {phone:invite.phone,skipDocuments:!!(invite.skip_telegram&&(invite.group_id||(await q.one("SELECT value FROM bl_settings WHERE key='sms_invite_skip_telegram'"))?.value==='true'))}}
 const phone=israelSmsPhone(body.phone)?.slice(1);if(!phone)fail('Укажите израильский мобильный номер: 0531234567 или +972531234567');const now=Date.now();
 if(path==='phone/status'){const proof=await q.one("SELECT verified FROM bl_phone_claims WHERE phone=? AND owner=? AND method='code' AND (expires=0 OR expires>?)",phone,user.id,now);return {verified:!!proof,skipDocuments:!!proof&&!!await trustedSmsRegistration(q,phone)}}
 if(await q.one('SELECT id FROM bl_companies WHERE phone=? AND phone_verified IS NOT NULL AND id<>? LIMIT 1',phone,user.id))fail('Телефон уже подтверждён за другой компанией. Войдите в её кабинет или обратитесь в поддержку.',409);
 if(path==='phone/request'){
  // A valid proof belongs to this signed-in owner, not just to the number.
  // Reusing it sends nothing and must not spend another SMS allowance.
  if(await q.one("SELECT verified FROM bl_phone_claims WHERE phone=? AND owner=? AND method='code' AND (expires=0 OR expires>?)",phone,user.id,now))return {verified:true,phone:'+'+phone,skipDocuments:!!await trustedSmsRegistration(q,phone)};
  await rate('phone-code',5);const key='sms-phone:'+await hash(phone)+':'+Math.floor(now/86400000),limit=await q.one('INSERT INTO bl_limits (id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',key);if(limit.count>5)fail('Превышен лимит SMS для этого телефона',429);
  const ip='sms-ip:'+await hash(req.headers.get('cf-connecting-ip')||user.id)+':'+Math.floor(now/3600000),ipLimit=await q.one('INSERT INTO bl_limits (id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',ip);if(ipLimit.count>20)fail('Слишком много запросов SMS',429);
  if(!env.GOOGLE_CLIENT_SECRET)fail('Подтверждение по SMS временно недоступно',503);
  const id=crypto.randomUUID(),code=String(100000+crypto.getRandomValues(new Uint32Array(1))[0]%900000),salted=await hash(id+':'+user.id+':'+phone+':'+code+':'+env.GOOGLE_CLIENT_SECRET);
  const reserved=await q.one("INSERT INTO bl_phone_challenges (id,owner,phone,hash,expires,created,status) SELECT ?,?,?,?,?,?,'sending' WHERE NOT EXISTS(SELECT 1 FROM bl_phone_challenges WHERE (owner=? OR phone=?) AND created>? AND status<>'failed') RETURNING id",id,user.id,phone,salted,now+600000,now,user.id,phone,now-60000);if(!reserved)fail('Повторный код можно запросить через минуту',429);
  try{await sendPhoneCode(env,'+'+phone,code,id,requestLanguage(req,body.lang));await q.run("UPDATE bl_phone_challenges SET status='sent' WHERE id=?",id)}catch(e){await q.run("UPDATE bl_phone_challenges SET status='failed',expires=0 WHERE id=?",id);throw e}
  return {id,retryAfter:60};
 }
 if(path==='phone/verify'){
  await rate('phone-verify',30);if(typeof body.code!=='string'||!/^\d{6}$/.test(body.code))fail('Введите шестизначный SMS-код');
  const row=await q.one("UPDATE bl_phone_challenges SET attempts=attempts+1 WHERE id=? AND owner=? AND phone=? AND status='sent' AND attempts<5 AND expires>? RETURNING *",typeof body.id==='string'?body.id:'',user.id,phone,now);if(!row)fail('Код истёк или превышено число попыток. Запросите новый.');
  if(row.hash!==await hash(row.id+':'+user.id+':'+phone+':'+body.code+':'+env.GOOGLE_CLIENT_SECRET))fail('Неверный SMS-код');
  const result=await q.batch([
   ["INSERT INTO bl_phone_claims (phone,owner,verified,method,expires) SELECT ?,?,?,'code',? WHERE EXISTS(SELECT 1 FROM bl_phone_challenges WHERE id=? AND status='sent' AND expires>?) ON CONFLICT(phone) DO UPDATE SET owner=excluded.owner,verified=excluded.verified,method=excluded.method,expires=excluded.expires WHERE bl_phone_claims.owner=excluded.owner OR (bl_phone_claims.expires<>0 AND bl_phone_claims.expires<?)",phone,user.id,new Date(now).toISOString(),now+1800000,row.id,now,now],
   ["UPDATE bl_companies SET phone_verified=? WHERE id=? AND phone=? AND EXISTS(SELECT 1 FROM bl_phone_claims WHERE phone=? AND owner=?)",new Date(now).toISOString(),user.id,phone,phone,user.id],
   ["UPDATE bl_phone_claims SET expires=0 WHERE phone=? AND owner=? AND EXISTS(SELECT 1 FROM bl_companies WHERE id=? AND phone=?)",phone,user.id,user.id,phone],
   ["UPDATE bl_phone_challenges SET status='used',expires=0 WHERE id=? AND owner=?",row.id,user.id],
  ]);if(!result[0].meta.changes)fail('Телефон уже привязан к другому кабинету',409);return {verified:true,skipDocuments:!!await trustedSmsRegistration(q,phone)};
 }
 fail('Раздел не найден',404);
}
