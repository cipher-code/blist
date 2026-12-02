'use client';
import {displayDate} from '../lib/display-format.mjs';
import {EntryForm} from './entry-form';
import {MyRecords} from './my-records';
import {VerifiedPhone} from './verified-phone';
import {CompanyMerits} from './company-merits';
import {CompanyProfile} from './company-profile';
import {ParticipantBadge} from './participant-badge';
import {NotificationFeed} from './notification-feed';
import {UrgentSearch} from './urgent-search';
import {WorkerSearch} from './worker-search';
import {GoogleContacts} from './google-contacts';
import {TutorialVideo} from './tutorial-video';
import {EmailLogin} from './email-login';
import {CompanySecurity,ActionPin,SetupPinModal} from './company-security';

import {useI18n} from './i18n';
import {useEffect,useRef,useState} from 'react';
import {Search,Plus,X,Menu,Bell,BookUser,Users,FileText,Building2,Inbox,LogOut,Upload,Phone,Mail,Clock,MessageSquare,Paperclip,Check,LoaderCircle,AlertCircle,Download,ContactRound,Flame} from 'lucide-react';
import {parseContactFile,phoneContacts} from '../lib/contact-import.mjs';
import {TERMS_VERSION} from '../lib/user-agreement.mjs';
import {publicationRules} from '../lib/publication-rules.mjs';
import {AdminPanel} from './admin-panel';
import {PhoneVerification} from './phone-verification';
import {SimBridgeAdmin} from './simbridge-admin';
import {EvidenceInput} from './evidence-input';
import {WorkerCard} from './worker-card';
import {LegalLinks} from './legal-page';
type R=Record<string,any>;
const titles:R={sms:'Рассылки и группы',admin:'Управление',registry:'Чёрный список',urgent:'Срочный розыск',entries:'Мои записи',contacts:'Мои контакты',notifications:'Уведомления',companies:'Проверка компаний',moderation:'Модерация записей',settings:'Профиль компании',digests:'Ежедневная рассылка',tutorial:'Обучение'};
const statuses:R={hidden:'Скрыто',pending:'На проверке',approved:'Опубликовано',settled:'Урегулировано',rejected:'Отклонено',active:'Проверена',suspended:'Доступ приостановлен',sent:'Отправлено',sending:'Отправляется',failed:'Ошибка',uncertain:'Требует проверки'};

const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function Badge({status}:{status:string}){const {t}=useI18n();return <span className={'status '+(status==='approved'||status==='active'?'settled':status==='rejected'?'confirmed':status)}>{t(statuses[status]||status)}</span>}
function Empty({title,body,children}:{title:string,body?:string,children?:React.ReactNode}){const {t}=useI18n();return <div className="empty"><h3>{t(title)}</h3>{body&&<p>{t(body)}</p>}{children}</div>}
function Field({label,name,value,required=true,type='text',readOnly=false,placeholder=''}:{label:string,name:string,value?:string,required?:boolean,type?:string,readOnly?:boolean,placeholder?:string}){return <label className="field">{label}<input name={name} type={type} defaultValue={value} required={required} readOnly={readOnly} placeholder={placeholder}/></label>}
export default function App(){
 const {t,language}=useI18n();const date=(v:string)=>displayDate(v,language);
 const [session,setSession]=useState<R|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[toast,setToast]=useState(''),[tab,setTab]=useState('registry'),[menu,setMenu]=useState(false),[data,setData]=useState<R>({rows:[],entries:[],contacts:[],notifications:[],companies:[],moderation:[],digests:{runs:[],emails:[]},summary:{}}),[query,setQuery]=useState(''),[dob,setDob]=useState(''),[urgentOnly,setUrgentOnly]=useState(false),[page,setPage]=useState(1),[total,setTotal]=useState(0),[pages,setPages]=useState(1),[modal,setModal]=useState<R|null>(null),[worker,setWorker]=useState<R|null>(null),[urgent,setUrgent]=useState(false),[conflict,setConflict]=useState<R|null>(null),[importRows,setImportRows]=useState<R[]>([]),[selection,setSelection]=useState<Set<string>>(new Set()),[importSearch,setImportSearch]=useState(''),[importSource,setImportSource]=useState('csv'),[contactSearch,setContactSearch]=useState('');
 const [adminTool,setAdminTool]=useState('dashboard');
 const adminViews=['admin','companies','moderation','sms','digests'];
 const [googleReady,setGoogleReady]=useState(false);
 const [hasSmsInvite,setHasSmsInvite]=useState(false);
 useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')setMenu(false)};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc)},[]);
 const unsaved=useRef(false),scrollPositions=useRef<Record<string,number>>({});
 useEffect(()=>{const u=new URL(window.location.href),token=u.searchParams.get('invite');if(token&&/^(?:[a-f0-9]{64}|[A-Za-z0-9_-]{22})$/.test(token)){sessionStorage.setItem('blist-sms-invite',token);u.searchParams.delete('invite');window.history.replaceState(null,'',u.pathname+u.search+u.hash)}setHasSmsInvite(!!sessionStorage.getItem('blist-sms-invite'))},[]);
 useEffect(()=>{const warn=(e:BeforeUnloadEvent)=>{if(unsaved.current){e.preventDefault();e.returnValue=''}};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[]);
 const modalRef=useRef<HTMLDialogElement>(null),sheetRef=useRef<HTMLDialogElement>(null),uploadRef=useRef<HTMLInputElement>(null),sourceRef=useRef('csv');
 const pinResolver=useRef<((pin:string|null)=>void)|null>(null);
 const setupPinResolver=useRef<((pin:string|null)=>void)|null>(null),[settingPin,setSettingPin]=useState(false);
 const askSetupPin=()=>new Promise<string|null>(resolve=>{setupPinResolver.current=resolve;setSettingPin(true)});
 const finishSetupPin=(pin:string|null)=>{setSettingPin(false);const resolve=setupPinResolver.current;setupPinResolver.current=null;resolve?.(pin)};
 const [pinDigits,setPinDigits]=useState<number|null>(null);
 const askPin=(digits:number)=>new Promise<string|null>(resolve=>{pinResolver.current=resolve;setPinDigits(digits)});
 const finishPin=(value:string|null)=>{setPinDigits(null);const resolve=pinResolver.current;pinResolver.current=null;resolve?.(value)};
 useEffect(()=>()=>{pinResolver.current?.(null);setupPinResolver.current?.(null)},[]);
 const request=async(path:string,body?:any):Promise<any>=>{const res=await fetch('/api/'+path,body===undefined?{cache:'no-store'}:{method:'POST',headers:body instanceof FormData?{}:{'content-type':'application/json'},body:body instanceof FormData?body:JSON.stringify(body)});const result:any=await res.json();if(!res.ok&&result.pinSetupRequired&&body){const pin=await askSetupPin();if(pin===null)throw new Error(t('Подтверждение отменено'));return request(path,{...body,pin})}if(!res.ok&&result.actionPinRequired&&body&&!body.pin){const pin=await askPin(result.pinDigits===6?6:4);if(pin===null)throw new Error(t('Подтверждение отменено'));return request(path,{...body,pin})}if(!res.ok)throw Object.assign(new Error(result.error||'Не удалось выполнить запрос'),result);return result};
 useEffect(()=>{if(session?.user)request('language',{lang:language}).catch(()=>{})},[language,session?.user?.email]);
 const notify=(message:string)=>{setToast(message);setTimeout(()=>setToast(''),6000)};
 const attempt=async(fn:()=>Promise<any>)=>{setError('');setBusy(true);try{await fn()}catch(e:any){setError(t(e.message));if(e.existingWorker)setConflict(e.existingWorker)}finally{setBusy(false)}};
 const refresh=async()=>{const auth=await request('auth/status');setGoogleReady(auth.provider==='google');const s=await request('session');setSession(s);if(!s.user||(!s.admin&&s.company?.status!=='active'))return;const routes=['entries','contacts','notifications','summary',...(s.admin?['moderation/companies','moderation/telegram','moderation/entries','moderation/settlements','digests']:[])];const results=await Promise.allSettled(routes.map(p=>request(p)));const changes:R={};const failures:string[]=[];results.forEach((result,i)=>{const key=({'moderation/companies':'companies','moderation/telegram':'telegram','moderation/entries':'moderation','moderation/settlements':'settlements'} as R)[routes[i]]||routes[i];if(result.status==='fulfilled')changes[key]=result.value;else failures.push(result.reason.message)});setData(d=>({...d,...changes}));if(failures.length)setError([...new Set(failures)].join('. '))};
 useEffect(()=>{
  const authError=new URLSearchParams(window.location.search).get('auth_error');
  const params=new URLSearchParams(window.location.search);if(params.has('contacts')||params.has('contacts_error')){const sms=sessionStorage.getItem('blist-google-return')==='sms';sessionStorage.removeItem('blist-google-return');setTab(sms?'sms':'contacts');if(params.has('contacts_error'))setError('Не удалось подключить Google Контакты. Повторите подключение и разрешите чтение контактов.');window.history.replaceState({},'',window.location.pathname)}
  const authMessages:R={cancelled:'Вход отменён. Можно попробовать ещё раз.',expired:'Ссылка входа истекла. Нажмите «Войти через Google» ещё раз.',unavailable:'Вход через Google настраивается. Попробуйте позже.',failed:'Не удалось войти через Google. Повторите вход или обратитесь к администратору.'};
  if(authError)setError(authMessages[authError]||authMessages.failed);
  refresh().catch(e=>setError(e.message)).finally(()=>setLoading(false));
 },[]);

 useEffect(()=>{if(modal&&!modalRef.current?.open)modalRef.current?.showModal()},[modal]);
 useEffect(()=>{if(worker&&!sheetRef.current?.open)sheetRef.current?.showModal()},[worker]);

 useEffect(()=>{if(tab!=='contacts'||!session?.user||(!session.admin&&session.company?.status!=='active'))return;const timer=setTimeout(()=>request('contacts?q='+encodeURIComponent(contactSearch)).then(contacts=>setData(d=>({...d,contacts}))).catch(e=>setError(e.message)),250);return()=>clearTimeout(timer)},[contactSearch,tab,session?.user?.email]);
 useEffect(()=>{
  if(!session?.user||(!session.admin&&session.company?.status!=='active'))return;
  let stopped=false,active=false;
  const controller=new AbortController();
  const update=async()=>{
   if(active||document.visibilityState!=='visible')return;
   active=true;
   try{
    const res=await fetch('/api/notifications',{cache:'no-store',signal:controller.signal});
    if(res.status===401||res.status===403){if(!stopped)refresh().catch(()=>{});return}
    if(!res.ok)return;
    const notifications=await res.json();
    if(!stopped)setData(current=>({...current,notifications}));
   }catch{}finally{active=false}
  };
  const timer=setInterval(update,3000);
  window.addEventListener('focus',update);
  document.addEventListener('visibilitychange',update);
  update();
  return()=>{stopped=true;controller.abort();clearInterval(timer);window.removeEventListener('focus',update);document.removeEventListener('visibilitychange',update)};
 },[session?.user?.email,session?.admin,session?.company?.status]);
 const closeModal=()=>{if(busy)return;if(unsaved.current&&!window.confirm(t('Закрыть форму? Несохранённые изменения останутся только в черновике, если он доступен.')))return;unsaved.current=false;modalRef.current?.close();setModal(null);setConflict(null)};
 const openEntry=(profile?:R)=>{setConflict(null);setUrgent(false);setError('');setModal({type:'entry',profile:profile||null,requestId:crypto.randomUUID()})};
 const openWorker=async(id:string)=>attempt(async()=>setWorker(await request('workers/'+id)));
 const navigate=(view:string)=>{if(unsaved.current&&!window.confirm(t('Перейти без сохранения изменений?')))return;unsaved.current=false;scrollPositions.current[tab]=window.scrollY;setTab(view);setMenu(false);setError('');requestAnimationFrame(()=>window.scrollTo(0,scrollPositions.current[view]||0))};
 const submit=async(e:React.FormEvent<HTMLFormElement>,fn:(body:R,form:HTMLFormElement)=>Promise<void>)=>{e.preventDefault();const form=e.currentTarget;await attempt(()=>fn(Object.fromEntries(new FormData(form)),form))};
 const visibleContacts=(data.contacts||[]).filter((c:R)=>!contactSearch||`${c.name} ${c.phone}`.toLocaleLowerCase('ru').includes(contactSearch.toLocaleLowerCase('ru')));
 const visibleImports=importRows.filter(c=>`${c.originalName} ${c.name} ${c.phone}`.toLocaleLowerCase('ru').includes(importSearch.toLocaleLowerCase('ru')));
 const chooseFile=(source:string)=>{sourceRef.current=source;uploadRef.current?.click()};
 const readFile=async(file?:File)=>attempt(async()=>{if(!file)return;if(file.size>5*1024*1024)throw new Error(t('Выберите файл до 5 МБ'));const rows=parseContactFile(await file.text(),file.name);if(!rows.length)throw new Error(t('Контактов в файле не найдено'));setImportRows(rows);setSelection(new Set());setImportSearch('');setImportSource(sourceRef.current==='google-csv'?'google-csv':/\.vcf$|\.vcard$/i.test(file.name)?'vcard':'csv');setModal({type:'import'})});
 const pickPhone=async()=>attempt(async()=>{const n=navigator as any;if(!n.contacts?.select){setModal({type:'import-help'});return}const contacts=await n.contacts.select(['name','tel'],{multiple:true});if(contacts.length){setImportRows(phoneContacts(contacts));setSelection(new Set());setImportSearch('');setImportSource('phone');setModal({type:'import'})}});
 const importSelected=async()=>attempt(async()=>{const rows=importRows.filter(c=>selection.has(c.id));if(!rows.length)throw new Error(t('Выберите нужные контакты'));if(rows.length>1000)throw new Error(t('Импортируйте не более 1000 контактов за один раз'));let created=0,skipped=0;for(let i=0;i<rows.length;i+=200){const r=await request('contacts',{source:importSource,items:rows.slice(i,i+200).map(({name,phone,birthday,originalName})=>({name,phone,birthday,originalName}))});created+=r.created;skipped+=r.skipped}closeModal();setImportRows([]);setTab('contacts');await refresh();notify(`Сохранено контактов: ${created}. Уже были в кабинете: ${skipped}.`)});
 const brand=<span className="wordmark"><span className="brand-mark">b<span/></span>BList<span className="wordmark-dot">.</span></span>;
 if(loading)return <main className="loading"><LoaderCircle className="spin"/>{t("Загружаем кабинет…")}</main>;
 if(!session?.user)return <div className="auth-page"><header>{brand}<span>{t("Для проверенных компаний")}</span></header><main><div className="section-kicker">{t("BLIST / ГРУЗЧИКИ И ВОДИТЕЛИ")}</div><h1>{t("Чёрный список работников")}</h1><p>{t("Проверенные компании сразу публикуют записи о своём опыте сотрудничества.")}</p><a className="button dark" href={googleReady?'/api/auth/google/start':'/signin-with-chatgpt?return_to=/'} target="_top">{t(googleReady?'Войти через Google':'Войти с ChatGPT')}</a><p className="form-note">{t("База доступна только проверенным компаниям.")}</p>{error&&<div className="error" role="alert">{t(error)}</div>}<EmailLogin/><TutorialVideo/><LegalLinks/></main></div>;
 if(!session.admin&&session.company?.status!=='active')return <div className="auth-page">
  <header>{brand}<a href={googleReady?'#':'/signout-with-chatgpt?return_to=/'} onClick={e=>{if(!googleReady)return;e.preventDefault();attempt(async()=>{if(unsaved.current&&!window.confirm(t('Выйти без сохранения изменений?')))return;for(let i=sessionStorage.length-1;i>=0;i--){const key=sessionStorage.key(i);if(key?.startsWith('blist-sms-')||key?.startsWith('blist-entry-draft:')||key?.startsWith('blist-urgent-read:'))sessionStorage.removeItem(key)}await request('auth/logout',{});window.location.assign('/')})}}>{t("Выйти")}</a></header>
  <main>
   <h1>{session.company?t('Проверка компании'):t('Подключить компанию')}</h1>
   <p>{t("Вы вошли как")}{session.user.email}.</p>
   {session.company?<><Badge status={session.company.status}/><h2>{session.company.name}</h2>
    <p>{t("Номер компании")}{session.company.registration}</p>{session.company.website&&<p><a href={session.company.website} target="_blank" rel="noreferrer">{session.company.website}</a></p>}
    {session.company.status==='pending'&&<div className="verification-step">
     <h3>{session.verification?.received?t('Документ получен'):t('Подтвердите номер компании')}</h3>
     {session.verification?.received?<p>{t("Администратор проверит документ. После этого здесь появится решение.")}</p>:
      <p>{t("Отправьте боту фото или PDF квитанции (קבלה) либо фактуры (חשבונית). Номер компании должен быть виден. Сумму и данные клиента можно закрыть.")}</p>}
     {session.verification?.link?<a className="button dark" href={session.verification.link} target="_blank" rel="noreferrer">{t("Открыть Telegram-бота")}</a>:
      !session.verification?.received&&<p className="form-note">{t("Бот пока не подключён. Заявка сохранена. Ссылка появится здесь после подключения.")}</p>}
     {session.verification?.code&&<p className="form-note">{t("Код заявки")}<code>{session.verification.code}</code></p>}
    </div>}
    {session.company.reason&&<p>{session.company.reason}</p>}
    <button className="button" disabled={busy} onClick={()=>attempt(refresh)}>{t("Обновить статус")}</button>
   </>:<form onSubmit={e=>submit(e,async b=>{const invite=sessionStorage.getItem('blist-sms-invite');await request('apply',{...b,...(invite?{invite}:{})});sessionStorage.removeItem('blist-sms-invite');await refresh()})}>
    <Field name="name" label={t("Название компании")}/>
    <Field name="registration" label={t("Номер компании (ח״פ или עוסק מורשה)")}/>
    <PhoneVerification registration request={request} invite={hasSmsInvite?sessionStorage.getItem('blist-sms-invite'):null} key={hasSmsInvite?'invite':'normal'}/>
    <Field name="website" label={t("Сайт компании (необязательно)")} type="text" required={false} placeholder="example.com"/>
    <p className="form-note">{t("Подтвердите телефон SMS-кодом. Для номеров из доверенной рассылки проверка через Telegram не требуется.")}</p>
    <input type="hidden" name="termsVersion" value={TERMS_VERSION}/><label className="consent-check"><input type="checkbox" name="acceptTerms" value="yes" required/><span>{t("Я принимаю")} <a href="/terms" target="_blank" rel="noreferrer">{t("Пользовательское соглашение")}</a> {t("и правила публикации, ознакомился с")} <a href="/privacy" target="_blank" rel="noreferrer">{t("Политикой конфиденциальности")}</a> {t("и согласен на обработку данных кабинета для работы сервиса.")}</span></label>
    {hasSmsInvite&&<button type="button" className="button" onClick={()=>{sessionStorage.removeItem('blist-sms-invite');setHasSmsInvite(false);notify(t('Можно подать обычную заявку'))}}>{t('Подать обычную заявку без приглашения')}</button>}
    <button className="button dark" disabled={busy}>{t("Создать заявку")}</button>
   </form>}
   {error&&<div className="error" role="alert">{t(error)}</div>}
  </main>
 </div>;
 return <div className={menu?'nav-open':''}><a className="skip" href="#main">{t("К содержимому")}</a>{menu&&<button type="button" className="nav-backdrop" aria-hidden="true" tabIndex={-1} onClick={()=>setMenu(false)}/>}<aside className="sidebar" id="sidebar"><button className="icon-button sidebar-close" aria-label={t('Закрыть меню')} onClick={()=>setMenu(false)}><X/></button><a href="#" onClick={e=>{e.preventDefault();navigate('registry')}}>{brand}</a><div className="workspace-switch"><span className="workspace-letter">{session.admin?'A':t('К')}</span><div><strong>{session.admin?t('Администратор'):session.company?.name}</strong>{session.company?.activeParticipant&&<ParticipantBadge tier={session.company?.participantTier}/>}<small>{session.admin?t('Управление BList'):t('Компания проверена')}</small></div></div><nav aria-label={t("Навигация")}><span className="nav-caption">{t("ЧЁРНЫЙ СПИСОК")}</span>{[['registry',t('Чёрный список'),Users],['urgent',t('Срочный розыск'),Flame],['entries',t('Мои записи'),FileText],['contacts',t('Мои контакты'),BookUser],['notifications',t('Уведомления'),Bell],['tutorial',t('Обучение'),FileText],...(!session.admin?[['settings',t('Профиль компании'),Building2]]:[])].map(([key,label,Icon]:any)=><button key={key} aria-label={String(label)} title={String(label)} className={tab===key?'active':''} onClick={()=>navigate(key)}><Icon/><span className="nav-label">{label}</span>{key==='notifications'&&data.notifications.some((n:R)=>!n.read)&&<span className="queue-count">{data.notifications.filter((n:R)=>!n.read).length}</span>}</button>)}{session.admin&&<button aria-label={t('Администрирование')} title={t('Администрирование')} className={adminViews.includes(tab)?'active':''} onClick={()=>navigate('admin')}><Building2/><span className="nav-label">{t('Администрирование')}</span>{data.moderation.filter((e:R)=>e.status==='pending').length>0&&<span className="queue-count">{data.moderation.filter((e:R)=>e.status==='pending').length}</span>}</button>}</nav><div className="sidebar-foot"><div className="profile"><span className="profile-avatar">{session.admin?t('ДН'):t('К')}</span><span><strong>{session.user.email}</strong><small>{session.admin?t('Администратор'):t('Кабинет компании')}</small></span><a className="icon-button" aria-label={t("Выйти")} href={googleReady?'#':'/signout-with-chatgpt?return_to=/'} onClick={e=>{if(!googleReady)return;e.preventDefault();attempt(async()=>{if(unsaved.current&&!window.confirm(t('Выйти без сохранения изменений?')))return;for(let i=sessionStorage.length-1;i>=0;i--){const key=sessionStorage.key(i);if(key?.startsWith('blist-sms-')||key?.startsWith('blist-entry-draft:')||key?.startsWith('blist-urgent-read:'))sessionStorage.removeItem(key)}await request('auth/logout',{});window.location.assign('/')})}}><LogOut/></a></div></div></aside>
 <div className="body"><header className="topbar"><div className="top-path"><button className="icon-button menu-toggle" aria-label={t("Открыть меню")} aria-controls="sidebar" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Menu/></button><span>BList</span><span className="path-sep">/</span><span>{t(titles[tab])}</span></div><div className="top-right"><span className="private-label">{t("Доступ проверенным компаниям")}</span><button className="icon-button" aria-label={t("Уведомления")} onClick={()=>navigate('notifications')}><Bell/>{data.notifications.some((n:R)=>!n.read)&&<span className="count" aria-label={t("Непрочитанные уведомления")}>{data.notifications.filter((n:R)=>!n.read).length}</span>}</button></div></header><main id="main" className={session.admin&&adminViews.includes(tab)?'admin-main':undefined}>{session.banner&&<div className="service-banner" role="status">{session.banner}</div>}{session.admin&&adminViews.includes(tab)&&<nav className="admin-workspace-nav" aria-label={t('Разделы администрирования')}>{[['dashboard','Обзор'],['companies','Компании'],['workers','Работники'],['sms','Рассылки и группы'],['settings','Настройки']].map(([key,label])=><button key={key} aria-current={(key==='sms'?tab==='sms':tab==='admin'&&adminTool===key)?'page':undefined} className={(key==='sms'?tab==='sms':tab==='admin'&&adminTool===key)?'active':''} onClick={()=>{if(key==='sms')navigate('sms');else{setAdminTool(key);navigate('admin')}}}>{t(label)}</button>)}<label className="admin-more"><span className="sr-only">{t('Другие инструменты')}</span><select value="" onChange={e=>{if(!e.target.value)return;if(['companies','moderation','digests'].includes(e.target.value))navigate(e.target.value);else{setAdminTool(e.target.value);navigate('admin')}}}><option value="">{t('Ещё')}</option>{[['entries','Записи'],['audit','Журнал действий'],['duplicates','Возможные дубли'],['acquaintances','Подтверждения'],['companies','Telegram и проверка'],['digests','Email-сводки']].map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}</select></label></nav>}<div className="page-header"><div><div className="section-kicker">BLIST / {session.admin?t('АДМИНИСТРАТОР'):t('КАБИНЕТ КОМПАНИИ')}</div><h1>{t(tab==='admin'?({dashboard:'Обзор',companies:'Компании',workers:'Работники',settings:'Настройки',entries:'Записи',audit:'Журнал действий',duplicates:'Возможные дубли',acquaintances:'Подтверждения'} as R)[adminTool]:titles[tab])}</h1><p>{{registry:t('Глобальный поиск по записям всех проверенных компаний.'),entries:t('Ваши записи и дополнения публикуются сразу.'),contacts:t('Личные контакты вашей компании. Сначала выберите человека, затем подготовьте запись.'),notifications:t('Новые публикации и ежедневные сводки.'),companies:t('Проверьте реквизиты и представителя перед активацией компании.'),moderation:t('История записей и ранее поданные запросы.'),digests:t('Ежедневные уведомления в кабинетах и отправка писем компаниям.')}[tab]}</p></div><div className="page-actions" style={adminViews.includes(tab)?{display:'none'}:undefined}><button className="button" onClick={()=>{setError('');setModal({type:'import-help'})}}><Upload/>{t("Импорт контактов")}</button><button className="button dark" onClick={()=>openEntry()}><Plus/>{t("Добавить работника")}</button></div></div>
 {error&&!modal&&<div className="error" role="alert"><AlertCircle/>{t(error)}<button className="icon-button" aria-label={t("Закрыть ошибку")} onClick={()=>setError('')}><X/></button></div>}
 {tab==='sms'&&session.admin&&<SimBridgeAdmin request={request}/>}
 {tab==='admin'&&session.admin&&<AdminPanel key={data.companies.map((c:R)=>c.id+c.status+c.document_received).join(',')} request={request} onRefresh={refresh} view={adminTool} onNavigate={setAdminTool} onReviewCompany={company=>setModal({type:'company',company})}/>}
 {tab==='urgent'&&<UrgentSearch companyId={session.user.email} key={data.entries.map((e:R)=>e.id).join(',')} request={request} onOpen={id=>attempt(()=>openWorker(id))} onCreate={()=>{openEntry();setUrgent(true)}}/>}
 <div hidden={tab!=='registry'}><WorkerSearch firstPublication={session.company?.firstPublication} contributions={session.company?.contributions} totalWorkers={data.summary.displayWorkers} request={request} onOpen={id=>attempt(()=>openWorker(id))} onAdd={w=>openEntry(w)} refreshKey={data.entries.map((e:R)=>e.id).join(',')}/></div>
 <div hidden={tab!=='entries'}><MyRecords request={request} onOpen={openWorker} date={date} refreshKey={data.entries.map((e:R)=>e.id+e.status+e.settled).join(',')}/></div>
 {tab==='contacts'&&<><GoogleContacts request={request} onPreview={rows=>{const existing=new Set(data.contacts.map((c:R)=>c.phone));setImportRows(rows.filter(r=>!existing.has(r.phone.replace(/\D/g,''))));setSelection(new Set());setImportSearch('');setImportSource('google');setModal({type:'import'})}}/><div className="toolbar"><label className="search-box"><Search/><input aria-label={t("Поиск по контактам")} placeholder={t("Имя или телефон в ваших контактах")} value={contactSearch} onChange={e=>setContactSearch(e.target.value)}/></label><span className="small-date">{t("Контактов:")}{data.contacts.length}</span></div><div className="registry-wrap"><div className="table-scroll"><table className="live-contacts"><thead><tr><th>{t("Имя в BList")}</th><th>{t("Телефон")}</th><th>{t("Дата рождения")}</th><th>{t("Источник")}</th><th></th></tr></thead><tbody>{visibleContacts.map((c:R)=><tr key={c.id}><td><button className="person-button" onClick={()=>{setError('');setModal({type:'contact',contact:c})}}>{c.name}</button></td><td>{c.phone?'+'+c.phone:t('Не указан')}</td><td>{c.birthday?date(c.birthday):<span className="missing">{t("Нужно заполнить")}</span>}</td><td>{({google:'Google','google-csv':'Google CSV',phone:t('Телефон'),vcard:'vCard',csv:'CSV'} as R)[c.source]}</td><td><button className="text-button" onClick={()=>openEntry({...c,id:null})}>{t("Подготовить запись")}</button></td></tr>)}</tbody></table></div>{!visibleContacts.length&&<Empty title={t("Контакты не найдены")} body={t("Импортируйте нужных людей из файла или адресной книги телефона.")}><button className="button" onClick={()=>setModal({type:'import-help'})}>{t("Импорт контактов")}</button></Empty>}</div><div className="table-notice"><BookUser/><p>{t("Изменение имени здесь меняет только контакт в BList. В Google и телефоне данные остаются прежними.")}</p></div></>}
 {tab==='notifications'&&<><div className="toolbar"><button className="button" onClick={()=>attempt(async()=>{await request('notifications',{});await refresh()})}>{t("Отметить прочитанными")}</button></div>{data.notifications.length?<NotificationFeed rows={data.notifications} date={date}/>:<Empty title={t("Новых уведомлений нет")} body={t("Здесь будут решения по вашим записям и ежедневные сводки.")}/>}</>}
 {tab==='companies'&&<>
  <section className="verification-step" aria-label={t("Telegram для проверки компаний")}>
   <h2>{t("Приём документов в Telegram")}</h2>
   {data.telegram?.link?<p>{t("Бот подключён.")}<a href={data.telegram.link} target="_blank" rel="noreferrer">{t("Открыть бота")}</a></p>:
    <p>{data.telegram?.configured?t('Подключите бот к сайту.'):t('Заявки сохраняются. Для приёма документов нужно настроить бота и закрытый канал.')}</p>}
   {data.telegram?.configured&&<button className="button" disabled={busy} onClick={()=>attempt(async()=>{const telegram=await request('moderation/telegram',{});setData(current=>({...current,telegram}));notify(t('Telegram-бот подключён'))})}>{data.telegram.link?t('Проверить и обновить подключение'):t('Подключить Telegram-бота')}</button>}
  </section>
  <div className="simple-list">{data.companies.length?data.companies.map((c:R)=><div className="list-row" key={c.id}><Building2/><div><h3>{c.name}</h3><p>{t("Рег. №")}{c.registration} · <VerifiedPhone phone={c.phone} verified={c.phone_verified}/></p><p>{c.email}</p><CompanyMerits company={c}/>{c.website&&<p><a href={c.website} target="_blank" rel="noreferrer">{c.website}</a></p>}{c.status==='pending'&&<p>{c.document_received?t('Документ получен'):t('Ожидается документ')}</p>}</div><Badge status={c.status}/><button className="button small" onClick={()=>{setError('');setModal({type:'company',company:c})}}>{t("Рассмотреть")}</button></div>):<Empty title={t("Заявок компаний пока нет")} body={t("Компании подают заявку после входа в сервис.")}/>}</div>
 </>}
 {tab==='moderation'&&<>
  <h2 className="section-title">{t("Запросы на урегулирование")}</h2>
  <div className="simple-list">
   {data.settlements?.length?data.settlements.map((item:R)=><div className="list-row" key={item.id}>
    <MessageSquare/><div><h3>{item.title}</h3><p>{item.name} · {item.company_name}</p></div>
    <button className="button small" onClick={()=>{setError('');setModal({type:'settlement-review',item})}}>{t("Рассмотреть запрос")}</button>
   </div>):<Empty title={t("Запросов на урегулирование нет")}/>}
  </div>
  <h2 className="section-title">{t("Записи")}</h2>
  <div className="simple-list">{data.moderation.length?data.moderation.map((entry:R)=><div className="list-row" key={entry.id}><FileText/><div><h3>{entry.title}{entry.urgent===1&&<span className="urgent-tag">{t("Запрошен срочный розыск")}</span>}</h3><p>{entry.name} · {date(entry.birthday)} · +{entry.phone}</p><p>{entry.company_name} · {entry.kind==='addition'?t('Дополнение'):t('Новый работник')}</p></div><Badge status={entry.status}/><button className="button small" onClick={()=>openWorker(entry.worker)}>{t("Открыть")}</button>{entry.status==='pending'&&<button className="button dark small" onClick={()=>{setError('');setModal({type:'review',entry})}}>{t("Решение")}</button>}</div>):<Empty title={t("Очередь модерации пуста")} body={t("Новые записи появятся здесь.")}/>}</div>
 </>}
 {tab==='digests'&&<><div className="paper-panel digest-info"><h2>{t("Ежедневно в 09:00 · Израиль")}</h2><p>{t("Сводка содержит новые публикации предыдущего дня: имя, телефон и описание случая. Сведения доступны прямо в письме и уведомлениях, без ссылки на сайт.")}</p><button className="button" onClick={()=>attempt(refresh)}>{t("Обновить состояние")}</button></div><h2 className="section-title">{t("Последние сводки")}</h2><div className="simple-list">{data.digests.runs.length?data.digests.runs.map((r:R)=><div className="list-row" key={r.day}><Clock/><div><h3>{date(r.day)}</h3><p>{t("Записей:")}{r.entries}{t("· Компаний:")}{r.companies}</p></div></div>):<Empty title={t("Сводки пока не формировались")} body={t("Первые результаты появятся после запуска ежедневной задачи.")}/>}</div><h2 className="section-title">{t("Доставка email")}</h2><div className="simple-list">{data.digests.emails.length?data.digests.emails.map((r:R)=><div className="list-row" key={r.id}><Mail/><div><h3>{r.recipient}</h3><p>{date(r.day)}{t("· Новых записей:")}{r.count}</p>{r.error&&<p className="missing">{r.error}</p>}</div><Badge status={r.email_status}/></div>):<Empty title={t("Писем в очереди нет")} body={t("Письма формируются при наличии новых публикаций.")}/>}</div></>}
 {tab==='settings'&&<><CompanyProfile onDirty={dirty=>{unsaved.current=dirty}} request={request} company={session.company} onSaved={async()=>{setSession(await request('session'))}}/><CompanySecurity request={request}/></>}
 {tab==='tutorial'&&<TutorialVideo/>}
 </main><footer className="footer"><span>BList / Moventis</span><span>{t("Чёрный список для проверенных компаний")}</span><button onClick={()=>setModal({type:'help'})}>{t("Правила")}</button><LegalLinks/></footer></div>
 <input ref={uploadRef} className="hidden-file" type="file" accept=".csv,.vcf,.vcard,text/csv,text/vcard" onChange={e=>{readFile(e.target.files?.[0]);e.target.value=''}}/>
 {toast&&<div className="toast visible" role="status">{toast}</div>}
 {worker&&<WorkerCard worker={worker} dialogRef={sheetRef} admin={session.admin} companyActive={session.company?.status==='active'} busy={busy} error={modal?'':error} date={date}
  onClose={()=>{sheetRef.current?.close();setWorker(null);setError('')}}
  onAdd={()=>openEntry(worker)}
   onAddUrgent={()=>{openEntry(worker);setUrgent(true)}}
  onEdit={()=>{setError('');setModal({type:'worker-edit',profile:worker})}}
  onKnown={()=>attempt(async()=>{await request('workers/'+worker.id+'/acquaintance',{known:!worker.knownByMe});setWorker(await request('workers/'+worker.id))})}
  onResolveUrgent={entry=>attempt(async()=>{await request('entries/'+entry.id+'/resolve-urgent',{});setWorker(await request('workers/'+worker.id));await refresh();notify(t('Срочный запрос закрыт'))})}
  onSettlement={entry=>{setError('');setModal({type:'settlement-request',entry,workerId:worker.id})}}
  onSettlementReview={entry=>{setError('');setModal({type:'settlement-review',item:{...entry.settlement,title:entry.title,name:worker.name,worker:worker.id}})}}
  onReview={entry=>{setError('');setModal({type:'review',entry:{...entry,name:worker.name,birthday:worker.birthday,phone:worker.phone}})}}
  onUpload={(entry,file)=>attempt(async()=>{const fd=new FormData();fd.append('file',file);await request('entries/'+entry.id+'/materials',fd);setWorker(await request('workers/'+worker.id));notify(t('Материал добавлен'))})}
 />}
 {settingPin&&<SetupPinModal request={request} onSaved={finishSetupPin} onCancel={()=>finishSetupPin(null)}/>}
 {pinDigits!==null&&<ActionPin digits={pinDigits} onSubmit={finishPin} onCancel={()=>finishPin(null)}/>}
 {modal&&<dialog className={'modal '+(['import','entry'].includes(modal.type)?'large-modal':'')} ref={modalRef} aria-labelledby="modal-title" onCancel={e=>{e.preventDefault();closeModal()}} onClose={()=>{setModal(null);setConflict(null);unsaved.current=false}}><div className="dialog-head"><div><div className="section-kicker">{t("BLIST / КАБИНЕТ")}</div><h2 id="modal-title">{({entry:modal.profile?.id?t('Дополнение к карточке'):t('Добавить работника'),'import-help':t('Импорт контактов'),import:t('Выберите нужные контакты'),contact:t('Изменить контакт в BList'),company:t('Проверка компании'),review:t('Модерация записи'),'settlement-request':t('Урегулирование ситуации'),'settlement-review':t('Рассмотреть урегулирование'),'worker-edit':t('Исправить общую карточку'),help:t('Правила публикации и добавления в базу')} as R)[modal.type]}</h2></div><button className="icon-button" aria-label={t("Закрыть окно")} onClick={closeModal} disabled={busy}><X/></button></div><div className="dialog-body">{error&&<div className="error" role="alert">{t(error)}</div>}
 {modal.type==='entry'&&<EntryForm key={modal.requestId} profile={modal.profile} companyKey={session.user.email} requestId={modal.requestId} initialUrgent={urgent} request={request} onDirty={dirty=>{unsaved.current=dirty}} onBusy={setBusy} onCancel={closeModal} onPublished={async(workerId,warning)=>{unsaved.current=false;modalRef.current?.close();setModal(null);setConflict(null);setTab('entries');if(worker?.id===workerId)setWorker(await request('workers/'+workerId));await refresh();notify(warning||t('Запись опубликована в чёрном списке.'));if(!session.admin){const pin=await request('company/pin');if(!pin.configured)void askSetupPin()}}}/>}

 {modal.type==='import-help'&&<><p className="plain-copy">{t("Выберите источник, затем отметьте нужные контакты. Перед сохранением можно изменить имя, телефон и дату рождения.")}</p><div className="import-sources"><button className="button" onClick={pickPhone}><Phone/>{t("Выбрать из контактов телефона")}</button><button className="button" onClick={()=>chooseFile('google-csv')}><BookUser/>{t("Google Контакты · загрузить CSV")}</button><button className="button" onClick={()=>chooseFile('csv')}><Upload/>{t("Файл CSV или vCard (.vcf)")}</button></div><div className="import-instructions"><h3>{t("Из Google Контактов")}</h3><p>{t("В")}<a href="https://contacts.google.com/" target="_blank" rel="noreferrer">{t("Google Контактах")}</a>{t("выберите контакты, нажмите «Экспорт» и выберите Google CSV. Загрузите файл сюда.")}</p><h3>{t("Из телефона")}</h3><p>{t("Кнопка выбора откроет адресную книгу, если это поддерживает браузер. Также можно экспортировать контакты в .vcf и открыть файл здесь.")}</p></div><p className="form-note">{t("Контакты сохраняются в личном кабинете. Для публикации записи нужны дата рождения, телефон, описание случая.")}</p></>}
 {modal.type==='import'&&<><div className="toolbar"><label className="search-box"><Search/><input aria-label={t("Поиск среди импортируемых контактов")} placeholder={t("Найти контакт по имени или телефону")} value={importSearch} onChange={e=>setImportSearch(e.target.value)}/></label><span>{t("Выбрано:")}{selection.size}</span></div><p className="form-note">{t("Меняйте имена прямо в таблице. Сохранены будут только отмеченные строки.")}</p><div className="import-table-wrap"><table className="import-table"><thead><tr><th><input aria-label={t("Выбрать все найденные контакты")} type="checkbox" checked={!!visibleImports.length&&visibleImports.every(c=>selection.has(c.id))} onChange={e=>{const next=new Set(selection);visibleImports.forEach(c=>e.target.checked?next.add(c.id):next.delete(c.id));setSelection(next)}}/></th><th>{t("Имя в BList")}</th><th>{t("Телефон")}</th><th>{t("Дата рождения")}</th></tr></thead><tbody>{visibleImports.map((c:R)=><tr key={c.id}><td><input type="checkbox" aria-label={t('Выбрать ')+c.name} checked={selection.has(c.id)} onChange={e=>{const next=new Set(selection);e.target.checked?next.add(c.id):next.delete(c.id);setSelection(next)}}/></td><td><input aria-label={t('Имя контакта ')+c.id} value={c.name} onChange={e=>setImportRows(importRows.map(r=>r.id===c.id?{...r,name:e.target.value}:r))}/></td><td><input aria-label={t('Телефон контакта ')+c.id} value={c.phone} onChange={e=>setImportRows(importRows.map(r=>r.id===c.id?{...r,phone:e.target.value}:r))}/></td><td><input aria-label={t('Дата рождения контакта ')+c.id} type="date" value={c.birthday} onChange={e=>setImportRows(importRows.map(r=>r.id===c.id?{...r,birthday:e.target.value}:r))}/></td></tr>)}</tbody></table></div><p className="form-note">{t("Если даты рождения нет, её можно заполнить позже в «Моих контактах». До этого контакт не попадёт в общую базу.")}</p><div className="form-foot"><button className="button" onClick={closeModal}>{t("Отмена")}</button><button className="button dark" disabled={busy||!selection.size} onClick={importSelected}>{t("Сохранить выбранные:")}{selection.size}</button></div></>}
 {modal.type==='contact'&&<form onSubmit={e=>submit(e,async b=>{await request('contacts/'+modal.contact.id,b);closeModal();await refresh();notify(t('Контакт в BList обновлён'))})}><Field label={t("Имя в BList")} name="name" value={modal.contact.name}/><Field label={t("Телефон")} name="phone" type="tel" value={modal.contact.phone?('+'+modal.contact.phone):''} required={false}/><Field label={t("Дата рождения")} name="birthday" type="date" value={modal.contact.birthday||''} required={false}/><p className="form-note">{t("Исходный контакт в Google или телефоне не изменяется.")}</p><button className="button dark" disabled={busy}>{t("Сохранить контакт")}</button></form>}
 {modal.type==='company'&&<form onSubmit={e=>submit(e,async b=>{await request('moderation/companies',{...b,id:modal.company.id,documentChecked:b.documentChecked==='on'});closeModal();await refresh();notify(t('Решение по компании сохранено'))})}>
  <h3>{modal.company.name}</h3>{modal.company.website&&<p><a href={modal.company.website} target="_blank" rel="noreferrer">{modal.company.website}</a></p>}<p className="plain-copy">{t("Рег. №")}{modal.company.registration}<br/>{modal.company.email}<br/><VerifiedPhone phone={modal.company.phone} verified={modal.company.phone_verified}/></p><CompanyMerits company={modal.company}/>
  {modal.company.verification_code&&<p className="form-note">{modal.company.document_received?t('Документ получен в Telegram.'):t('Бот пока не подтвердил получение документа.')}<br/>{t("Код заявки")}<code>{modal.company.verification_code}</code></p>}
  <label className="field">{t("Решение")}<select name="status"><option value="active">{t("Активировать после проверки")}</option><option value="rejected">{t("Отклонить")}</option><option value="suspended">{t("Приостановить доступ")}</option></select></label>
  {modal.company.status!=='active'&&<label className="checkbox-line"><input type="checkbox" name="documentChecked"/>{t("Для активации: номер на квитанции или фактуре совпадает с заявкой")}</label>}
  <label className="field">{t("Комментарий (необязательно)")}<textarea name="reason" maxLength={2000} rows={4}/></label>
  <button className="button dark" disabled={busy}>{t("Сохранить решение")}</button>
 </form>}
 {modal.type==='settlement-request'&&<form onSubmit={e=>submit(e,async b=>{
  await request('entries/'+modal.entry.id+'/settlement',b);
  const updated=await request('workers/'+modal.workerId);
  closeModal();setWorker(updated);await refresh();notify(t('Ситуация отмечена как урегулированная'));
 })}>
  <h3>{modal.entry.title}</h3><p>{worker?.name} · {date(modal.entry.event_date)}</p>
  <p className="plain-copy">{t("На записи сразу появится отметка «Урегулировано». Срочный запрос по этой записи будет закрыт.")}</p>
  <label className="field">{t("Как урегулировали ситуацию (необязательно)")}<textarea name="message" maxLength={3000} rows={4}/></label>
  <p className="form-note">{t("Текст доступен вашей компании и администратору.")}</p>
  <button className="button dark" disabled={busy}>{t("Отметить урегулирование")}</button>
 </form>}
 {modal.type==='settlement-review'&&<form onSubmit={e=>submit(e,async b=>{
  await request('moderation/settlements',{...b,id:modal.item.id});
  closeModal();if(worker)setWorker(await request('workers/'+worker.id));await refresh();notify(t('Решение сохранено'));
 })}>
  <h3>{modal.item.title}</h3><p>{modal.item.name}</p>
  {modal.item.message&&<p className="plain-copy preserve">{modal.item.message}</p>}
  <label className="field">{t("Решение")}<select name="status"><option value="accepted">{t("Подтвердить урегулирование")}</option><option value="rejected">{t("Отклонить запрос")}</option></select></label>
  <label className="field">{t("Комментарий (необязательно)")}<textarea name="reason" maxLength={3000} rows={4}/></label>
  <button className="button dark" disabled={busy}>{t("Сохранить решение")}</button>
 </form>}
 {modal.type==='review'&&<form onSubmit={e=>submit(e,async b=>{await request('entries/'+modal.entry.id+'/review',b);closeModal();if(worker)setWorker(await request('workers/'+worker.id));await refresh();notify(t('Решение сохранено'))})}><div className="form-summary"><strong>{modal.entry.name}</strong><br/>{date(modal.entry.birthday)} · +{modal.entry.phone}<br/>{modal.entry.company_name}</div><h3>{modal.entry.title}</h3><p className="plain-copy preserve">{modal.entry.description}</p>{modal.entry.urgent===1&&<div className="urgent-panel"><strong>{t("Запрошен срочный розыск")}</strong><p>{modal.entry.urgent_reason}</p><small>{t("До")}{date(modal.entry.urgent_until)}</small></div>}<button className="text-button" type="button" onClick={()=>{closeModal();openWorker(modal.entry.worker)}}>{t("Открыть карточку и материалы")}</button><label className="field">{t("Решение")}<select name="status"><option value="approved">{t("Опубликовать в чёрном списке")}</option><option value="settled">{t("Опубликовать как урегулированную")}</option><option value="rejected">{t("Отклонить")}</option></select></label><label className="field">{t("Комментарий (необязательно)")}<textarea name="reason" maxLength={3000} rows={4}/></label><button className="button dark" disabled={busy}>{t("Сохранить решение")}</button></form>}

 {modal.type==='worker-edit'&&<form onSubmit={e=>submit(e,async b=>{await request('workers/'+modal.profile.id+'/update',b);closeModal();setWorker(await request('workers/'+modal.profile.id));await refresh();notify(t('Общая карточка исправлена администратором'))})}><Field label={t("Имя в чёрном списке")} name="name" value={modal.profile.name}/><Field label={t("Дата рождения")} name="birthday" type="date" value={modal.profile.birthday}/><Field label={t("Телефон")} name="phone" type="tel" value={'+'+modal.profile.phone}/><p className="form-note">{t("Исправление общей карточки доступно только администратору. Дополнения компаний сохраняются.")}</p><button className="button dark" disabled={busy}>{t("Сохранить исправление")}</button></form>}
 {modal.type==='help'&&<div className="plain-copy">{publicationRules.map(([title,body])=><section key={title}><h3>{t(title)}</h3><p>{t(body)}</p></section>)}</div>}
 {busy&&<div className="busy-note" role="status"><LoaderCircle className="spin"/>{t("Сохраняем…")}</div>}</div></dialog>}
 </div>
}
