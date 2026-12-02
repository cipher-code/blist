'use client';
import {createContext,useContext,useEffect,useState} from 'react';
import dictionary from '../lib/translations.json';import {browserLanguage} from '../lib/service-locale.mjs';
type Language='ru'|'en'|'he';
type Translator=(text:string)=>string;
const messages:Record<string,{en:string,he:string}>=dictionary;
const Context=createContext<{language:Language,t:Translator}>({language:'en',t:text=>messages[text]?.en||text});

export function useI18n(){return useContext(Context)}

export function LanguageProvider({children}:{children:React.ReactNode}){
 const [language,setLanguage]=useState<Language>('en');
 useEffect(()=>{
  let saved;try{saved=localStorage.getItem('blist-language')}catch{}
  setLanguage(saved==='ru'||saved==='en'||saved==='he'?saved:browserLanguage(navigator.languages?.length?navigator.languages:[navigator.language]) as Language);
 },[]);
 useEffect(()=>{
  document.cookie='blist-language='+language+'; Path=/; SameSite=Lax; Max-Age=31536000'+(location.protocol==='https:'?'; Secure':'');
  document.documentElement.lang=language;
  document.documentElement.dir=language==='he'?'rtl':'ltr';
 },[language]);
 const t:Translator=text=>language==='ru'?text:messages[text]?.[language]||text;
 return <Context.Provider value={{language,t}}>
  <label className="language-switch"><span aria-hidden="true">🌐</span>
   <select aria-label="Language / Язык / שפה" value={language} onChange={event=>{
    const next=event.target.value as Language;
    try{localStorage.setItem('blist-language',next)}catch{}
    setLanguage(next);
   }}><option value="ru">Русский</option><option value="he">עברית</option><option value="en">English</option></select>
  </label>
  {children}
 </Context.Provider>;
}
