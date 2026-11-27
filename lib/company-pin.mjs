const valid=v=>typeof v==='string'&&/^(?:\d{4}|\d{6})$/.test(v);
export async function pinHash(pin,salt){const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);return Array.from(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt:new TextEncoder().encode(salt),iterations:100000,hash:'SHA-256'},key,256)),b=>b.toString(16).padStart(2,'0')).join('')}
export async function checkPin(q,company,pin,error){
 const row=await q.one('SELECT * FROM bl_company_pins WHERE company=?',company);
 if(!row)error('Сначала задайте PIN в «Настройки → Безопасность»',403);
 if(pin==null||pin==='')error('Подтвердите действие PIN-кодом',403,{actionPinRequired:true,pinDigits:row.digits||6});
 const now=Date.now();if(row.locked_until>now)error('Слишком много попыток PIN. Повторите через 15 минут.',429);
 await q.run('UPDATE bl_company_pins SET attempts=CASE WHEN locked_until>0 THEN 1 ELSE attempts+1 END,locked_until=CASE WHEN locked_until>0 THEN 0 ELSE locked_until END WHERE company=?',company);
 const counter=await q.one('SELECT attempts FROM bl_company_pins WHERE company=?',company);
 if(counter.attempts>5){await q.run('UPDATE bl_company_pins SET locked_until=? WHERE company=?',now+900000,company);error('Слишком много попыток PIN. Повторите через 15 минут.',429)}
 const actual=valid(pin)?await pinHash(pin,row.salt):'';
 let mismatch=actual.length^row.hash.length;for(let i=0;i<row.hash.length;i++)mismatch|=(actual.charCodeAt(i)||0)^row.hash.charCodeAt(i);
 if(mismatch)error('Неверный PIN компании',403);
 await q.run('UPDATE bl_company_pins SET attempts=0,locked_until=0 WHERE company=?',company);
}
export async function savePin(q,company,body,error){
 if(typeof body.pin!=='string'||!/^\d{4}$/.test(body.pin))error('PIN должен содержать ровно 4 цифры');
 if(body.pin!==body.confirmPin)error('PIN-коды не совпадают');
 if(await q.one('SELECT company FROM bl_company_pins WHERE company=?',company))await checkPin(q,company,body.oldPin,error);
 const salt=crypto.randomUUID(),hash=await pinHash(body.pin,salt);
 await q.run('INSERT INTO bl_company_pins (company,salt,hash,digits) VALUES (?,?,?,4) ON CONFLICT(company) DO UPDATE SET salt=excluded.salt,hash=excluded.hash,digits=4,attempts=0,locked_until=0',company,salt,hash);
}
