'use client';
import {useEffect,useState} from 'react';
import {CompanyAwards} from './company-awards';
import {useI18n} from './i18n';

export function CompanyProfile({request,company,onSaved,onDirty}:{request:(p:string,b?:any)=>Promise<any>,company:Record<string,any>,onSaved:()=>Promise<void>,onDirty:(dirty:boolean)=>void}){
 const {t}=useI18n(),[profile,setProfile]=useState<any>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
 useEffect(()=>{let alive=true;request('company/profile').then(p=>{if(alive)setProfile(p)}).catch(e=>{if(alive)setError(e.message)});return()=>{alive=false;onDirty(false)}},[company.id]);
 return <div className="company-profile"><section className="verification-step"><h2>{t('Данные компании')}</h2>{error&&<p className="error" role="alert">{t(error)}</p>}{profile?<form onChange={()=>{setSaved(false);onDirty(true)}} onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');setSaved(false);const f=new FormData(e.currentTarget);try{await request('company/profile',{name:f.get('name'),phone:f.get('phone'),website:f.get('website'),socialLinks:String(f.get('socialLinks')||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean)});await onSaved();setSaved(true);onDirty(false)}catch(e:any){setError(e.message)}finally{setBusy(false)}}}>
 <div className="profile-fixed"><span>{t('Номер компании')}: <bdi>{profile.registration}</bdi></span><span>Email: <bdi>{profile.email}</bdi></span></div>
 <label className="field">{t('Название компании')}<input name="name" defaultValue={profile.name} minLength={2} maxLength={150} autoComplete="organization" required/></label>
 <label className="field">{t('Контактный телефон')}<input name="phone" type="tel" dir="ltr" defaultValue={'+'+profile.phone} maxLength={40} autoComplete="tel" required/></label>
 <label className="field">{t('Сайт компании (необязательно)')}<input name="website" type="text" inputMode="url" dir="ltr" defaultValue={profile.website} maxLength={500} placeholder="example.com" autoComplete="url"/></label>
 <label className="field">{t('Профили в соцсетях')}<textarea name="socialLinks" dir="ltr" defaultValue={profile.socialLinks.join('\n')} rows={3} maxLength={2504} placeholder="https://www.facebook.com/your-company"/></label><p className="form-note">{t('До 5 ссылок, каждая с новой строки.')}</p>
 <div className="detail-actions"><button className="button dark" disabled={busy}>{t(busy?'Сохраняем…':'Сохранить профиль')}</button>{saved&&<span role="status">{t('Профиль сохранён')}</span>}</div>
 </form>:!error&&<p role="status">{t('Загрузка…')}</p>}</section>
 <section className="verification-step"><h2>{t('Награды и вклад')}</h2><CompanyAwards points={company.contributions} firstPublication={company.firstPublication} expanded/><p className="profile-points">{t('Баллы вклада:')} <strong>{company.contributions||0}</strong></p><details><summary>{t('За что начисляются баллы?')}</summary><p>{t('По 1 баллу: новый работник; полное описание с датой и текстом от 200 символов; полезный ответ, отмеченный автором розыска; урегулирование в течение 30 дней после публикации. Каждый вид вклада учитывается один раз на работника от компании. Скрытые и удалённые записи не учитываются.')}</p></details></section></div>;
}
