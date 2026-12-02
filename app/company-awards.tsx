'use client';
import {useId,useState} from 'react';
import {Award,Medal,Gem,BadgeCheck} from 'lucide-react';
import {useI18n} from './i18n';

export function CompanyAwards({points=0,firstPublication=false,expanded=false,earnedOnly=false}:{points?:number,firstPublication?:boolean,expanded?:boolean,earnedOnly?:boolean}){
 const {t}=useI18n(),prefix=useId(),[open,setOpen]=useState<string|null>(null);
 const awards=[
  {id:'first',label:'Первая публикация',description:'За первый опубликованный случай сотрудничества.',earned:firstPublication,Icon:Award},
  {id:'bronze',label:'Бронзовый участник',description:'5 баллов вклада: 50 поисков в день и 2 срочные публикации за 7 дней.',earned:points>=5,Icon:Medal},
  {id:'gold',label:'Золотой участник',description:'10 баллов вклада: 75 поисков в день и 3 срочные публикации за 7 дней.',earned:points>=10,Icon:BadgeCheck},
  {id:'platinum',label:'Платиновый участник',description:'20 баллов вклада: 100 поисков в день и 4 срочные публикации за 7 дней.',earned:points>=20,Icon:Gem},
 ];
 return <div className={'company-awards'+(expanded?' expanded':'')} aria-label={t('Награды компании')}>{awards.filter(a=>!earnedOnly||a.earned).map(a=><div className={'company-award '+(a.earned?'earned tier-'+a.id:'locked')+(open===a.id?' is-open':'')} key={a.id}>
  <button type="button" className="award-icon" aria-label={t(a.label)+' — '+t(a.earned?'Получена':'Пока не получена')} aria-describedby={prefix+a.id} aria-expanded={open===a.id} onClick={()=>setOpen(open===a.id?null:a.id)} onBlur={()=>setOpen(null)} onKeyDown={e=>{if(e.key==='Escape'){setOpen(null);e.currentTarget.blur()}}}><a.Icon aria-hidden="true"/></button>
  {expanded&&<div className="award-caption"><strong>{t(a.label)}</strong><small>{t(a.earned?'Получена':'Пока не получена')}</small></div>}
  <div className="award-tooltip" id={prefix+a.id} role="tooltip"><strong>{t(a.label)}</strong><span>{t(a.description)}</span><small>{t(a.earned?'Получена':'Пока не получена')}</small></div>
 </div>)}</div>;
}
