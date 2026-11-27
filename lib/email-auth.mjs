import {getGoogleUser,issueSession} from './google-auth.mjs';
import {pinHash} from './company-pin.mjs';
import {mailConfigured,sendServiceMail} from './service-mail.mjs';
const ORIGIN='https://blist.moventis.co.il';
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,'0')).join('');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('');
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const reply=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store'}});
export async function emailAuthRoute(req,env){
 const url=new URL(req.url),path=url.pathname;
 if(!['/api/auth/email/request','/api/auth/email/verify','/api/company/pin/recover','/api/auth/pin/reset'].includes(path))return null;
 try{
  if(req.method!=='POST')return reply({error:'Метод не поддерживается'},405);
  if(url.origin!==ORIGIN||req.headers.get('origin')!==ORIGIN)return reply({error:'Недопустимый источник запроса'},403);
  if(!env.DB||!mailConfigured(env))return reply({error:'Почта временно недоступна. Попробуйте позже.'},503);
  const raw=await req.text();if(raw.length>4096)fail('Слишком большой запрос',413);
  let body;try{body=JSON.parse(raw)}catch{fail('Неверный формат запроса')}
  const db=env.DB,now=Date.now(),prepare=(s,...v)=>db.prepare(s).bind(...v);
  const rate=async(key,max)=>{const r=await prepare('INSERT INTO bl_limits (id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',key).first();if(r.count>max)fail('Слишком много запросов. Попробуйте позже.',429)};
  const ip=await hash(req.headers.get('cf-connecting-ip')||'unknown');
  await rate('email-ip:'+ip+':'+Math.floor(now/3600000),30);
  if(path.endsWith('/request')||path.endsWith('/recover')){
   const recovery=path.endsWith('/recover');let target;
   if(recovery){
    const user=await getGoogleUser(req,env);
    if(!user)fail('Войдите в кабинет',401);
    const company=await prepare("SELECT id,email FROM bl_companies WHERE id=? AND status='active'",user.id).first();
    if(!company)fail('Нужна активная компания',403);
    target=company.id;body.email=company.email;
   }else body.email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
   if(!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/.test(body.email)||body.email.length>254)fail('Введите корректный email');
   target=target||body.email;const purpose=recovery?'pin':'login',targetHash=await hash(target);
   await rate('email-cooldown:'+purpose+':'+targetHash+':'+Math.floor(now/60000),1);
   await rate('email-daily:'+purpose+':'+targetHash+':'+Math.floor(now/86400000),10);
   // A random challenge ID binds the short code to this browser flow.
   const id=crypto.randomUUID(),code=recovery?random():String(crypto.getRandomValues(new Uint32Array(1))[0]%1000000).padStart(6,'0');
   await db.batch([
    prepare('DELETE FROM bl_email_challenges WHERE expires<? OR (purpose=? AND target=?)',now,purpose,target),
    prepare('INSERT INTO bl_email_challenges (id,purpose,target,hash,expires,created) VALUES (?,?,?,?,?,?)',id,purpose,target,await hash(id+':'+code),now+600000,now),
   ]);
   const lang=['ru','en','he'].includes(body.lang)?body.lang:'ru';
   const copy=recovery?{
    ru:['BList — восстановление PIN','Для установки нового PIN откройте ссылку. Она действует 10 минут и используется один раз.'],
    en:['BList — reset your PIN','Open the link to set a new PIN. It expires in 10 minutes and can be used once.'],
    he:['BList — איפוס קוד PIN','פתחו את הקישור להגדרת קוד PIN חדש. הקישור תקף ל־10 דקות ולשימוש חד־פעמי.'],
   }:{
    ru:['BList — код входа','Код входа: '+code+'. Он действует 10 минут. Никому его не сообщайте.'],
    en:['BList — sign-in code','Your sign-in code: '+code+'. Valid for 10 minutes. Do not share it.'],
    he:['BList — קוד כניסה','קוד הכניסה: '+code+'. תקף ל־10 דקות. אין לשתף את הקוד.'],
   };
   const [subject,message]=copy[lang];
   try{await sendServiceMail(env,{to:body.email,subject,text:message+(recovery?'\n\n'+ORIGIN+'/reset-pin#'+id+'.'+code:'')+'\n\n'+ORIGIN})}catch{await prepare('DELETE FROM bl_email_challenges WHERE id=?',id).run();fail('Не удалось отправить письмо. Попробуйте позже.',502)}
   return reply(recovery?{ok:true,email:body.email.replace(/^(.).+(@.*)$/,'$1***$2')}:{ok:true,challenge:id});
  }
  if(path.endsWith('/verify')){
   if(typeof body.challenge!=='string'||body.challenge.length>80||!/^\d{6}$/.test(body.code||''))fail('Неверный или просроченный код');
   const codeHash=await hash(body.challenge+':'+body.code);
   // Each attempt is counted atomically; concurrent requests cannot exceed five tries.
   const challenge=await prepare("UPDATE bl_email_challenges SET attempts=attempts+1 WHERE id=? AND purpose='login' AND expires>? AND attempts<5 RETURNING *",body.challenge,now).first();
   if(!challenge||challenge.hash!==codeHash)fail('Неверный или просроченный код');
   const consumed=await prepare("DELETE FROM bl_email_challenges WHERE id=? AND hash=? RETURNING target",body.challenge,codeHash).first();
   if(!consumed)fail('Неверный или просроченный код');
   const email=consumed.target;
   let user=await prepare('SELECT id,email FROM bl_google_users WHERE email=?',email).first();
   if(!user){
    const company=await prepare('SELECT id FROM bl_companies WHERE lower(email)=?',email).first();
    await prepare('INSERT INTO bl_google_users (subject,id,email,created) VALUES (?,?,?,?) ON CONFLICT DO NOTHING','email:'+email,company?.id||'email:'+crypto.randomUUID(),email,new Date().toISOString()).run();
    user=await prepare('SELECT id,email FROM bl_google_users WHERE email=?',email).first();
   }
   const response=reply({ok:true});response.headers.append('set-cookie',await issueSession(req,env,user));return response;
  }
  if(typeof body.token!=='string'||!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(body.token))fail('Ссылка недействительна или истекла');
  if(!/^\d{4}$/.test(body.pin||''))fail('PIN должен содержать ровно 4 цифры');
  if(body.pin!==body.confirmPin)fail('PIN-коды не совпадают');
  const [id,code]=body.token.split('.'),tokenHash=await hash(id+':'+code),salt=crypto.randomUUID(),pin=await pinHash(body.pin,salt);
  const result=await db.batch([
   prepare("INSERT INTO bl_company_pins (company,salt,hash,digits) SELECT c.id,?,?,4 FROM bl_companies c JOIN bl_email_challenges e ON e.target=c.id WHERE e.id=? AND e.hash=? AND e.purpose='pin' AND e.expires>? AND c.status='active' ON CONFLICT(company) DO UPDATE SET salt=excluded.salt,hash=excluded.hash,digits=4,attempts=0,locked_until=0",salt,pin,id,tokenHash,now),
   prepare("DELETE FROM bl_email_challenges WHERE id=? AND hash=? AND purpose='pin'",id,tokenHash),
  ]);
  if(!result[0].meta.changes)fail('Ссылка недействительна или истекла');
  return reply({ok:true});
 }catch(e){return reply({error:e.status?e.message:'Не удалось выполнить запрос'},e.status||500)}
}
