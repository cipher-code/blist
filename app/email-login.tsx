'use client';
import {useState} from 'react';
import {useI18n} from './i18n';
export function EmailLogin(){
 const {t,language}=useI18n(),[email,setEmail]=useState(''),[challenge,setChallenge]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const call=async(path:string,body:any)=>{const r=await fetch('/api/auth/email/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),data:any=await r.json();if(!r.ok)throw new Error(data.error);return data};
 return <section className="email-login"><h2>{t('Вход по email')}</h2><p className="form-note">{t('Для новых компаний и тех, кто уже зарегистрирован.')}</p><form onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{if(challenge){await call('verify',{challenge,code:String(new FormData(e.currentTarget).get('code'))});window.location.assign('/')}else{const r=await call('request',{email,lang:language});setChallenge(r.challenge)}}catch(e:any){setError(t(e.message))}finally{setBusy(false)}}}>
 <label className="field">Email<input type="email" value={email} onChange={e=>setEmail(e.target.value)} readOnly={!!challenge} autoComplete="email" required maxLength={254}/></label>
 {challenge&&<><p role="status">{t('Код отправлен на вашу почту. Проверьте также папку «Спам».')}</p><label className="field">{t('Код из письма')}<input name="code" className="pin-input" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required autoFocus/></label></>}
 <button className="button dark" disabled={busy}>{t(busy?'Подождите…':challenge?'Войти':'Получить код')}</button>
 {challenge&&<button className="button" type="button" disabled={busy} onClick={()=>{setChallenge('');setError('')}}>{t('Изменить email / запросить новый код')}</button>}
 {error&&<p className="error" role="alert">{error}</p>}</form></section>;
}
