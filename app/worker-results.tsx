'use client';
import {useI18n} from './i18n';
import {displayDate} from '../lib/display-format.mjs';
import {CopyPhone} from './copy-phone';
type R=Record<string,any>;
export function WorkerResults({rows,onOpen,onAdd,onFind}:{rows:R[],onOpen:(id:string)=>void,onAdd:(w:R)=>void,onFind?:(w:R)=>void}){const {t,language}=useI18n();return <div className={'worker-results'+(onFind?' compact':'')}><table><caption className="sr-only">{t('Результаты поиска работников')}</caption><thead><tr>{['Работник','Телефон','Статус','Дополнений','Компаний с дополнениями','Действия'].map(h=><th key={h} scope="col">{t(h)}</th>)}</tr></thead><tbody>{rows.map(w=><tr key={w.id}>
 <td data-label={t('Работник')}><button className="person-button" onClick={()=>onOpen(w.id)}>{w.name}</button><small className="worker-birthdate">{displayDate(w.birthday,language)}</small></td><td data-label={t('Телефон')}><CopyPhone phone={w.phone}/></td><td data-label={t('Статус')}><span className={w.urgent?'urgent-worker-badge':'record-state'}>{t(w.urgent?'Срочный розыск':w.entries&&w.openCases===0?'Урегулировано':w.entries?'Опубликовано':'Моя запись')}</span></td><td data-label={t('Дополнений')}>{w.additions??0}</td><td data-label={t('Компаний с дополнениями')}>{w.additionCompanies??0}</td><td data-label={t('Действия')}><div className="detail-actions"><button className="text-button" onClick={()=>onAdd(w)}>{t('Дополнить')}</button>{onFind&&<button className="text-button" onClick={()=>onFind(w)}>{t('Найти в общей базе')}</button>}</div></td>
 </tr>)}</tbody></table></div>}
