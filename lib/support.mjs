import {supportAnswer,supportHandoff} from './support-knowledge.mjs';
const statuses=['open','answered','resolved'];
export async function supportHandle({path,method,body,url,q,user,company,admin,error,str,uuid,now,rate}){
 if(!user)error('Войдите в кабинет',401);
 const threadFor=async(id)=>{const row=id?await q.one('SELECT * FROM bl_support_threads WHERE id=?',id):await q.one('SELECT * FROM bl_support_threads WHERE company=?',user.id);if(id&&(!row||!admin&&row.company!==user.id))error('Обращение не найдено',404);return row};
 const unread=async(t,operator)=>t?(await q.one('SELECT count(*) n FROM bl_support_messages WHERE thread=? AND kind IN (SELECT value FROM json_each(?)) AND id>?',t.id,JSON.stringify(operator?['user']:['operator','assistant']),operator?t.operator_read:t.user_read)).n:0;
 if(path==='support/state'&&method==='GET'){const t=await threadFor();return {unread:await unread(t,false),attention:admin?(await q.one("SELECT count(*) n FROM bl_support_threads t WHERE t.mode='operator' AND t.status!='resolved' AND EXISTS(SELECT 1 FROM bl_support_messages m WHERE m.thread=t.id AND m.kind='user' AND m.id>t.operator_read)")).n:0}}
 if(path==='support/threads'&&method==='GET'){
  if(!admin)error('Действие доступно администратору',403);
  const filter=url.searchParams.get('filter')||'open',search=(url.searchParams.get('q')||'').trim().slice(0,120).replace(/[!%_]/g,'!$&');
  if(!['open','resolved','all'].includes(filter))error('Неверный фильтр');
  return q.all(`SELECT t.*,coalesce(c.name,u.email,'BList') name,coalesce(c.email,u.email,'') email,
   (SELECT text FROM bl_support_messages WHERE thread=t.id ORDER BY id DESC LIMIT 1) preview,
   (SELECT count(*) FROM bl_support_messages WHERE thread=t.id AND kind='user' AND id>t.operator_read) unread
   FROM bl_support_threads t LEFT JOIN bl_companies c ON c.id=t.company LEFT JOIN bl_google_users u ON u.id=t.company
   WHERE (?='all' OR (?='open' AND t.status!='resolved' AND t.mode='operator') OR (?='resolved' AND t.status='resolved')) AND
   (?='' OR coalesce(c.name,'') LIKE ? ESCAPE '!' OR coalesce(c.email,u.email,'') LIKE ? ESCAPE '!') ORDER BY t.updated DESC,t.id LIMIT 100`,filter,filter,filter,search,'%'+search+'%','%'+search+'%');
 }
 if(path==='support/thread'&&method==='GET'){
  const t=await threadFor(url.searchParams.get('id'));if(!t)return {thread:null,messages:[],hasOlder:false};
  const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<1)error('Неверный указатель сообщений');
  const rows=await q.all('SELECT id,kind,text,created FROM bl_support_messages WHERE thread=? AND id<? ORDER BY id DESC LIMIT 51',t.id,before),hasOlder=rows.length>50;
  return {thread:{id:t.id,status:t.status,mode:t.mode,...(admin?{company:t.company}:{} )},messages:rows.slice(0,50).reverse(),hasOlder};
 }
 if(['support/send','support/handoff'].includes(path)&&method==='POST'){
  const handoff=path==='support/handoff',locale=['ru','en','he'].includes(body.locale)?body.locale:'ru';
  if(handoff&&admin)error('Действие доступно компании',403);
  if(handoff)body.text=({ru:'Связаться с оператором',en:'Contact an operator',he:'פנייה לנציג'})[locale];
  const text=str(body.text,1,2000),clientId=str(body.clientId,36,36);if(!/^[a-f0-9-]{36}$/i.test(clientId))error('Неверный идентификатор сообщения');
  let t=await threadFor(body.threadId);if(admin&&!body.threadId)error('Выберите обращение');
  if(!admin&&body.threadId&&t?.company!==user.id)error('Обращение не найдено',404);
  if(!t){await q.run('INSERT INTO bl_support_threads (id,company,status,mode,updated) VALUES (?,?,?,?,?) ON CONFLICT(company) DO NOTHING',uuid(),user.id,'open','bot',now());t=await threadFor()}
  const prior=await q.one('SELECT text,thread FROM bl_support_messages WHERE actor=? AND client_id=?',user.id,clientId);if(prior){if(prior.text!==text||prior.thread!==t.id)error('Сообщение с этим идентификатором уже отправлено',409);return {ok:true,threadId:t.id,duplicate:true}}
  await rate('support-message',admin?500:100);
  const previous=!admin&&t.mode==='bot'?await q.one("SELECT text FROM bl_support_messages WHERE thread=? AND kind='assistant' ORDER BY id DESC LIMIT 1",t.id):null;
  const answer=!admin&&!handoff&&t.mode==='bot'?supportAnswer(text,locale,body.topic,previous?.text):null;
  const automatic=!admin&&(handoff||t.mode==='bot')?(answer||supportHandoff(locale)):null;
  const mode=admin||handoff||!answer?'operator':'bot';
  await q.batch([
   ['INSERT INTO bl_support_messages (thread,actor,client_id,kind,text,created) VALUES (?,?,?,?,?,?) ON CONFLICT(actor,client_id) DO NOTHING',t.id,user.id,clientId,admin?'operator':'user',text,now()],
   ...(automatic?[['INSERT INTO bl_support_messages (thread,actor,client_id,kind,text,created) VALUES (?,?,?,?,?,?) ON CONFLICT(actor,client_id) DO NOTHING',t.id,'support-assistant',user.id+':'+clientId,'assistant',automatic,now()]]:[]),
   ['UPDATE bl_support_threads SET status=?,mode=?,updated=? WHERE id=? AND changes()>0',admin||answer?'answered':'open',mode,now(),t.id],
  ]);return {ok:true,threadId:t.id};
 }
 if(path==='support/bot'&&method==='POST'){if(admin)error('Действие доступно компании',403);const t=await threadFor(body.threadId);if(t)await q.run("UPDATE bl_support_threads SET mode='bot',status='resolved',updated=? WHERE id=?",now(),t.id);return {ok:true}}
 if(path==='support/read'&&method==='POST'){
  const t=await threadFor(body.threadId);if(!t)return {ok:true};if(!Number.isSafeInteger(body.seq)||body.seq<0)error('Неверный указатель сообщений');
  const max=(await q.one('SELECT coalesce(max(id),0) n FROM bl_support_messages WHERE thread=?',t.id)).n,key=admin?'operator_read':'user_read';
  await q.run(`UPDATE bl_support_threads SET ${key}=max(${key},?) WHERE id=?`,Math.min(body.seq,max),t.id);return {ok:true};
 }
 if(path==='support/status'&&method==='POST'){
  if(!admin)error('Действие доступно администратору',403);if(!statuses.includes(body.status))error('Неверный статус');const t=await threadFor(str(body.threadId,1,80));
  await q.run("UPDATE bl_support_threads SET status=?,mode=CASE WHEN ?='resolved' THEN 'bot' ELSE mode END,updated=? WHERE id=?",body.status,body.status,now(),t.id);return {ok:true};
 }
 error('Не найдено',404);
}
