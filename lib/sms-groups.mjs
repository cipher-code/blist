import {israelSmsPhone as invitationPhone} from './sms-import.mjs';
const fail=(message,status=400)=>{throw Object.assign(new Error(message),{status})};
export const REGISTERED_GROUP='registered',ALL_GROUP='all';
export async function groupMembers(q,id){
 if(id===ALL_GROUP){const rows=await q.all("SELECT m.phone,m.name,m.group_id,m.group_name,(SELECT c.name FROM bl_companies c WHERE '+'||c.phone=m.phone AND c.status<>'suspended' ORDER BY (c.phone_verified IS NOT NULL) DESC,c.created,c.id LIMIT 1) company_name,EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=m.phone) registered,EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=m.phone AND c.status<>'suspended') informable,(SELECT c.phone_verified FROM bl_companies c WHERE '+'||c.phone=m.phone AND c.phone_verified IS NOT NULL LIMIT 1) verified FROM (SELECT m.phone,min(m.name) name,min(g.id) group_id,group_concat(DISTINCT g.name) group_name FROM bl_sms_group_members m JOIN bl_sms_groups g ON g.id=m.group_id WHERE g.archived=0 GROUP BY m.phone UNION ALL SELECT '+'||c.phone,c.name,NULL,NULL FROM bl_companies c WHERE c.phone_verified IS NOT NULL AND c.status<>'suspended' AND NOT EXISTS(SELECT 1 FROM bl_sms_group_members m JOIN bl_sms_groups g ON g.id=m.group_id WHERE g.archived=0 AND m.phone='+'||c.phone)) m ORDER BY coalesce(company_name,m.name),m.phone LIMIT 5000");return rows}
 if(id===REGISTERED_GROUP)return q.all("SELECT '+'||phone phone,name,name company_name,1 registered,1 informable,phone_verified verified FROM bl_companies WHERE phone_verified IS NOT NULL AND status<>'suspended' ORDER BY name,id LIMIT 5000");
 const group=await q.one('SELECT * FROM bl_sms_groups WHERE id=? AND archived=0',id);if(!group)fail('Группа не найдена',404);
 return q.all("SELECT m.phone,m.name,m.group_id,(SELECT name FROM bl_sms_groups WHERE id=m.group_id) group_name,(SELECT c.name FROM bl_companies c WHERE '+'||c.phone=m.phone AND c.status<>'suspended' ORDER BY (c.phone_verified IS NOT NULL) DESC,c.created,c.id LIMIT 1) company_name,EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=m.phone) registered,EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=m.phone AND c.status<>'suspended') informable,(SELECT c.phone_verified FROM bl_companies c WHERE '+'||c.phone=m.phone AND c.phone_verified IS NOT NULL LIMIT 1) verified FROM bl_sms_group_members m WHERE m.group_id=? ORDER BY m.name,m.phone LIMIT 5000",id);
}
export async function smsGroupsHandle({route,method,body,q,url,user,rate}){
 const name=v=>{if(typeof v!=='string'||!v.trim()||v.trim().length>100)fail('Укажите название группы');return v.trim()};
 if(route==='/group/check'&&method==='POST'){
  if(!Array.isArray(body.items)||body.items.length>5000)fail('В файле допускается до 5000 строк и 100 столбцов');
  const phones=[...new Set(body.items.map(item=>invitationPhone(item?.phone)).filter(Boolean))];
  if(!phones.length)return {excluded:[]};
  return {excluded:await q.all("SELECT DISTINCT j.value phone FROM json_each(?) j WHERE EXISTS(SELECT 1 FROM bl_sms_group_members m WHERE m.phone=j.value) OR EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=j.value AND c.phone_verified IS NOT NULL)",JSON.stringify(phones))};
 }
 if(route==='/groups'&&method==='GET')return [{id:ALL_GROUP,name:'Все контакты',system:true,total:(await q.one("SELECT count(*) n FROM (SELECT m.phone FROM bl_sms_group_members m JOIN bl_sms_groups g ON g.id=m.group_id WHERE g.archived=0 UNION SELECT '+'||phone FROM bl_companies WHERE phone_verified IS NOT NULL AND status<>'suspended')")).n},{id:REGISTERED_GROUP,name:'Зарегистрированные · SMS подтверждён',system:true,skip_documents:false,total:(await q.one("SELECT count(*) n FROM bl_companies WHERE phone_verified IS NOT NULL AND status<>'suspended'")).n},...await q.all('SELECT g.*,(SELECT count(*) FROM bl_sms_group_members m WHERE m.group_id=g.id) total FROM bl_sms_groups g WHERE archived=? ORDER BY name,id',url.searchParams.get('archived')==='1'?1:0)];
 if(route==='/group'&&method==='GET')return {rows:await groupMembers(q,url.searchParams.get('id'))};
 if(route==='/groups'&&method==='POST'){
  await rate('sms-group',100);if(typeof body.id!=='string'||!/^[a-f0-9-]{36}$/i.test(body.id))fail('Неверная группа');
  const prior=await q.one('SELECT * FROM bl_sms_groups WHERE id=?',body.id),label=name(body.name);
  if(body.skipDocuments!==undefined&&typeof body.skipDocuments!=='boolean')fail('Неверный формат настройки');
  if(body.archived!==undefined&&typeof body.archived!=='boolean')fail('Неверный формат настройки');
  if(prior&&body.create&&prior.name!==label)fail('Идентификатор группы уже использован',409);
  await q.run('INSERT INTO bl_sms_groups (id,name,skip_documents,archived,creator,created) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,skip_documents=excluded.skip_documents,archived=excluded.archived',body.id,label,body.skipDocuments===undefined?(prior?.skip_documents??1):body.skipDocuments?1:0,body.archived===undefined?(prior?.archived??0):body.archived?1:0,user.id,new Date().toISOString());return {id:body.id};
 }
 if(route==='/group/contact'&&method==='POST'){
  const phone=invitationPhone(body.phone);if(!phone)fail('Укажите корректный телефон');if(typeof body.name!=='string'||body.name.trim().length>150)fail('Укажите имя контакта');
  if(!await q.one('SELECT id FROM bl_sms_groups WHERE id=? AND archived=0',body.id||''))fail('Группа не найдена',404);
  const result=await q.run('UPDATE bl_sms_group_members SET name=? WHERE group_id=? AND phone=?',body.name.trim(),body.id,phone);if(!result.meta.changes)fail('Контакт не найден',404);return {ok:true};
 }
 if(route==='/group/members'&&method==='POST'){
  if([REGISTERED_GROUP,ALL_GROUP].includes(body.id))fail('Системная группа обновляется автоматически');
  if(!await q.one('SELECT id FROM bl_sms_groups WHERE id=? AND archived=0',body.id||''))fail('Группа не найдена',404);
  if(!Array.isArray(body.items)||body.items.length<1||body.items.length>500)fail('Выберите от 1 до 500 контактов');
  await rate('sms-group-members',100);const seen=new Set(),rows=[];
  for(const item of body.items){const phone=invitationPhone(item?.phone);if(!phone)fail('Укажите корректный телефон');if(seen.has(phone))continue;seen.add(phone);rows.push({phone,name:typeof item.name==='string'?item.name.trim().slice(0,150):''})}
  if(body.remove===true){await q.run('DELETE FROM bl_sms_group_members WHERE group_id=? AND phone IN (SELECT json_extract(value,\'$.phone\') FROM json_each(?))',body.id,JSON.stringify(rows));return {ok:true}}
  const data=JSON.stringify(rows),eligible="NOT EXISTS(SELECT 1 FROM bl_sms_group_members m WHERE m.phone=json_extract(j.value,'$.phone')) AND NOT EXISTS(SELECT 1 FROM bl_companies c WHERE '+'||c.phone=json_extract(j.value,'$.phone') AND c.phone_verified IS NOT NULL)";
  const capacity=await q.one("SELECT (SELECT count(*) FROM bl_sms_group_members WHERE group_id=?)+(SELECT count(*) FROM json_each(?) j WHERE "+eligible+") n",body.id,data);if(capacity.n>5000)fail('В группе допускается не более 5000 контактов');
  const before=(await q.one('SELECT count(*) n FROM bl_sms_group_members WHERE group_id=?',body.id)).n;
  await q.run("INSERT INTO bl_sms_group_members (group_id,phone,name,created) SELECT ?,json_extract(j.value,'$.phone'),json_extract(j.value,'$.name'),? FROM json_each(?) j WHERE "+eligible+" AND (SELECT count(*) FROM bl_sms_group_members WHERE group_id=?)<5000 ON CONFLICT(group_id,phone) DO NOTHING",body.id,new Date().toISOString(),data,body.id);
  const total=(await q.one('SELECT count(*) n FROM bl_sms_group_members WHERE group_id=?',body.id)).n;return {ok:true,total,added:total-before,excluded:body.items.length-(total-before)};
 }
 fail('Раздел не найден',404);
}
