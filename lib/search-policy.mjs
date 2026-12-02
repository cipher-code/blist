import {participantBenefits} from './participant-levels.mjs';
export const SEARCH_DAILY_LIMIT=30;
export const SEARCH_LIMIT_MESSAGE='Дневной лимит поисков исчерпан. Повторите завтра по времени Израиля.';
// Each category is capped per worker and company. Hidden/deleted records cannot earn points.
export const contributionScore=`(
 (SELECT count(*) FROM bl_workers w WHERE w.creator=c.id AND w.deleted=0 AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.company=c.id AND e.kind='new' AND e.status='approved'))
 + (SELECT count(DISTINCT e.worker) FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE e.company=c.id AND e.status='approved' AND w.deleted=0 AND length(trim(e.description))>=200 AND length(trim(e.title))>=10 AND e.event_date IS NOT NULL)
 + (SELECT count(DISTINCT e.worker) FROM bl_urgent_comments x JOIN bl_entries e ON e.id=x.entry JOIN bl_workers w ON w.id=e.worker WHERE x.company=c.id AND x.company<>e.company AND x.useful=1 AND e.status='approved' AND w.deleted=0)
 + (SELECT count(DISTINCT e.worker) FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE e.company=c.id AND e.status='approved' AND w.deleted=0 AND EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted' AND julianday(s.reviewed)>=julianday(coalesce(e.approved,e.created)) AND julianday(s.reviewed)-julianday(coalesce(e.approved,e.created))<=30))
)`;
export const firstPublicationSql="EXISTS(SELECT 1 FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE e.company=c.id AND e.status='approved' AND w.deleted=0)";
export async function companyBenefits(DB,id){const row=await DB.prepare(`SELECT c.status,${contributionScore} contributions,${firstPublicationSql} first_publication FROM bl_companies c WHERE c.id=?`).bind(id).first();return {...participantBenefits(row?.contributions||0,row?.status==='active'),firstPublication:row?.status==='active'&&!!row?.first_publication}}
