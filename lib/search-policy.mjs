import {participantBenefits} from './participant-levels.mjs';
export const SEARCH_DAILY_LIMIT=30;
export const SEARCH_LIMIT_MESSAGE='Дневной лимит поисков исчерпан. Повторите завтра по времени Израиля.';
export async function companyBenefits(DB,id){const row=await DB.prepare("SELECT c.status,(SELECT count(*) FROM bl_workers w WHERE w.creator=c.id AND w.deleted=0 AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.company=c.id AND e.kind='new' AND e.status='approved')) contributions FROM bl_companies c WHERE c.id=?").bind(id).first();return participantBenefits(row?.contributions||0,row?.status==='active')}
