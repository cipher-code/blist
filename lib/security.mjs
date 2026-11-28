const reject=(message,status)=>{throw Object.assign(new Error(message),{status})};
export function checkMutationOrigin(req){
 if(!['POST','PUT','PATCH','DELETE'].includes(req.method))return;
 const origin=req.headers.get('origin');
 if(req.headers.get('sec-fetch-site')==='cross-site'||origin&&origin!==new URL(req.url).origin)reject('Недопустимый источник запроса',403);
}
export async function readBodyBytes(req,max=350000){
 if(Number(req.headers.get('content-length')||0)>max)reject('Слишком большой запрос',413);
 const reader=req.body?.getReader();let size=0;const chunks=[];
 if(reader)try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();reject('Слишком большой запрос',413)}chunks.push(value)}}finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;for(const part of chunks){bytes.set(part,offset);offset+=part.length}
 return bytes;
}
export async function readJsonBody(req,max=350000){
 const bytes=await readBodyBytes(req,max);
 let body;try{body=JSON.parse(new TextDecoder().decode(bytes)||'{}')}catch{reject('Неверный формат запроса',400)}
 if(!body||typeof body!=='object'||Array.isArray(body))reject('Неверный формат запроса',400);
 return body;
}
export function securityPolicy(nonce){
 return "default-src 'self'; script-src 'self' 'nonce-"+nonce+"' 'strict-dynamic'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; upgrade-insecure-requests";
}
export function secureResponse(response,request,nonce){
 const result=new Response(response.body,response),h=result.headers;
 h.set('X-Content-Type-Options','nosniff');h.set('X-Frame-Options','DENY');
 h.set('Referrer-Policy','no-referrer');h.set('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=()');
 if(new URL(request.url).protocol==='https:')h.set('Strict-Transport-Security','max-age=31536000');
 if(nonce)h.set('Content-Security-Policy',securityPolicy(nonce));
 else h.set('Content-Security-Policy',securityPolicy('blocked'));
 if(new URL(request.url).pathname.startsWith('/api/')||h.get('content-type')?.includes('text/html'))h.set('Cache-Control','no-store');
 return result;
}
