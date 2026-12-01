export const SEARCH_DAILY_LIMIT=30;
export const SEARCH_LIMIT_MESSAGE='Дневной лимит поисков исчерпан. Повторите завтра по времени Израиля.';
export async function companyBenefits(DB,id){const row=await DB.prepare('SELECT participant FROM bl_company_admin WHERE company=?').bind(id).first();const participant=row?.participant===1;return {participant,searchLimit:participant?50:30,urgentLimit:participant?2:1}}
