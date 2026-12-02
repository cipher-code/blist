'use client';
import {AdminPinSettings,CompanyDeletion} from './admin-security';
import {VerifiedPhone} from './verified-phone';
import {CompanyMerits} from './company-merits';
import {ParticipantBadge} from './participant-badge';
import {AdminWorkers} from './admin-workers';

import {useEffect,useState} from 'react';
import {useI18n} from './i18n';
type Row=Record<string,any>;

function exportCsv(name:string,rows:Row[]){
 const keys=Object.keys(rows[0]||{});
 const cell=(value:any)=>{
  const text=String(value??'');
  return '"'+(/^[=+@\-\t\r\n]/.test(text)?"'"+text:text).replace(/"/g,'""')+'"';
 };
 const csv='\uFEFF'+[keys,...rows.map(row=>keys.map(key=>row[key]))].map(row=>row.map(cell).join(',')).join('\r\n');
 const link=document.createElement('a'),url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
 link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export function AdminPanel({request,onRefresh}:{request:(path:string,body?:any)=>Promise<any>,onRefresh:()=>Promise<any>}){
 const {t}=useI18n();
 const [tab,setTab]=useState('dashboard'),[query,setQuery]=useState(''),[status,setStatus]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState('');
 const [rows,setRows]=useState<Row[]>([]),[overview,setOverview]=useState<Row>({}),[settings,setSettings]=useState<Row>({});
 const [selected,setSelected]=useState<Set<string>>(new Set()),[editor,setEditor]=useState<Row|null>(null),[history,setHistory]=useState<Row|null>(null);
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [announcementId,setAnnouncementId]=useState(()=>crypto.randomUUID()),[preview,setPreview]=useState<Row|null>(null);
 useEffect(()=>{if(editor)document.getElementById('admin-editor')?.scrollIntoView({behavior:'smooth',block:'start'})},[editor]);
 const params=new URLSearchParams({q:query,status,from,to}).toString();
 useEffect(()=>{if(tab==='companies'){setSelected(new Set());setEditor(null)}},[tab,params]);
 const load=async()=>{
  if(tab==='workers')return;
  if(tab==='dashboard')setOverview(await request('admin/dashboard'));
  else if(tab==='settings')setSettings(await request('admin/settings'));
  else setRows(await request('admin/'+tab+'?'+params));
 };
 useEffect(()=>{
  if(tab==='workers')return;
  let current=true;
  setLoading(true);
  const timer=setTimeout(async()=>{
   setLoading(true);
   try{
    const result=await request('admin/'+tab+(tab==='dashboard'||tab==='settings'?'':'?'+params));
    if(!current)return;
    if(tab==='dashboard')setOverview(result);else if(tab==='settings')setSettings(result);else {setRows(result);if(tab==='companies')setSelected(new Set())}
    setError('');
   }catch(e:any){if(current)setError(e.message)}finally{if(current)setLoading(false)}
  },250);
  return()=>{current=false;clearTimeout(timer)};
 },[tab,params]);
 const act=async(fn:()=>Promise<any>)=>{
  setBusy(true);setError('');setMessage('');
  try{await fn();await load();await onRefresh();setMessage(t('Сохранено'))}
  catch(e:any){setError(e.message)}finally{setBusy(false)}
 };
 const submit=(event:React.FormEvent<HTMLFormElement>,fn:(data:Row)=>Promise<any>)=>{
  event.preventDefault();const form=event.currentTarget;
  act(()=>fn(Object.fromEntries(new FormData(form))));
 };
 const button=(label:string,fn:()=>void)=><button type="button" className="button small" disabled={busy||loading} onClick={fn}>{t(label)}</button>;
 const field=(label:string,name:string,value:any='',type='text',required=true)=><label className="field">{t(label)}<input name={name} type={type} defaultValue={value} required={required}/></label>;
 const filters=['companies','entries','audit','acquaintances'].includes(tab);
 const selectableCompanies=tab==='companies'?rows.filter(row=>row.status==='active').slice(0,100):[];
 return <div className="admin-panel">
  <nav className="admin-tabs compact-admin-tools" aria-label={t('Инструменты администратора')}>
   {[['dashboard','Обзор'],['workers','Работники']].map(([key,label])=><button className={'button '+(tab===key?'dark':'')} key={key} onClick={()=>{setTab(key);setStatus('');setQuery('');setSelected(new Set());setEditor(null);setHistory(null);setError('')}}>{t(label)}</button>)}
   <select aria-label={t('Другие инструменты')} value={['dashboard','workers'].includes(tab)?'':tab} onChange={e=>{if(!e.target.value)return;setTab(e.target.value);setStatus('');setQuery('');setSelected(new Set());setEditor(null);setHistory(null);setError('')}}><option value="">{t('Другие инструменты')}</option>{[['companies','Управление компаниями'],['entries','Записи'],['duplicates','Возможные дубли'],['acquaintances','Подтверждения'],['audit','Журнал действий'],['settings','Настройки и объявления']].map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}</select>
  </nav>
  {tab==='workers'&&<AdminWorkers request={request} onRefresh={onRefresh}/>}
  {error&&<p className="error" role="alert">{t(error)}</p>}{message&&<p role="status">{message}</p>}
  {filters&&<div className="toolbar">
   <label className="search-box"><input type="search" aria-label={t('Поиск в админке')} placeholder={t('Поиск в админке')} value={query} onChange={e=>setQuery(e.target.value)}/></label>
   {['companies','entries'].includes(tab)&&<select aria-label={t('Статус')} value={status} onChange={e=>setStatus(e.target.value)}>
    <option value="">{t('Все статусы')}</option>
    {(tab==='companies'?[['active','Проверена'],['pending','На проверке'],['suspended','Доступ приостановлен'],['rejected','Отклонено'],['deleted','Корзина компаний']]:[['approved','Опубликовано'],['hidden','Скрыто'],['pending','На проверке'],['rejected','Отклонено']]).map(([key,label])=><option value={key} key={key}>{t(label)}</option>)}
   </select>}
   {tab==='audit'&&<><label>{t('С даты')}<input aria-label={t('С даты')} type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>{t('По дату')}<input aria-label={t('По дату')} type="date" value={to} onChange={e=>setTo(e.target.value)}/></label></>}
   {['audit','companies'].includes(tab)&&button('Экспорт CSV',()=>exportCsv('blist-'+tab+'.csv',rows.map(row=>tab==='companies'?{name:row.name,registration:row.registration,email:row.email,phone:row.phone,status:row.status,entries:row.entries}:row)))}
  </div>}
  {loading&&<p role="status">{t('Загрузка…')}</p>}
  {tab==='dashboard'&&<>
   <div className="header-index"><span>{t('Активные срочные запросы')} <strong>{overview.urgent||0}</strong></span><span>{t('Подтверждения знакомства')} <strong>{overview.confirmations||0}</strong></span></div>
   <div className="admin-overview">
    {[['companies','Компании'],['entries','Записи']].map(([key,label])=><section className="verification-step" key={key}><h2>{t(label)}</h2>{overview[key]?.map((row:Row)=><p key={row.status}>{t(({active:'Проверена',pending:'На проверке',suspended:'Доступ приостановлен',approved:'Опубликовано',rejected:'Отклонено',hidden:'Скрыто'} as Row)[row.status]||row.status)} <strong>{row.total}</strong></p>)}</section>)}
   </div><h2>{t('Публикации за 30 дней')}</h2>
   <div className="simple-list">{overview.recent?.map((row:Row)=><div className="list-row" key={row.day}><time dir="ltr">{row.day}</time><strong>{row.total}</strong></div>)}</div>
  </>}
  {tab==='companies'&&<><div className="verification-step"><label className="checkbox-line"><input type="checkbox" disabled={busy||loading||!selectableCompanies.length} checked={!!selectableCompanies.length&&selectableCompanies.every(row=>selected.has(row.id))} onChange={e=>{setSelected(e.target.checked?new Set(selectableCompanies.map(row=>row.id)):new Set());setEditor(null)}}/>{t('Выбрать найденные проверенные компании (до 100)')}</label><p>{t('Выбрано:')} {selected.size}</p><p className="form-note">{t('Блокируются только проверенные компании. Восстановить доступ можно отдельно в карточке компании.')}</p><button type="button" className="button dark" disabled={busy||loading||!selected.size} onClick={()=>setEditor({type:'company-block',companies:rows.filter(row=>selected.has(row.id)).map(row=>({id:row.id,name:row.name,registration:row.registration}))})}>{t('Заблокировать выбранные компании')}</button></div><div className="simple-list">{rows.map(row=><article className="admin-item" key={row.id}>
   <label className="checkbox-line"><input type="checkbox" aria-label={t('Выбрать компанию')+' '+row.name} checked={selected.has(row.id)} disabled={busy||loading||row.status!=='active'||(!selected.has(row.id)&&selected.size>=100)} onChange={e=>{setSelected(current=>{const next=new Set(current);e.target.checked?next.add(row.id):next.delete(row.id);return next});setEditor(null)}}/><strong>{row.name}</strong>{!!row.participant&&<ParticipantBadge tier={row.tier}/>}</label><p>{row.registration} · <bdi>{row.email}</bdi> · <VerifiedPhone phone={row.phone} verified={row.phone_verified}/></p><CompanyMerits company={row}/><p>{t('Записей')} {row.entries} · {t('Лимит публикаций в день')} {row.entry_limit}</p>
   <p>{t(row.deleted_at?'Компания удалена':row.status==='suspended'?'Доступ заблокирован':row.status==='active'?'Доступ открыт':'На проверке')}</p>
   <div className="admin-actions">{!row.deleted_at&&<>
    {['active','suspended'].includes(row.status)&&button(row.status==='active'?'Заблокировать доступ':'Восстановить доступ',()=>{if(window.confirm(t(row.status==='active'?'Заблокировать доступ компании?':'Восстановить доступ компании?')+' '+row.name))act(()=>request('moderation/companies',{id:row.id,status:row.status==='active'?'suspended':'active',documentChecked:true}))})}
    {button('Сбросить PIN',()=>{if(window.confirm(t('Сбросить PIN компании? Потребуется задать новый PIN.')+' '+row.name))act(()=>request('admin/company-pin-reset',{id:row.id}))})}

    {button('Реквизиты',()=>setEditor({...row,type:'details'}))}{button('Внутренняя заметка',()=>setEditor({...row,type:'note'}))}{button('Лимит публикаций',()=>setEditor({...row,type:'quota'}))}
    {button('История компании',()=>act(async()=>setHistory(await request('admin/company?id='+encodeURIComponent(row.id)))))}
    {row.status==='pending'&&button('Новая ссылка проверки',()=>setEditor({...row,type:'verification'}))}
   </>}{button(row.deleted_at?'Восстановить компанию':'Удалить компанию',()=>setEditor({...row,type:'company-delete'}))}</div>
  </article>)}</div></>}
  {tab==='entries'&&<>
   <div className="toolbar">{button('Закрыть выбранные срочные запросы',()=>setEditor({type:'bulk-urgent'}))}<span>{t('Выбрано:')} {selected.size}</span></div>
   <div className="simple-list">{rows.map(row=><article className="admin-item" key={row.id}>
    <label className="checkbox-line"><input type="checkbox" aria-label={t('Выбрать')+' '+row.title} checked={selected.has(row.id)} onChange={e=>setSelected(current=>{const next=new Set(current);e.target.checked?next.add(row.id):next.delete(row.id);return next})}/><strong>{row.title}</strong></label>
    <p>{row.name} · {row.company_name} · {t(row.status==='hidden'?'Скрыто':row.status==='approved'?'Опубликовано':'На проверке')}</p>
    <div className="admin-actions">{button('Исправить запись',()=>setEditor({...row,type:'entry-edit'}))}
     {row.status==='approved'&&button('Скрыть запись',()=>setEditor({...row,type:'hide'}))}
     {row.status==='hidden'&&button('Восстановить запись',()=>setEditor({...row,type:'restore'}))}
    </div>
   </article>)}</div>
  </>}
  {tab==='duplicates'&&<><p>{t('Сверьте карточки вручную. Совпадение телефона или имени не объединяет людей автоматически.')}</p>
   <div className="simple-list">{rows.map(row=><article className="admin-item" key={row.first_id+row.second_id}><h3>{row.first_name} / {row.second_name}</h3><p><bdi>{row.first_birthday} · +{row.first_phone}</bdi></p><p><bdi>{row.second_birthday} · +{row.second_phone}</bdi></p><p className="form-note">{row.first_id}<br/>{row.second_id}</p></article>)}</div>
  </>}
  {tab==='acquaintances'&&<div className="simple-list">{rows.map(row=><article className="admin-item" key={row.worker+row.company}><h3>{row.worker_name}</h3><p>{row.company_name}</p>{button('Снять подтверждение',()=>setEditor({...row,type:'acquaintance'}))}</article>)}</div>}
  {tab==='audit'&&<div className="simple-list">{rows.map((row,index)=><article className="admin-item" key={row.created+index}><p>{row.company_name} · <time dir="ltr">{row.created}</time></p><strong>{row.action}</strong><p className="form-note">{row.target}</p></article>)}</div>}
  {filters&&!loading&&!rows.length&&<p>{t('Совпадений нет')}</p>}
  {history&&<section className="verification-step"><h2>{history.company.name}</h2><h3>{t('История компании')}</h3>{history.activity.map((row:Row,index:number)=><p key={index}><bdi>{row.created}</bdi> · {row.action}</p>)}<h3>{t('Записи')}</h3>{history.entries.map((row:Row)=><p key={row.id}>{row.title} · {row.status}</p>)}{button('Закрыть',()=>setHistory(null))}</section>}
  {editor&&<section id="admin-editor" className="verification-step admin-editor" aria-label={t('Редактирование')}>
   <h2>{editor.name||editor.title||editor.worker_name||t('Действие администратора')}</h2>
   {editor.type==='company-delete'?<CompanyDeletion key={editor.id} request={request} company={editor} restore={!!editor.deleted_at} onDone={async()=>{setEditor(null);await load();await onRefresh();setMessage(t('Сохранено'))}}/>:editor.type==='company-block'?<form onSubmit={e=>submit(e,async data=>{await request('admin/companies/block',{ids:editor.companies.map((row:Row)=>row.id),reason:data.reason});setSelected(new Set());setEditor(null)})}><h3>{t('Заблокировать выбранные компании')} · {editor.companies.length}</h3><p>{t('Выбранные компании потеряют доступ к базе и публикации записей. История сохранится.')}</p><ul>{editor.companies.map((row:Row)=><li key={row.id}>{row.name} · {row.registration}</li>)}</ul><label className="field">{t('Причина блокировки — необязательно')}<textarea name="reason" rows={3} maxLength={2000}/></label><button className="button dark" disabled={busy||loading}>{t('Подтвердить блокировку')}</button></form>:['details','note','quota','entry-edit'].includes(editor.type)?<form key={editor.id+editor.type} onSubmit={e=>submit(e,async data=>{
    await request(editor.type==='entry-edit'?'admin/entry':'admin/company',{...data,id:editor.id,action:editor.type==='entry-edit'?'edit':editor.type});
    setEditor(null);
   })}>
    {editor.type==='details'&&<>{field('Название компании','name',editor.name)}{field('Номер компании','registration',editor.registration)}{field('Телефон','phone',editor.phone,'tel')}</>}
    {editor.type==='note'&&<label className="field">{t('Внутренняя заметка')}<textarea name="note" defaultValue={editor.note} maxLength={4000} rows={4}/></label>}
    {editor.type==='quota'&&field('Лимит публикаций в день','limit',editor.entry_limit,'number')}
    {editor.type==='entry-edit'&&<>{field('Причина записи / название случая','title',editor.title)}{field('Дата случая','date',editor.event_date,'date')}<label className="field">{t('Описание случая')}<textarea name="description" defaultValue={editor.description} required minLength={20} maxLength={6000} rows={5}/></label></>}
    <button className="button dark" disabled={busy}>{t('Сохранить')}</button>
   </form>:<>
    <p>{t(({verification:'Предыдущая ссылка проверки перестанет работать. Компания получит новую ссылку в кабинете.',hide:'Запись будет скрыта от других компаний. История сохранится.',restore:'Запись снова станет видна проверенным компаниям.',acquaintance:'Подтверждение этой компании будет снято.', 'bulk-urgent':'Срочные запросы выбранных записей будут закрыты.'} as Row)[editor.type])}</p>
    {button('Подтвердить действие',()=>act(async()=>{
     if(editor.type==='verification')await request('admin/company',{id:editor.id,action:'verification'});
     else if(editor.type==='acquaintance')await request('admin/acquaintances',{worker:editor.worker,company:editor.company});
     else if(editor.type==='bulk-urgent'){await request('admin/close-urgent',{ids:[...selected]});setSelected(new Set())}
     else await request('admin/entry',{id:editor.id,action:editor.type});
     setEditor(null);
    }))}
   </>}
   {button('Отмена',()=>setEditor(null))}
  </section>}
  {tab==='settings'&&<div className="admin-overview"><AdminPinSettings request={request}/>
   <section className="verification-step"><h2>{t('Баннер сервиса')}</h2>
    <form key={settings.public_banner||'empty'} onSubmit={e=>submit(e,async data=>request('admin/settings',{key:'public_banner',value:data.banner}))}>
     <label className="field">{t('Текст баннера')}<textarea name="banner" defaultValue={settings.public_banner||''} maxLength={500} rows={3}/></label>
     <button className="button" disabled={busy}>{t('Сохранить баннер')}</button><p className="form-note">{t('Пустой текст убирает баннер.')}</p>
    </form>
   </section>
   <section className="verification-step"><h2>{t('Пауза публикаций')}</h2><p>{t(settings.publication_paused==='1'?'Публикации приостановлены':'Публикации открыты')}</p>
    {button(settings.publication_paused==='1'?'Возобновить публикации':'Приостановить публикации',()=>act(()=>request('admin/settings',{key:'publication_paused',value:settings.publication_paused!=='1'})))}
   </section>
   <section className="verification-step"><h2>{t('Объявление компаниям')}</h2>
    <form onSubmit={event=>{event.preventDefault();setPreview(Object.fromEntries(new FormData(event.currentTarget)))}}>
     {field('Заголовок','title')}<label className="field">{t('Текст объявления')}<textarea name="message" required maxLength={3000} rows={4}/></label>
     <button className="button" disabled={busy}>{t('Предпросмотр')}</button>
    </form>
    {preview&&<div className="verification-step"><h3>{preview.title}</h3><p className="preserve">{preview.message}</p><p>{t('Уведомление получат все активные компании в кабинете.')}</p>
     {button('Отправить объявление',()=>act(async()=>{await request('admin/announcement',{...preview,requestId:announcementId});setPreview(null);setAnnouncementId(crypto.randomUUID())}))}
     {button('Отмена',()=>setPreview(null))}
    </div>}
   </section>
  </div>}
 </div>;
}
