'use client';
import {createContext,useContext,useEffect,useState} from 'react';
import dictionary from '../lib/translations.json';
type Language='ru'|'en'|'he';
type Translator=(text:string)=>string;
const messages:Record<string,{en:string,he:string}>=dictionary;
const Context=createContext<{language:Language,t:Translator}>({language:'ru',t:text=>text});

export function useI18n(){return useContext(Context)}

export function LanguageProvider({children}:{children:React.ReactNode}){
 const [language,setLanguage]=useState<Language>('ru');
 useEffect(()=>{
  const saved=localStorage.getItem('blist-language');
  if(saved==='ru'||saved==='en'||saved==='he')setLanguage(saved);
 },[]);
 useEffect(()=>{
  document.documentElement.lang=language;
  document.documentElement.dir=language==='he'?'rtl':'ltr';
 },[language]);
 const t:Translator=text=>language==='ru'?text:messages[text]?.[language]||text;
 return <Context.Provider value={{language,t}}>
  <label className="language-switch"><span aria-hidden="true">🌐</span>
   <select aria-label="Language / Язык / שפה" value={language} onChange={event=>{
    const next=event.target.value as Language;
    localStorage.setItem('blist-language',next);
    setLanguage(next);
   }}><option value="ru">Русский</option><option value="he">עברית</option><option value="en">English</option></select>
  </label>
  {children}
 </Context.Provider>;
}
