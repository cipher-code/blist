'use client';
import {useEffect,useState} from 'react';
import {useI18n} from './i18n';
export function MobileInstall(){const {language}=useI18n(),[prompt,setPrompt]=useState<any>(null);useEffect(()=>{if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});const handler=(e:Event)=>{e.preventDefault();setPrompt(e)};window.addEventListener('beforeinstallprompt',handler);return()=>window.removeEventListener('beforeinstallprompt',handler)},[]);return prompt?<button style={{position:'fixed',bottom:80,insetInlineEnd:20,zIndex:140}} className="button" onClick={async()=>{await prompt.prompt();setPrompt(null)}}>{language==='he'?'התקנת BList':language==='en'?'Install BList':'Установить BList'}</button>:null}
