'use client';
import {useEffect,useMemo,useState,type RefObject} from 'react';
import {Building2,Check,ChevronDown,Copy,FileText,Flame,Paperclip,Plus,Search,X} from 'lucide-react';
import {useI18n} from './i18n';
import {PhotoViewer} from './photo-viewer';
import {TimeRemaining} from './time-remaining';
import {displayPhone} from '../lib/display-format.mjs';
import {EvidenceInput} from './evidence-input';

type R=Record<string,any>;
type Props={worker:R;dialogRef:RefObject<HTMLDialogElement|null>;admin:boolean;companyActive:boolean;busy:boolean;error:string;date:(value:string)=>string;onClose:()=>void;onAdd:()=>void;onAddUrgent:()=>void;onEdit:()=>void;onKnown:()=>void;onResolveUrgent:(entry:R)=>void;onSettlement:(entry:R)=>void;onSettlementReview:(entry:R)=>void;onReview:(entry:R)=>void;onUpload:(entry:R,file:File)=>void};
function Description({text}:{text:string}){
 const {t}=useI18n(),[expanded,setExpanded]=useState(false);
 return <><p className={'preserve worker-description '+(!expanded&&text.length>650?'is-collapsed':'')}>{text}</p>{text.length>650&&<button className="text-button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{t(expanded?'Свернуть описание':'Читать полностью')}</button>}</>;
}
export function WorkerCard(p:Props){
 const {t}=useI18n(),{worker:w,date}=p,[filter,setFilter]=useState('all'),[query,setQuery]=useState(''),[copied,setCopied]=useState(false),[copyError,setCopyError]=useState(false),[photo,setPhoto]=useState<R|null>(null);
 useEffect(()=>{setFilter('all');setQuery('');setCopied(false);setCopyError(false);setPhoto(null)},[w.id]);
 useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),2500);return()=>clearTimeout(timer)},[copied]);
 const entries=useMemo(()=>[...w.entries].sort((a:R,b:R)=>b.event_date.localeCompare(a.event_date)||(b.created||'').localeCompare(a.created||'')),[w.entries]);
 const settled=(e:R)=>e.settlement?.status==='accepted'||e.status==='settled';
 const urgent=entries.filter((e:R)=>e.urgent&&!settled(e));
 const visible=entries.filter((e:R)=>(filter==='all'||filter==='open'&&!settled(e)||filter==='settled'&&settled(e)||filter==='urgent'&&e.urgent&&!settled(e))&&(!query||[e.title,e.description,e.company_name].join(' ').toLocaleLowerCase().includes(query.toLocaleLowerCase())));
 const statusLabels:R={approved:'Опубликовано',settled:'Урегулировано',pending:'На проверке',rejected:'Отклонено',hidden:'Скрыто'};
 return <dialog className="sheet worker-sheet" ref={p.dialogRef} aria-labelledby="worker-title" onClose={p.onClose}>
  <div className="dialog-head worker-head"><div><div className="section-kicker">{t('КАРТОЧКА РАБОТНИКА')}</div><h2 id="worker-title">{w.name}</h2>{w.entries?.some((e:R)=>e.urgent)&&<span className="urgent-worker-badge">{t('Срочный розыск')}</span>}</div><button className="icon-button" aria-label={t('Закрыть карточку')} onClick={p.onClose}><X/></button></div>
  <div className="dialog-body worker-body">
   {p.error&&<div className="error" role="alert">{p.error}</div>}
   <section className="worker-overview" aria-label={t('Основные данные')}>
    <div className="worker-current"><span className={urgent.length?'urgent-worker-badge':'record-state'}>{t(urgent.length?'Срочный розыск':entries.length&&entries.every(settled)?'Урегулировано':'Есть открытые случаи')}</span><small>{t('Обновлено:')} {date(entries.map((e:R)=>e.last_activity||e.approved||e.created).sort().at(-1))}</small></div><dl className="worker-facts"><div><dt>{t('Дата рождения')}</dt><dd>{date(w.birthday)}</dd></div><div><dt>{t('Телефон')}</dt><dd className="worker-phone"><a href={'tel:+'+w.phone} dir="ltr">{displayPhone(w.phone)}</a><button className={'icon-button '+(copied?'copied':'')} aria-label={t(copied?'Телефон скопирован':'Скопировать телефон')} onClick={async()=>{try{await navigator.clipboard.writeText('+'+w.phone);setCopied(true);setCopyError(false)}catch{setCopyError(true)}}}>{copied?<Check/>:<Copy/>}</button></dd></div></dl>
    {copied&&<p className="worker-copy-status" role="status">{t('Телефон скопирован')}</p>}
    {copyError&&<p className="form-note" role="status">{t('Не удалось скопировать. Выделите номер телефона вручную.')}</p>}
    {w.materials?.[0]&&<button className="worker-photo-preview" aria-label={t('Увеличить фото')} onClick={()=>setPhoto(w.materials[0])}><img src={'/api/materials/'+w.materials[0].id} alt={t('Фото работника')}/></button>}<div className="worker-summary"><span><FileText/>{t('Записей:')} <strong>{entries.length}</strong></span><span><Building2/>{t('Компаний:')} <strong>{new Set(entries.map((e:R)=>e.company)).size}</strong></span>{entries.some(settled)&&<span className="resolved"><Check/>{t('Урегулировано:')} <strong>{entries.filter(settled).length}</strong></span>}</div>
    <div className="worker-primary-actions"><button className="button dark" disabled={p.busy} onClick={p.onAdd}><Plus/>{t('Добавить запись')}</button>{!urgent.length&&<button className="button" disabled={p.busy} onClick={p.onAddUrgent}><Flame/>{t('Объявить срочный розыск')}</button>}{p.admin&&<button className="button" disabled={p.busy} onClick={p.onEdit}>{t('Исправить данные')}</button>}</div>
   </section>
   {urgent.length>0&&<button className="worker-urgent-strip" onClick={()=>{setFilter('urgent');setQuery('');document.getElementById('worker-history-title')?.scrollIntoView({behavior:'smooth',block:'start'})}}><Flame/><span>{t('Срочные запросы')} <strong>{urgent.length}</strong></span><span>{t('Показать запросы')}</span></button>}
   <section className="worker-acquaintances" aria-label={t('Подтверждения знакомства')}>
    <div><h3>{t('Знакомство с человеком')} <span>{w.acquaintances?.length||0}</span></h3></div>
    {p.companyActive&&<button className={'button small '+(w.knownByMe?'is-known':'')} aria-pressed={!!w.knownByMe} disabled={p.busy} onClick={p.onKnown}>{w.knownByMe&&<Check/>}{t(w.knownByMe?'Отозвать подтверждение':'Знаком с человеком')}</button>}
    <details className="worker-known-list"><summary>{t('О подтверждениях и компаниях')}<ChevronDown/></summary><p className="form-note">{t('Подтверждение означает знакомство с человеком и само по себе не подтверждает описанный случай.')}</p>{!!w.acquaintances?.length&&<ul>{w.acquaintances.map((item:R)=><li key={item.company}>{item.name}</li>)}</ul>}</details>
   </section>
   <section className="worker-history" aria-labelledby="worker-history-title">
    <div className="worker-history-heading"><h3 id="worker-history-title">{t('История случаев')}</h3><span>{t('Сначала новые случаи')}</span></div>
    <div className="worker-history-tools"><div className="worker-filters" role="group" aria-label={t('Фильтр записей')}>{[['all','Все записи'],['open','Открытые случаи'],['settled','Урегулировано'],...(urgent.length?[['urgent','Срочные запросы']]:[])].map(([key,label])=><button key={key} className={filter===key?'active':''} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{t(label)}</button>)}</div>{entries.length>3&&<label className="worker-history-search"><Search/><input type="search" aria-label={t('Поиск по записям')} placeholder={t('Компания или текст случая')} value={query} onChange={e=>setQuery(e.target.value)}/></label>}</div>
    {!visible.length&&<div className="empty worker-empty"><h3>{t('Подходящих записей нет')}</h3><button className="text-button" onClick={()=>{setFilter('all');setQuery('')}}>{t('Показать все записи')}</button></div>}
    {visible.map((entry:R)=>{const files=(w.materials||[]).filter((file:R)=>file.entry===entry.id),isSettled=settled(entry);return <article className={'case-entry worker-case '+(isSettled?'worker-case-settled':'')} key={entry.id}>
     <header className="worker-case-header"><div className="worker-case-company"><Building2/><strong>{entry.company_name}</strong></div><span className={'status '+(isSettled?'settled':entry.status==='approved'?'settled':entry.status)}>{t(statusLabels[isSettled?'settled':entry.status]||entry.status)}</span></header>
     <p className="worker-case-date">{t('Дата случая:')} <time dateTime={entry.event_date}>{date(entry.event_date)}</time></p><small className="case-published">{t('Опубликовано:')} {date(entry.approved||entry.created)}</small><h3>{entry.title}</h3><Description text={entry.description}/>
     {entry.urgent&&<div className="urgent-panel"><strong><Flame/>{t('Срочный розыск · запрос сведений')}</strong><p>{entry.urgent_reason}</p><small>{t('До')} {date(entry.urgent_until)}</small><TimeRemaining until={entry.urgent_until}/><div className="worker-case-actions"><button className="button small" disabled={p.busy} onClick={p.onAdd}>{t('Добавить сведения')}</button>{entry.canEdit&&<button className="text-button" disabled={p.busy} onClick={()=>p.onResolveUrgent(entry)}>{t('Закрыть срочный запрос')}</button>}</div></div>}
     {entry.urgentRequested&&!entry.urgent&&entry.status==='pending'&&<p className="missing">{t('Срочный запрос ожидает решения администратора.')}</p>}
     {entry.settlement&&<div className="case-decision worker-resolution">{entry.settlement.status==='accepted'&&<strong><Check/>{t('Отметка об урегулировании от')}{date(entry.settlement.reviewed)}</strong>}{entry.settlement.status==='pending'&&<p>{t('Запрос на урегулирование на проверке.')}</p>}{entry.settlement.status==='rejected'&&<p>{t('Запрос на урегулирование отклонён.')}</p>}{entry.settlement.message&&<p className="preserve">{entry.settlement.message}</p>}{entry.settlement.comment&&<p className="preserve">{entry.settlement.comment}</p>}{p.admin&&entry.settlement.status==='pending'&&<button className="button small" disabled={p.busy} onClick={()=>p.onSettlementReview(entry)}>{t('Рассмотреть запрос')}</button>}</div>}
     {entry.moderation_reason&&<div className="case-decision"><strong>{t('Решение администратора')}</strong><p>{entry.moderation_reason}</p></div>}
     {(files.length>0||entry.canEdit&&['pending','approved'].includes(entry.status))&&<details className="worker-materials"><summary><Paperclip/>{t('Фото работника')} <span>{files.length}</span><ChevronDown/></summary><div className="case-files">{files.map((file:R)=><button type="button" key={file.id} className="worker-file" onClick={()=>setPhoto(file)}><FileText/><span>{file.name}</span><small>{Math.max(1,Math.round(file.size/1024))} KB</small></button>)}</div>{entry.canEdit&&['pending','approved'].includes(entry.status)&&<EvidenceInput key={entry.id+':'+w.photoCount} photoAllowed={!w.photoCount} onReady={file=>p.onUpload(entry,file)}/>}</details>}
     <footer className="worker-case-actions">{entry.canEdit&&entry.status==='approved'&&!['pending','accepted'].includes(entry.settlement?.status)&&<button className="button small" disabled={p.busy} onClick={()=>p.onSettlement(entry)}><Check/>{t('Отметить урегулирование')}</button>}{p.admin&&entry.status==='pending'&&<button className="button dark small" disabled={p.busy} onClick={()=>p.onReview(entry)}>{t('Принять решение')}</button>}</footer>
    </article>})}
   </section>
  </div>{photo&&<PhotoViewer id={photo.id} name={w.name} onClose={()=>setPhoto(null)}/>}
 </dialog>;
}
