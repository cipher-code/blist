// Phone validation shared by the spreadsheet preview and the server.
export function invitationPhone(value){
 let n=String(value??'').trim();
 if(!n||/[a-zа-яא-ת]/i.test(n)||!/^[+\d\s().-]+$/.test(n))return null;
 n=n.replace(/\D/g,'');if(n.startsWith('00'))n=n.slice(2);
 if(/^0[2-9]\d{7,8}$/.test(n))n='972'+n.slice(1);
 // Excel frequently drops the initial Israeli zero.
 else if(/^[5-9]\d{8}$/.test(n))n='972'+n;
 return /^[1-9]\d{7,14}$/.test(n)?'+'+n:null;
}
export const israelMobilePrefixes=Array.from({length:10},(_,i)=>'05'+i);
export function israelSmsPhone(value,prefix=''){
 const phone=invitationPhone(value);
 if(!phone||!/^\+9725\d{8}$/.test(phone))return null;
 if(prefix&&(!israelMobilePrefixes.includes(prefix)||'0'+phone.slice(4,6)!==prefix))return null;
 return phone;
}
export function invitationRows(rows,phoneColumn,nameColumn=-1,hasHeader=true){
 const seen=new Set(),items=[];let invalid=0,duplicates=0;
 for(const [i,row] of rows.entries()){
  if(hasHeader&&i===0||row.every(v=>v==null||String(v).trim()===''))continue;
  const phone=invitationPhone(row[phoneColumn]);if(!phone){invalid++;continue}
  if(seen.has(phone)){duplicates++;continue}seen.add(phone);
  items.push({phone,name:String(row[nameColumn]??'').trim().slice(0,150),row:i+1});
 }
 return {items,invalid,duplicates};
}
export function checkWorkbookArchive(buffer){
 const v=new DataView(buffer),size=v.byteLength;
 const reject=()=>{throw new Error('Файл Excel повреждён или превышает допустимый размер')};
 let end=-1;for(let p=size-22;p>=Math.max(0,size-65557);p--)if(v.getUint32(p,true)===0x06054b50){end=p;break}
 if(end<0)reject();const count=v.getUint16(end+10,true),offset=v.getUint32(end+16,true),length=v.getUint32(end+12,true);
 if(count>1000||offset+length>end||v.getUint16(end+4,true)||v.getUint16(end+6,true))reject();
 let p=offset,total=0;for(let i=0;i<count;i++){
  if(p+46>size||v.getUint32(p,true)!==0x02014b50)reject();
  total+=v.getUint32(p+24,true);if(total>30*1024*1024||v.getUint16(p+8,true)&1)reject();
  p+=46+v.getUint16(p+28,true)+v.getUint16(p+30,true)+v.getUint16(p+32,true);
 }if(p!==offset+length)reject();return true;
}
