'use client';
import {useEffect,useState} from 'react';
import {useI18n} from './i18n';
export function TimeRemaining({until}:{until:string}){const {t}=useI18n(),[clock,setClock]=useState(()=>Date.now());useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),60000);return()=>clearInterval(timer)},[]);const minutes=Math.max(0,Math.ceil((new Date(until).valueOf()-clock)/60000)),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60);return <span className="time-remaining">{t('Осталось:')} {minutes===0?t('Срок истёк'):days?days+' '+t('дн.')+' '+hours+' '+t('ч.'):hours?hours+' '+t('ч.'):minutes+' '+t('мин.')}</span>}
