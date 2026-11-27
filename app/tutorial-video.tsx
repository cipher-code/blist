'use client';
import {useEffect,useRef,useState} from 'react';
import {useI18n} from './i18n';
import {tutorialVideos} from '../lib/tutorial-videos';
let apiPromise:Promise<any>|null=null;
function youtubeAPI(){
 if((window as any).YT?.Player)return Promise.resolve((window as any).YT);
 if(apiPromise)return apiPromise;
 apiPromise=new Promise((resolve,reject)=>{const w=window as any,previous=w.onYouTubeIframeAPIReady;w.onYouTubeIframeAPIReady=()=>{previous?.();resolve(w.YT)};const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.onerror=()=>{apiPromise=null;reject(new Error('YouTube unavailable'))};document.head.appendChild(script)});
 return apiPromise;
}
export function TutorialVideo(){
 const {language,t}=useI18n(),[selected,setSelected]=useState(language),[ready,setReady]=useState(false),[muted,setMuted]=useState(true),[error,setError]=useState(false),[autoplay,setAutoplay]=useState(true);
 const holder=useRef<HTMLDivElement>(null),section=useRef<HTMLElement>(null),player=useRef<any>(null),visible=useRef(false),userPaused=useRef(false),automaticPause=useRef(false),soundAllowed=useRef(false),autoplayEnabled=useRef(true),syncPlayback=useRef<()=>void>(()=>{});
 useEffect(()=>setSelected(language),[language]);
 useEffect(()=>{const enabled=!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&!(navigator as any).connection?.saveData;autoplayEnabled.current=enabled;setAutoplay(enabled);syncPlayback.current()},[]);
 const id=tutorialVideos[selected];
 useEffect(()=>{
  const container=holder.current,root=section.current;if(!container||!root||!id)return;
  let disposed=false,loading=false;setReady(false);setMuted(true);soundAllowed.current=false;setError(false);userPaused.current=false;
  const sync=()=>{if(!player.current||!readyLocal)return;const canPlay=visible.current&&!document.hidden&&!userPaused.current;if(canPlay&&autoplayEnabled.current){automaticPause.current=false;if(!soundAllowed.current)player.current.mute();player.current.playVideo()}else if(!canPlay||!autoplayEnabled.current){automaticPause.current=true;player.current.pauseVideo()}};
  syncPlayback.current=sync;
  let readyLocal=false;
  const load=async()=>{if(loading)return;loading=true;try{const YT=await youtubeAPI();if(disposed)return;const mount=document.createElement('div');container.replaceChildren(mount);player.current=new YT.Player(mount,{host:'https://www.youtube-nocookie.com',videoId:id,width:'100%',height:'100%',playerVars:{playsinline:1,rel:0,origin:window.location.origin,hl:selected,cc_lang_pref:selected},events:{onReady:(event:any)=>{if(disposed)return;readyLocal=true;event.target.mute();event.target.getIframe().title=t('Обучение BList');setReady(true);sync()},onStateChange:(event:any)=>{if(event.data===2&&!automaticPause.current&&visible.current)userPaused.current=true;if(event.data===1)userPaused.current=false},onError:()=>setError(true)}})}catch{if(!disposed)setError(true)}};
  const observer=new IntersectionObserver(([entry])=>{visible.current=entry.isIntersecting&&entry.intersectionRatio>=.5;if(entry.isIntersecting)load();sync()},{threshold:[0,.5,1],rootMargin:'0px'});observer.observe(root);document.addEventListener('visibilitychange',sync);
  return()=>{disposed=true;syncPlayback.current=()=>{};observer.disconnect();document.removeEventListener('visibilitychange',sync);player.current?.destroy();player.current=null;container.replaceChildren()};
 },[id,selected]);
 return <section className="tutorial-section" ref={section} aria-labelledby="tutorial-title"><div className="tutorial-heading"><div><h2 id="tutorial-title">{t('Как пользоваться BList')}</h2><p>{t('Регистрация, проверка компании, поиск, публикация и урегулирование.')}</p></div><label>{t('Язык видео')}<select value={selected} onChange={e=>setSelected(e.target.value as typeof selected)}><option value="ru">Русский</option><option value="he">עברית</option><option value="en">English</option></select></label></div><div className="tutorial-player" ref={holder}/><div className="tutorial-actions"><label className="checkbox-line"><input type="checkbox" checked={autoplay} onChange={e=>{autoplayEnabled.current=e.target.checked;setAutoplay(e.target.checked);userPaused.current=false;syncPlayback.current()}}/>{t('Запускать при прокрутке')}</label><button className="button" disabled={!ready} onClick={()=>{if(!player.current)return;const silent=player.current.isMuted();soundAllowed.current=silent;if(silent){player.current.unMute();player.current.setVolume(80);userPaused.current=false;player.current.playVideo()}else player.current.mute();setMuted(!silent)}}>{t(muted?'Включить звук':'Выключить звук')}</button><a className="button" href={'https://www.youtube.com/watch?v='+id} target="_blank" rel="noreferrer">{t('Смотреть на YouTube')}</a></div><p className="form-note" role="status">{t(error?'Не удалось загрузить видео. Откройте его на YouTube.':autoplay?'Видео запускается без звука при прокрутке и останавливается вне экрана.':'Автозапуск выключен. Нажмите воспроизведение в плеере.')}</p></section>;
}
