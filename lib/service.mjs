const now=()=>new Date().toISOString(),id=()=>crypto.randomUUID(),DAY=86400000;
export const roles=['owner','hr','dispatcher','viewer'];
export const kinds=['Неявка','Опоздание','Повреждение груза','Спор по расчётам','Нарушение договорённости','Рекомендация','Другой случай'];
export const published=['confirmed','unconfirmed','settled'];
const decode=r=>r?({...r,...JSON.parse(r.data||'{}'),data:undefined}):null;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
const text=(v,min=1,max=500)=>{if(typeof v!=='string'||v.trim().length<min||v.trim().length>max)fail('Проверьте обязательные поля и длину текста');return v.trim()};
export const normalizePhone=v=>String(v||'').replace(/[^0-9]/g,'').replace(/^00/,'');
export const digest=async v=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof v==='string'?new TextEncoder().encode(v):v))).map(v=>v.toString(16).padStart(2,'0')).join('');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(24))).map(v=>v.toString(16).padStart(2,'0')).join('');
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(bytes){let bits=0,value=0,out='';for(const b of bytes){value=(value<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out}
function from32(s){let bits=0,value=0,out=[];for(const c of s){value=(value<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8}}return new Uint8Array(out)}
export async function totp(secret,counter){const bytes=new Uint8Array(8);new DataView(bytes.buffer).setBigUint64(0,BigInt(counter));const key=await crypto.subtle.importKey('raw',from32(secret),{name:'HMAC',hash:'SHA-1'},false,['sign']);const sig=new Uint8Array(await crypto.subtle.sign('HMAC',key,bytes));const o=sig[19]&15;return String(((sig[o]&127)<<24|sig[o+1]<<16|sig[o+2]<<8|sig[o+3])%1000000).padStart(6,'0')}
async function cryptKey(value,usage){if(!value)fail('Защита двухфакторного входа ещё не настроена',503);return crypto.subtle.importKey('raw',new Uint8Array((await digest(value)).match(/../g).map(x=>parseInt(x,16))),'AES-GCM',false,[usage])}
async function encrypt(secret,value){const key=await cryptKey(value,'encrypt'),iv=crypto.getRandomValues(new Uint8Array(12));const data=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(secret)));return btoa(String.fromCharCode(...iv,...data))}
async function decrypt(secret,value){const buf=Uint8Array.from(atob(secret),c=>c.charCodeAt(0));return new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:buf.slice(0,12)},await cryptKey(value,'decrypt'),buf.slice(12)))}
async function mac(value,secret){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret||''),{name:'HMAC',hash:'SHA-256'},false,['sign']);return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join('')}
async function hasSecondFactor(req,user,key){if(!user||!key)return false;const value=req.headers.get('cookie')?.match(/(?:^|;\s*)blist_2fa=([^;]+)/)?.[1];if(!value)return false;const [expires,signature]=value.split('.');if(!expires||!signature||Number(expires)<Date.now()||Number(expires)>Date.now()+31*60000)return false;const expected=await mac(user.id+':'+expires,key);let mismatch=expected.length^signature.length;for(let i=0;i<expected.length;i++)mismatch|=expected.charCodeAt(i)^signature.charCodeAt(i);return mismatch===0}
export async function handle(req,env,identity){
 const db=env.DB,url=new URL(req.url),path=url.pathname.replace(/^\/api\//,''),method=req.method;
 const one=(sql,...args)=>db.prepare(sql).bind(...args).first();
 const all=async(sql,...args)=>(await db.prepare(sql).bind(...args).all()).results||[];
 const run=(sql,...args)=>db.prepare(sql).bind(...args).run();
 let user=identity,member,org,admin=false,apiKey=false;
 try{
  if(path==='health')return json({ok:true,service:'blist'});
  if(!db)fail('Хранилище ещё не подключено',503);
  if(!['GET','POST'].includes(method))fail('Метод не поддерживается',405);
  if(method==='POST'&&req.headers.get('origin')&&req.headers.get('origin')!==url.origin)fail('Недопустимый источник запроса',403);
  if(Number(req.headers.get('content-length')||0)>6000000)fail('Файл слишком большой',413);
  if(!user&&req.headers.get('authorization')?.startsWith('Bearer ')){
   const token=await one("SELECT * FROM tokens WHERE hash=? AND type='api' AND used=0 AND expires>?",await digest(req.headers.get('authorization').slice(7)),now());
   if(token){member=await one('SELECT * FROM members WHERE id=? AND org=? AND active=1',token.target,token.org);if(member){user={id:member.id,email:member.email};apiKey=true}}
  }
  admin=!!user&&!!env.ADMIN_EMAIL&&env.ADMIN_EMAIL.toLowerCase().split(',').map(v=>v.trim()).includes(user.email?.toLowerCase());
  if(user&&!member)member=await one('SELECT * FROM members WHERE id=? AND active=1',user.id);
  if(member)org=decode(await one('SELECT * FROM organizations WHERE id=?',member.org));
  const sec=user?await one('SELECT * FROM security WHERE id=?',user.id):null;
  const locked=!!sec?.enabled&&!(await hasSecondFactor(req,user,env.ENCRYPTION_KEY));
  const signed=()=>{if(!user)fail('Войдите в аккаунт',401)};
  const trusted=()=>{signed();if(locked&&!apiKey)fail('Подтвердите код двухфакторного входа',403);if(!admin&&(!member||org?.status!=='verified'||!org.verified_at||Date.parse(org.verified_at)<Date.now()-365*DAY))fail('Доступ откроется после проверки компании',403)};
  const write=()=>{trusted();if(apiKey)fail('API-ключ предназначен только для чтения',403);if(!admin&&member?.role==='viewer')fail('Для этого действия нужны права кадровика',403)};
  const manage=()=>{write();if(!admin&&member?.role!=='owner')fail('Нужны права руководителя',403)};
  const moderator=()=>{trusted();if(!admin)fail('Нужны права модератора',403)};
  const audit=async(action,target,detail='')=>run('INSERT INTO activity (id,org,actor,action,target,detail,created) VALUES (?,?,?,?,?,?,?)',id(),member?.org||'platform',user?.email||'worker',action,target,detail,now());
  const save=async(type,data,status='active',worker=null,recordId=id())=>{const date=now();await run('INSERT INTO records (id,type,org,worker,status,data,created,updated) VALUES (?,?,?,?,?,?,?,?)',recordId,type,member?.org||'platform',worker,status,JSON.stringify(data),date,date);await audit('create:'+type,recordId);return recordId};
  const get=async(recordId,type)=>{const r=decode(await one('SELECT * FROM records WHERE id=? AND type=?',recordId,type));if(!r)fail('Запись не найдена',404);return r};
  const visible=r=>admin||r.org===member?.org||(published.includes(r.status)&&(!r.expires||r.expires>=now()));
  const getCase=async recordId=>{const r=await get(recordId,'case');if(!visible(r))fail('Запись недоступна',403);return r};
  const own=r=>{if(!admin&&r.org!==member?.org)fail('Запись принадлежит другой компании',403)};
  const update=async(r,patch,status=r.status)=>{const old=await one('SELECT data FROM records WHERE id=?',r.id);await run('UPDATE records SET data=?,status=?,updated=? WHERE id=?',JSON.stringify({...JSON.parse(old.data),...patch}),status,now(),r.id);await audit('update:'+r.type,r.id,JSON.stringify({from:r.status,to:status,previous:JSON.parse(old.data)}));};
  const notify=async(orgId,message,target)=>run('INSERT INTO notifications (id,org,message,target,created) VALUES (?,?,?,?,?)',id(),orgId,message,target,now());
  const rate=async(name,max)=>{const key=`${name}:${user?.id||'anon'}:${new Date().toISOString().slice(0,10)}`;const result=await one('INSERT INTO limits (id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 RETURNING count',key);if(result.count>max){await audit('limit:exceeded',name,JSON.stringify({count:result.count,max}));fail('Достигнут дневной лимит. Попробуйте завтра',429)}};
  let body={};if(method==='POST'&&!path.endsWith('/file')){const raw=await req.text();if(raw.length>30000)fail('Запрос слишком большой',413);try{body=JSON.parse(raw||'{}')}catch{fail('Неверный формат запроса')}}
  if(apiKey&&(method!=='GET'||path!=='workers'))fail('API-ключ разрешает только поиск работников',403);
  if(path==='session')return json({user:user?{email:user.email}:null,admin,member,org,locked,twoFactor:!!sec?.enabled});
  if(path==='apply'&&method==='POST'){
   signed();await rate('apply',5);if(member)fail('У вас уже есть компания');const name=text(body.name,2,120),registration=text(body.registration,5,40),email=text(user.email,3,180);
   if(await one('SELECT id FROM organizations WHERE registration=?',registration))fail('Компания с таким номером уже подала заявку');
   const orgId=id();await db.batch([db.prepare('INSERT INTO organizations (id,name,registration,email,status,data,created) VALUES (?,?,?,?,?,?,?)').bind(orgId,name,registration,email,'pending',JSON.stringify({website:text(body.website||'Не указан',1,250),contact:text(body.contact,3,200),representative:text(body.representative,2,120)}),now()),db.prepare('INSERT INTO members (id,org,email,role) VALUES (?,?,?,?)').bind(user.id,orgId,email,'owner')]);return json({ok:true});
  }
  if(path==='security/setup'&&method==='POST'){signed();if(apiKey)fail('Недоступно',403);if(sec?.enabled)fail('Двухфакторный вход уже подключён');const secret=base32(crypto.getRandomValues(new Uint8Array(20)));await run('INSERT INTO security (id,secret) VALUES (?,?) ON CONFLICT(id) DO UPDATE SET secret=excluded.secret',user.id,await encrypt(secret,env.ENCRYPTION_KEY));return json({secret,uri:`otpauth://totp/BList:${encodeURIComponent(user.email)}?secret=${secret}&issuer=BList`})}
  if(path==='security/verify'&&method==='POST'){signed();await rate('totp',20);if(!sec)fail('Сначала подключите приложение-аутентификатор');const secret=await decrypt(sec.secret,env.ENCRYPTION_KEY);let counter=0;const current=Math.floor(Date.now()/30000);for(let delta=-1;delta<=1;delta++){if(await totp(secret,current+delta)===body.code&&current+delta>sec.last_counter)counter=current+delta}if(!counter)fail('Код неверен или уже использован');const changed=await run('UPDATE security SET enabled=1,last_counter=? WHERE id=? AND last_counter<?',counter,user.id,counter);if(!changed.meta.changes)fail('Код уже использован');const expires=String(Date.now()+30*60000);const response=json({ok:true});response.headers.set('set-cookie',`blist_2fa=${expires}.${await mac(user.id+':'+expires,env.ENCRYPTION_KEY)}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=1800`);return response}
  if(path==='invite/accept'&&method==='POST'){signed();const token=await one("SELECT * FROM tokens WHERE hash=? AND type='invite' AND used=0 AND expires>?",await digest(text(body.token,20,100)),now());if(!token||token.email?.toLowerCase()!==user.email?.toLowerCase())fail('Приглашение недействительно или предназначено другому аккаунту');if(member)fail('Вы уже состоите в компании');const result=await run('UPDATE tokens SET used=1 WHERE id=? AND used=0',token.id);if(!result.meta.changes)fail('Приглашение уже принято');await run('INSERT INTO members (id,org,email,role) VALUES (?,?,?,?)',user.id,token.org,user.email,token.role);return json({ok:true})}
  if(path==='worker-response'&&method==='POST'){
   const token=await one("SELECT * FROM tokens WHERE hash=? AND type='response' AND used=0 AND expires>?",await digest(text(body.token,20,100)),now());if(!token)fail('Ссылка недействительна или истекла',403);
   const r=await get(token.target,'case'),message=text(body.message,20,4000);const consumed=await run('UPDATE tokens SET used=1 WHERE id=? AND used=0',token.id);if(!consumed.meta.changes)fail('Ссылка уже использована');await run('INSERT INTO records (id,type,org,worker,status,data,created,updated) VALUES (?,?,?,?,?,?,?,?)',id(),'response',r.org,r.worker,'pending',JSON.stringify({caseId:r.id,message,request:body.request==='appeal'?'appeal':'reply'}),now(),now());if(body.request==='appeal')await run('INSERT INTO records (id,type,org,worker,status,data,created,updated) VALUES (?,?,?,?,?,?,?,?)',id(),'appeal',r.org,r.worker,'pending',JSON.stringify({caseId:r.id,message,previousReviewer:r.reviewer||null}),now(),now());await notify(r.org,'Работник прислал ответ по обращению',r.id);return json({ok:true})
  }
  if(path==='companies'){
   moderator();if(method==='GET')return json(await all('SELECT * FROM organizations ORDER BY created DESC'));
   const company=await one('SELECT * FROM organizations WHERE id=?',body.id);if(!company)fail('Компания не найдена',404);if(!['verified','rejected','suspended','pending'].includes(body.status))fail('Некорректный статус');text(body.reason,10,2000);
   await run('UPDATE organizations SET status=?,verified_at=?,data=? WHERE id=?',body.status,body.status==='verified'?now():null,JSON.stringify({...JSON.parse(company.data),reviewNote:body.reason}),company.id);await audit('company:'+body.status,company.id,body.reason);await notify(company.id,'Обновлён статус проверки компании',company.id);return json({ok:true});
  }
  if(path==='reverify'&&method==='POST'){signed();if(!org||member.role!=='owner')fail('Нужны права руководителя',403);await run("UPDATE organizations SET status='pending' WHERE id=?",org.id);await audit('company:reverify',org.id);return json({ok:true})}
  if(path==='notifications'){signed();if(!member)return json([]);if(method==='POST'){await run('UPDATE notifications SET read=1 WHERE org=?',member.org);return json({ok:true})}return json(await all('SELECT * FROM notifications WHERE org=? ORDER BY created DESC LIMIT 100',member.org))}
  trusted();
  if(path==='abuse'){moderator();return json(await all("SELECT actor,org,target,detail,created FROM activity WHERE action='limit:exceeded' ORDER BY created DESC LIMIT 100"))}
  if(path==='dashboard'){const scope=admin?'1=1':'org=?',args=admin?[]:[member.org];return json({counts:await all(`SELECT type,status,count(*) AS count FROM records WHERE ${scope} GROUP BY type,status`,...args),notifications:member?await all('SELECT * FROM notifications WHERE org=? ORDER BY created DESC LIMIT 5',member.org):[]})}
  if(path==='workers'){
   if(method==='GET'){
    await rate(apiKey?'api-search':'search',apiKey?200:80);const q=(url.searchParams.get('q')||'').trim();if(q.length<2)return json([]);if(q.length>120)fail('Слишком длинный запрос');const phone=normalizePhone(q);const found=await all("SELECT * FROM records WHERE type='worker' AND status='active' AND (json_extract(data,'$.searchName') LIKE ? ESCAPE '!' OR json_extract(data,'$.phone')=?) ORDER BY created DESC LIMIT 31",'%'+q.toLocaleLowerCase('ru').replace(/[!%_]/g,'!$&')+'%',phone);
    const result=[];for(const row of found){const w=decode(row),cases=await all("SELECT * FROM records WHERE type='case' AND worker=? AND (org=? OR status IN ('confirmed','unconfirmed','settled')) ORDER BY created DESC",w.id,member?.org||'platform');const filtered=cases.filter(c=>c.org===member?.org||!decode(c).expires||decode(c).expires>=now());if(!admin&&w.org!==member.org&&!filtered.some(c=>published.includes(c.status)))continue;result.push({...w,phone:undefined,cases:filtered.map(c=>({id:c.id,status:c.status,kind:decode(c).kind,date:decode(c).date}))})}await audit('search','workers',`results:${result.length}`);return json(result.slice(0,30));
   }
   write();await rate('worker-create',20);const name=text(body.name,2,120),phone=normalizePhone(body.phone);if(phone.length<8||phone.length>15)fail('Укажите корректный телефон');if(await one("SELECT id FROM records WHERE type='worker' AND org=? AND json_extract(data,'$.phone')=? AND status='active'",member?.org||'platform',phone))fail('Такая карточка уже существует. Найдите её по точному телефону');if(!['Грузчик','Водитель','Экспедитор','Бригадир'].includes(body.specialty))fail('Выберите специализацию');return json({id:await save('worker',{name,searchName:name.toLocaleLowerCase('ru'),phone,specialty:body.specialty,region:text(body.region,2,80),skills:text(body.skills||'Не указаны',1,500)})});
  }
  if(path==='cases'){
   if(method==='GET'){const rows=admin?await all("SELECT * FROM records WHERE type='case' ORDER BY updated DESC LIMIT 200"):await all("SELECT * FROM records WHERE type='case' AND org=? ORDER BY updated DESC LIMIT 200",member.org);return json(rows.map(decode))}
   write();await rate('case-create',20);const w=await get(body.workerId,'worker');if(!admin&&w.org!==member?.org&&!(await one("SELECT id FROM records WHERE type='case' AND worker=? AND status IN ('confirmed','unconfirmed','settled') AND json_extract(data,'$.expires')>?",w.id,now())))fail('Карточка недоступна',403);const data={workerName:w.name,kind:text(body.kind,2,80),date:text(body.date,10,10),description:text(body.description,20,4000),relationship:text(body.relationship,10,2000),order:text(body.order||'Не указан',1,120),expires:new Date(Date.now()+365*DAY).toISOString()};if(!kinds.includes(data.kind)||!/^\d{4}-\d{2}-\d{2}$/.test(data.date)||!Number.isFinite(Date.parse(data.date))||data.date>now().slice(0,10))fail('Проверьте категорию и дату');if(await one("SELECT id FROM records WHERE type='case' AND org=? AND worker=? AND json_extract(data,'$.date')=? AND json_extract(data,'$.order')=? AND status!='withdrawn'",member?.org||'platform',w.id,data.date,data.order))fail('Обращение по этому заказу и дате уже существует');return json({id:await save('case',data,'draft',w.id)});
  }
  const match=path.match(/^cases\/([^/]+)(?:\/(.*))?$/);
  if(match){
   const r=await getCase(match[1]),action=match[2];
   if(!action&&method==='GET'){
    await audit('view:case',r.id);const privateAccess=admin||r.org===member?.org;
    const filesList=privateAccess?await all('SELECT id,name,mime,hash,size,created FROM files WHERE record=?',r.id):[];
    const responses=await all("SELECT * FROM records WHERE type IN ('response','appeal','correction','removal','settlement') AND json_extract(data,'$.caseId')=? AND (org=? OR status='published') ORDER BY created",r.id,admin?r.org:member?.org||'platform');
    const timeline=await all('SELECT action,detail,created FROM activity WHERE target=? ORDER BY created',r.id);
    return json({...r,relationship:privateAccess?r.relationship:undefined,files:filesList,responses:responses.map(decode),timeline:timeline.map(t=>({...t,detail:privateAccess?t.detail:''})),company:(await one('SELECT name FROM organizations WHERE id=?',r.org))?.name||'BList'});
   }
   if(action==='file'&&method==='POST'){
    write();own(r);if(!['draft','needs_info'].includes(r.status))fail('Материалы можно добавить в черновик или по запросу модератора');if(!env.BUCKET)fail('Хранилище файлов недоступно',503);const form=await req.formData(),file=form.get('file');if(!(file instanceof File)||file.size<1||file.size>5*1024*1024)fail('Выберите файл до 5 МБ');if(!['application/pdf','image/png','image/jpeg','text/plain'].includes(file.type))fail('Разрешены PDF, PNG, JPG и TXT');if((await one('SELECT count(*) AS n FROM files WHERE record=?',r.id)).n>=10)fail('Не более 10 файлов на обращение');const bytes=await file.arrayBuffer(),fileId=id(),hash=await digest(bytes);await env.BUCKET.put(fileId,bytes,{httpMetadata:{contentType:file.type}});await run('INSERT INTO files (id,org,record,name,mime,hash,size,created) VALUES (?,?,?,?,?,?,?,?)',fileId,r.org,r.id,file.name.slice(0,150),file.type,hash,file.size,now());await audit('upload',r.id,hash);return json({ok:true,id:fileId,hash});
   }
   if(method!=='POST')fail('Не найдено',404);write();
   if(action==='submit'){own(r);if(!['draft','needs_info'].includes(r.status))fail('Запись уже отправлена');if(!(await one('SELECT id FROM files WHERE record=?',r.id)))fail('Прикрепите хотя бы один подтверждающий материал');await update(r,{submitted:now()},'pending')}
   else if(action==='edit'){own(r);if(!['draft','needs_info'].includes(r.status))fail('Для опубликованной записи подайте запрос на исправление');await update(r,{description:text(body.description,20,4000),relationship:text(body.relationship,10,2000)})}
   else if(action==='withdraw'){own(r);if(!['draft','needs_info','pending'].includes(r.status))fail('Для опубликованной записи используйте запрос на снятие');await update(r,{},'withdrawn')}
   else if(action==='review'){
    moderator();if(!['pending','review','needs_info'].includes(r.status))fail('Запись не находится на рассмотрении');if(r.org===member?.org)fail('Нельзя рассматривать обращение своей компании');if(!['review','needs_info',...published,'rejected'].includes(body.status))fail('Некорректное решение');if(body.status==='confirmed'&&!(await one('SELECT id FROM files WHERE record=?',r.id)))fail('Нужны подтверждающие материалы');const reason=text(body.reason,20,4000);await update(r,{outcome:reason,reviewer:user.id,reviewed:now()},body.status);await notify(r.org,'Обновлён результат рассмотрения обращения',r.id);for(const watcher of await all("SELECT DISTINCT org FROM records WHERE type='watch' AND worker=?",r.worker))await notify(watcher.org,'Обновилась сохранённая карточка работника',r.id);
   }
   else if(action==='response-link'){own(r);const token=random();await run('INSERT INTO tokens (id,hash,type,org,target,expires) VALUES (?,?,?,?,?,?)',id(),await digest(token),'response',r.org,r.id,new Date(Date.now()+14*DAY).toISOString());await audit('worker:response-link',r.id);return json({url:`${url.origin}/#response=${token}`,notice:'Передайте ссылку лично работнику. Сервис не отправляет SMS.'})}
   else if(['appeal','correction','removal','settlement'].includes(action)){own(r);await save(action,{caseId:r.id,message:text(body.message,20,4000),scope:action==='removal'&&body.scope==='erase'?'erase':'archive',previousReviewer:r.reviewer||null},'pending',r.worker);await audit('request:'+action,r.id)}
   else fail('Действие не найдено',404);return json({ok:true});
  }
  if(path.startsWith('files/')&&method==='GET'){const f=await one('SELECT * FROM files WHERE id=?',path.slice(6));if(!f)fail('Файл не найден',404);if(!admin&&f.org!==member?.org)fail('Материалы доступны только автору и модератору',403);const file=await env.BUCKET?.get(f.id);if(!file)fail('Файл не найден',404);await audit('download',f.record);return new Response(file.body,{headers:{'content-type':'application/octet-stream','content-disposition':`attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,'cache-control':'no-store','x-content-type-options':'nosniff'}})}
  if(path==='requests'){
   moderator();if(method==='GET')return json((await all("SELECT * FROM records WHERE type IN ('appeal','correction','removal','settlement','response') ORDER BY created DESC LIMIT 200")).map(decode));
   const r=decode(await one('SELECT * FROM records WHERE id=?',body.id));if(!r||!['appeal','correction','removal','settlement','response'].includes(r.type))fail('Запрос не найден');if(r.status!=='pending')fail('Запрос уже рассмотрен');if(!['accepted','rejected'].includes(body.status))fail('Выберите решение');if(r.type==='appeal'&&r.previousReviewer===user.id)fail('Апелляцию должен рассмотреть другой модератор');const reason=text(body.reason,20,4000),c=await get(r.caseId,'case');
   if(body.status==='accepted'){
    if(r.type==='removal'){
     if(r.scope==='erase'){
      const attachments=await all('SELECT id FROM files WHERE record=?',c.id);for(const file of attachments)await env.BUCKET?.delete(file.id);
      await run('DELETE FROM files WHERE record=?',c.id);
      await run("UPDATE tokens SET used=1 WHERE target=? AND type='response'",c.id);
      const linked=await all("SELECT id FROM records WHERE json_extract(data,'$.caseId')=?",c.id);
      for(const child of linked){await run('UPDATE records SET data=? WHERE id=?',JSON.stringify({caseId:c.id,message:'Содержание удалено по запросу'}),child.id);await run("UPDATE activity SET detail='' WHERE target=?",child.id)}
      await run("UPDATE records SET status='erased',worker=NULL,data=?,updated=? WHERE id=?",JSON.stringify({workerName:'Содержание удалено',kind:'Другой случай',date:c.date,description:'Содержание и материалы удалены по принятому запросу.',outcome:reason}),now(),c.id);
      await run("UPDATE activity SET detail='' WHERE target=?",c.id);await audit('erase:case',c.id);
     }else await update(c,{outcome:reason},'archived');
    }
    if(r.type==='settlement')await update(c,{outcome:reason},'settled');
    if(r.type==='correction')await update(c,{correction:r.message,correctionDecision:reason});
    if(r.type==='appeal')await update(c,{appealDecision:reason,reviewer:user.id},'review');
   }
   if(r.type==='removal'&&r.scope==='erase'&&body.status==='accepted'){await run('UPDATE records SET status=?,data=?,updated=? WHERE id=?','accepted',JSON.stringify({caseId:c.id,message:'Принят запрос на удаление содержания',outcome:reason}),now(),r.id)}else await update(r,{outcome:reason},r.type==='response'&&body.status==='accepted'?'published':body.status);await audit('request:decision',c.id,reason);await notify(c.org,'Рассмотрен запрос по обращению',c.id);return json({ok:true});
  }
  if(path==='saved'){
   if(!member)return json([]);if(method==='GET'){const rows=await all("SELECT * FROM records WHERE type='watch' AND org=?",member.org);return json(await Promise.all(rows.map(async r=>{const profile=decode(await one('SELECT * FROM records WHERE id=?',r.worker));if(profile)delete profile.phone;return {...decode(r),profile}})))}
   write();const worker=await get(body.workerId,'worker');if(!admin&&worker.org!==member.org&&!(await one("SELECT id FROM records WHERE type='case' AND worker=? AND status IN ('confirmed','unconfirmed','settled')",worker.id)))fail('Карточка недоступна',403);const found=await one("SELECT id FROM records WHERE type='watch' AND org=? AND worker=?",member.org,worker.id);if(found)await run('DELETE FROM records WHERE id=?',found.id);else await save('watch',{},'active',worker.id);return json({ok:true});
  }
  if(path==='notes'||path==='checklists'){
   if(!member)fail('Сначала зарегистрируйте компанию');const worker=text(url.searchParams.get('worker')||body.workerId,1,100),type=path==='notes'?'note':'checklist';if(method==='GET')return json((await all('SELECT * FROM records WHERE type=? AND org=? AND worker=? ORDER BY created DESC',type,member.org,worker)).map(decode));write();await get(worker,'worker');await save(type,type==='note'?{message:text(body.message,2,2000)}:{items:JSON.stringify(body.items||{}).slice(0,3000)},'active',worker);return json({ok:true});
  }
  if(path==='team'){
   manage();if(!member)fail('Сначала зарегистрируйте компанию');if(method==='GET')return json(await all('SELECT id,email,role,active FROM members WHERE org=?',member.org));
   if(body.action==='invite'){const email=text(body.email,5,180).toLowerCase();if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))fail('Проверьте email');if(!roles.includes(body.role)||body.role==='owner')fail('Выберите роль сотрудника');const token=random();await run('INSERT INTO tokens (id,hash,type,org,target,email,role,expires) VALUES (?,?,?,?,?,?,?,?)',id(),await digest(token),'invite',member.org,'',email,body.role,new Date(Date.now()+7*DAY).toISOString());await audit('invite',email,body.role);return json({url:`${url.origin}/#invite=${token}`})}
   const target=await one('SELECT * FROM members WHERE id=? AND org=?',body.id,member.org);if(!target||target.role==='owner')fail('Нельзя изменить руководителя');if(!roles.includes(body.role)||body.role==='owner')fail('Неверная роль');await run('UPDATE members SET role=?,active=? WHERE id=?',body.role,body.active===false?0:1,target.id);await run("UPDATE tokens SET used=1 WHERE type='api' AND target=?",target.id);await audit('team:update',target.id);return json({ok:true});
  }
  if(path==='audit'){manage();return json(await all('SELECT actor,action,target,detail,created FROM activity WHERE org=? ORDER BY created DESC LIMIT 200',member?.org||'platform'))}
  if(path==='export'){manage();await rate('export',10);const r=await getCase(text(url.searchParams.get('id'),1,100));await audit('export',r.id);return json({title:'Отчёт BList',generated:now(),author:user.email,case:{id:r.id,workerName:r.workerName,kind:r.kind,date:r.date,status:r.status,description:r.description,outcome:r.outcome||null},note:'Отчёт отражает состояние записи на дату выгрузки. Отсутствие записей не является рекомендацией к найму.'})}
  if(path==='keys'){
   manage();if(!member)fail('Сначала зарегистрируйте компанию');if(method==='GET')return json(await all("SELECT id,expires,used FROM tokens WHERE type='api' AND org=?",member.org));if(body.action==='revoke'){await run("UPDATE tokens SET used=1 WHERE id=? AND org=? AND type='api'",text(body.id),member.org);await audit('api:revoke',body.id);return json({ok:true})}
   if(!sec?.enabled||locked)fail('Подключите и подтвердите двухфакторный вход перед созданием API-ключа',403);const token=random();await run('INSERT INTO tokens (id,hash,type,org,target,expires) VALUES (?,?,?,?,?,?)',id(),await digest(token),'api',member.org,user.id,new Date(Date.now()+90*DAY).toISOString());await audit('api:create','read-only');return json({token,expiresDays:90});
  }
  fail('Маршрут не найден',404);
 }catch(e){if(!e.status)console.error('BList request failed',path,e.message);return json({error:e.status?e.message:'Не удалось выполнить действие. Попробуйте ещё раз.'},e.status||500)}
}
