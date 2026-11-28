import {readBodyBytes} from './security.mjs';
export async function uploadMaterial({req,env,q,entry,user,error,uuid,sha,now,checkPublicationText}){
 if(!env.BUCKET)error('Хранилище файлов недоступно',503);
 if(Number(req.headers.get('content-length')||0)>6000000)error('Файл больше 5 МБ',413);
 const bounded=new Request(req.url,{method:req.method,headers:req.headers,body:await readBodyBytes(req,6000000)});
 const form=await bounded.formData(),files=form.getAll('file'),f=files[0];
 if(files.length!==1||!(f instanceof File)||!f.size||f.size>5*1024*1024)error('Выберите один файл до 5 МБ');
 if(!['application/pdf','image/png','image/jpeg','text/plain'].includes(f.type))error('Разрешены PDF, PNG, JPG и TXT');
 const photo=f.type.startsWith('image/');
 if(photo&&f.size>200000)error('Фото должно быть сжато до 200 КБ',413);
 if(photo&&await q.one("SELECT m.id FROM bl_materials m JOIN bl_entries e ON e.id=m.entry WHERE e.worker=? AND m.type IN ('image/png','image/jpeg') LIMIT 1",entry.worker))error('У работника уже есть фото. Можно загрузить только одно.',409);
 if((await q.one('SELECT count(*) AS n FROM bl_materials WHERE entry=?',entry.id)).n>=10)error('Не более 10 файлов');
 checkPublicationText(f.name);const bytes=await f.arrayBuffer(),data=new Uint8Array(bytes);
 if(f.type==='application/pdf'&&new TextDecoder().decode(data.slice(0,5))!=='%PDF-')error('Не удалось прочитать PDF.');
 if(photo){const jpeg=data[0]===255&&data[1]===216&&data[2]===255,png=[137,80,78,71,13,10,26,10].every((b,i)=>data[i]===b);if(f.type==='image/jpeg'?!jpeg:!png)error('Не удалось прочитать фото. Выберите JPG или PNG.')}
 if(f.type==='text/plain')checkPublicationText(new TextDecoder().decode(bytes));
 const fid=uuid(),hash=await sha(bytes);
 // Reserve the worker's photo slot before uploading. The unique column prevents
 // simultaneous requests, including uploads through different company reports.
 const inserted=await q.run('INSERT INTO bl_materials (id,entry,company,name,type,size,hash,created,photo_worker) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(photo_worker) DO NOTHING',fid,entry.id,user.id,f.name.slice(0,150),f.type,f.size,hash,now(),photo?entry.worker:null);
 if(!inserted.meta.changes)error('У работника уже есть фото. Можно загрузить только одно.',409);
 try{await env.BUCKET.put(fid,bytes,{httpMetadata:{contentType:f.type}})}catch(e){await q.run('DELETE FROM bl_materials WHERE id=?',fid);try{await env.BUCKET.delete?.(fid)}catch{}throw e}
 return {ok:true};
}
