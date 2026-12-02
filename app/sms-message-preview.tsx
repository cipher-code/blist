'use client';
import {useState} from 'react';
import {useI18n} from './i18n';
import {renderSmsMessage} from '../lib/sms-message.mjs';
type Recipient={phone:string,name?:string,message?:string};
export function SmsMessagePreview({recipients,template,kind,prepared=false}:{recipients:Recipient[],template:string,kind:string,prepared?:boolean}){
 const {t,language}=useI18n(),[phone,setPhone]=useState('');
 const recipient=recipients.find(r=>r.phone===phone)||recipients[0];
 const text=recipient?(prepared?recipient.message:renderSmsMessage({template,company:recipient.name,kind,language,link:'https://blist.moventis.co.il/i/…'})):'';
 return <section className="sms-message-preview" aria-label={t('Предпросмотр SMS')}><h3>{t('Предпросмотр SMS')}</h3>{recipient?<><label className="field">{t('Получатель для предпросмотра')}<select value={recipient.phone} onChange={e=>setPhone(e.target.value)}>{recipients.map(r=><option key={r.phone} value={r.phone}>{r.name||r.phone} · {r.phone}</option>)}</select></label><output className="sms-preview" dir="auto" aria-live="polite">{text||t('Введите текст сообщения')}</output>{!prepared&&kind==='invitation'&&<small>{t('В предпросмотре показан пример ссылки. Персональная ссылка появится после подготовки рассылки.')}</small>}</>:<p className="form-note">{t('Выберите группу с подходящими получателями для предпросмотра.')}</p>}</section>;
}
