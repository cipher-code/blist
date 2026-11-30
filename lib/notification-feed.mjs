export async function notificationFeed(q,company,admin){
 const rows=await q.all('SELECT * FROM bl_notifications WHERE company=? ORDER BY created DESC,id DESC LIMIT 200',company),ids=new Set(),comments=new Set();
 const parsed=rows.map(row=>{let body={};try{body=JSON.parse(row.body)}catch{}if(body.entryId)ids.add(body.entryId);for(const id of body.entryIds||[])if(typeof id==='string')ids.add(id);if(body.commentId)comments.add(body.commentId);return {...row,parsed:body}});
 const records=ids.size?await q.all("SELECT e.id,e.worker,e.title,e.description,e.event_date,e.urgent,e.urgent_reason,e.urgent_until,w.name,w.phone,coalesce(c.name,'BList') company_name,EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted') settled FROM bl_entries e JOIN bl_workers w ON w.id=e.worker LEFT JOIN bl_companies c ON c.id=e.company WHERE e.id IN (SELECT value FROM json_each(?)) AND e.status='approved' AND w.deleted=0",JSON.stringify([...ids])):[];
 const details=new Map(records.map(r=>[r.id,r]));
 const notes=comments.size?await q.all("SELECT x.id,x.entry,x.body,x.anonymous,CASE WHEN x.anonymous=1 THEN 'Анонимная компания' ELSE coalesce(c.name,'BList') END company_name,CASE WHEN ?=1 AND x.anonymous=1 THEN c.name ELSE NULL END author_name FROM bl_urgent_comments x LEFT JOIN bl_companies c ON c.id=x.company JOIN bl_entries e ON e.id=x.entry JOIN bl_workers w ON w.id=e.worker WHERE x.id IN (SELECT value FROM json_each(?)) AND e.status='approved' AND w.deleted=0",admin?1:0,JSON.stringify([...comments])):[];
 const noteMap=new Map(notes.map(n=>[n.id,n]));
 return parsed.map(({parsed,...row})=>({...row,records:[...new Set([parsed.entryId,...(parsed.entryIds||[])].filter(Boolean))].map(id=>details.get(id)).filter(Boolean),comment:noteMap.get(parsed.commentId)||null}));
}
