'use client';
import {useEffect,useState} from 'react';
import {Check,Copy} from 'lucide-react';
import {displayPhone} from '../lib/display-format.mjs';
import {useI18n} from './i18n';
export function CopyPhone({phone}:{phone:string}){const {t}=useI18n(),[copied,setCopied]=useState(false),[error,setError]=useState(false);useEffect(()=>{if(!copied)return;const timer=setTimeout(()=>setCopied(false),2500);return()=>clearTimeout(timer)},[copied]);return <span className="copy-phone"><bdi>{displayPhone(phone)}</bdi><button type="button" className="icon-button" aria-label={t(copied?'Телефон скопирован':'Скопировать телефон')} onClick={async()=>{try{await navigator.clipboard.writeText('+'+phone.replace(/\D/g,''));setCopied(true);setError(false)}catch{setError(true)}}}>{copied?<Check/>:<Copy/>}</button>{(copied||error)&&<small role="status">{t(copied?'Телефон скопирован':'Не удалось скопировать. Выделите номер телефона вручную.')}</small>}</span>}
