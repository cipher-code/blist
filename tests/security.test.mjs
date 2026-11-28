import test from 'node:test';
import assert from 'node:assert/strict';
import {readJsonBody,checkMutationOrigin,secureResponse,securityPolicy} from '../lib/security.mjs';
test('JSON parser rejects oversized chunked requests and non-object payloads',async()=>{
 const req=(body)=>new Request('https://blist.moventis.co.il/api/apply',{method:'POST',body});
 await assert.rejects(()=>readJsonBody(req('x'.repeat(101)),100),e=>e.status===413);
 for(const body of ['null','[]','1','"text"','{'])await assert.rejects(()=>readJsonBody(req(body)),e=>e.status===400);
 assert.deepEqual(await readJsonBody(req('{"name":"Test"}')),{name:'Test'});
});
test('cross-site mutations fail even without Origin; same-origin works',()=>{
 const req=headers=>new Request('https://blist.moventis.co.il/api/apply',{method:'POST',headers});
 for(const headers of [{'origin':'https://evil.test'},{'sec-fetch-site':'cross-site'}])assert.throws(()=>checkMutationOrigin(req(headers)),e=>e.status===403);
 assert.doesNotThrow(()=>checkMutationOrigin(req({'origin':'https://blist.moventis.co.il'})));
});
test('security headers preserve cookies, redirects and private response caching',()=>{
 const req=new Request('https://blist.moventis.co.il/api/auth/test');
 const response=secureResponse(new Response(null,{status:303,headers:{location:'/', 'set-cookie':'test=1; Secure; HttpOnly'}}),req);
 assert.equal(response.status,303);assert.equal(response.headers.get('location'),'/');assert.match(response.headers.get('set-cookie'),/HttpOnly/);
 assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(response.headers.get('x-frame-options'),'DENY');assert.equal(response.headers.get('x-content-type-options'),'nosniff');
 assert.match(response.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.match(response.headers.get('strict-transport-security'),/31536000/);
});

test('CSP uses per-request nonce without unsafe inline JavaScript',()=>{
 const policy=securityPolicy('random-request-nonce');assert.match(policy,/script-src 'self' 'nonce-random-request-nonce' 'strict-dynamic'/);
 assert.ok(!policy.split(';').find(x=>x.trim().startsWith('script-src')).includes('unsafe-inline'));
});
