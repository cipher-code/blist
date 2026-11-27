export const MAX_PHOTO_BYTES=200000;
export async function compressPhoto(source:HTMLCanvasElement):Promise<File>{
 const canvas=document.createElement('canvas');canvas.width=source.width;canvas.height=source.height;
 if(!canvas.width||!canvas.height)throw new Error('Дождитесь загрузки фото');
 for(let scale=0;scale<12;scale++){
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Не удалось обработать фото');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(source,0,0,canvas.width,canvas.height);
  for(const quality of [.86,.74,.62,.50,.38]){
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
   if(blob&&blob.size<=MAX_PHOTO_BYTES)return new File([blob],'photo.jpg',{type:'image/jpeg'});
  }
  canvas.width=Math.max(1,Math.floor(canvas.width*.78));canvas.height=Math.max(1,Math.floor(canvas.height*.78));
 }
 throw new Error('Не удалось сжать фото до 200 КБ');
}
