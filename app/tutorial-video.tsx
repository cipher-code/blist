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
 const {language,t}=useI18n(),[selected,setSelected]=useState(language),[ready,setReady]=useState(false),[muted,setMuted]=useState(true),[error,setError]=useState(false),[blocked,setBlocked]=useState(false),[autoplay,setAutoplay]=useState(true);
 const holder=useRef<HTMLDivElement>(null),section=useRef<HTMLElement>(null),player=useRef<any>(null),visible=useRef(false),userPaused=useRef(false),automaticPause=useRef(false),soundAllowed=useRef(false),autoplayEnabled=useRef(true),syncPlayback=useRef<()=>void>(()=>{});
 useEffect(()=>setSelected(language),[language]);
 const id=tutorialVideos[selected];
 useEffect(()=>{
  const container=holder.current,root=section.current;if(!container||!root||!id)return;
  let disposed=false,loading=false,lastState=-1,hasPlayed=false;setReady(false);setMuted(true);soundAllowed.current=false;setError(false);setBlocked(false);userPaused.current=false;automaticPause.current=false;
  const sync=()=>{if(!player.current||!readyLocal)return;const canPlay=visible.current&&!document.hidden&&!userPaused.current;if(canPlay&&autoplayEnabled.current){if(lastState===1||lastState===3)return;if(!soundAllowed.current)player.current.mute();player.current.playVideo()}else if(lastState===1||lastState===3){automaticPause.current=true;player.current.pauseVideo()}};
  syncPlayback.current=sync;
  let readyLocal=false;
  const load=async()=>{if(loading)return;loading=true;try{const YT=await youtubeAPI();if(disposed)return;
   const frame=document.createElement('iframe');frame.id='blist-video-'+crypto.randomUUID();frame.title=t('Обучение BList');frame.width='100%';frame.height='100%';frame.allow='autoplay; encrypted-media; picture-in-picture; fullscreen';frame.allowFullscreen=true;
   // Identify only this origin to YouTube; never send the page path or invite token.
   frame.referrerPolicy='strict-origin-when-cross-origin';frame.src='https://www.youtube-nocookie.com/embed/'+id+'?'+new URLSearchParams({enablejsapi:'1',autoplay:'0',mute:'1',playsinline:'1',rel:'0',origin:window.location.origin,hl:selected,cc_lang_pref:selected});container.replaceChildren(frame);
   player.current=new YT.Player(frame.id,{events:{onReady:(event:any)=>{if(disposed)return;readyLocal=true;event.target.mute();setReady(true);sync()},onStateChange:(event:any)=>{if(disposed)return;const previousState=lastState;lastState=event.data;if(event.data===2&&!automaticPause.current&&hasPlayed&&visible.current&&(previousState===1||previousState===3))userPaused.current=true;if(event.data===1){hasPlayed=true;userPaused.current=false;automaticPause.current=false;setBlocked(false)}},onAutoplayBlocked:()=>{if(!disposed)setBlocked(true)},onError:()=>{if(!disposed)setError(true)}}});
  }catch{if(!disposed)setError(true)}};
  const observer=new IntersectionObserver(([entry])=>{visible.current=entry.isIntersecting&&entry.intersectionRatio>=.5;if(entry.isIntersecting)load();sync()},{threshold:[0,.5,1],rootMargin:'0px'});observer.observe(container);document.addEventListener('visibilitychange',sync);
  return()=>{disposed=true;syncPlayback.current=()=>{};observer.disconnect();document.removeEventListener('visibilitychange',sync);player.current?.destroy();player.current=null;container.replaceChildren()};
 },[id,selected]);
 return <section className="tutorial-section" ref={section} aria-labelledby="tutorial-title"><div className="tutorial-heading"><div><h2 id="tutorial-title">{t('Как пользоваться BList')}</h2><p>{t('Регистрация, проверка компании, поиск, публикация и урегулирование.')}</p></div><label>{t('Язык видео')}<select value={selected} onChange={e=>setSelected(e.target.value as typeof selected)}><option value="ru">Русский</option><option value="he">עברית</option><option value="en">English</option></select></label></div><div className="tutorial-player" ref={holder}/><div className="tutorial-actions"><label className="checkbox-line"><input type="checkbox" checked={autoplay} onChange={e=>{autoplayEnabled.current=e.target.checked;setAutoplay(e.target.checked);userPaused.current=false;syncPlayback.current()}}/>{t('Запускать при прокрутке')}</label><button className="button" disabled={!ready} onClick={()=>{if(!player.current)return;const silent=player.current.isMuted();soundAllowed.current=silent;if(silent){player.current.unMute();player.current.setVolume(80);userPaused.current=false;player.current.playVideo()}else player.current.mute();setMuted(!silent)}}>{t(muted?'Включить звук':'Выключить звук')}</button><a className="button" href={'https://www.youtube.com/watch?v='+id} target="_blank" rel="noreferrer">{t('Смотреть на YouTube')}</a></div><p className="form-note" role="status">{t(error?'Не удалось загрузить видео. Откройте его на YouTube.':blocked?'Браузер остановил автозапуск. Нажмите воспроизведение в плеере.':autoplay?'Видео запускается без звука при прокрутке и останавливается вне экрана.':'Автозапуск выключен. Нажмите воспроизведение в плеере.')}</p></section>;
}
