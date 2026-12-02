import {test} from 'node:test';import assert from 'node:assert/strict';
import {invitationPhone,invitationRows,checkWorkbookArchive,israelSmsPhone} from '../lib/sms-import.mjs';
test('spreadsheet preview maps columns, normalizes Excel numeric phones and removes duplicates',()=>{
 const r=invitationRows([['Company','Phone'],['A','050-111-2233'],['B',501112233],['C','+972501112233'],['D','invalid'],['E','+1 (202) 555-0123'],[null,null]],1,0,true);
 assert.deepEqual(r.items.map(x=>x.phone),['+972501112233','+12025550123']);assert.equal(r.duplicates,2);assert.equal(r.invalid,1);assert.equal(r.items[0].name,'A');
 assert.equal(invitationPhone('0501112233 ext 12'),null);assert.equal(invitationPhone('0'),null);assert.equal(invitationPhone('00972501112233'),'+972501112233');
});
test('archive preflight rejects malformed and oversized expanded ZIP data',()=>{
 assert.throws(()=>checkWorkbookArchive(new ArrayBuffer(12)));
 const b=new ArrayBuffer(68),v=new DataView(b);v.setUint32(0,0x02014b50,true);v.setUint32(46,0x06054b50,true);v.setUint16(56,1,true);v.setUint32(58,46,true);
 assert.equal(checkWorkbookArchive(b),true);v.setUint32(24,100*1024*1024,true);assert.throws(()=>checkWorkbookArchive(b));
});

test('SMS recipient prefixes normalize local, international and Excel numbers and reject other destinations',()=>{
 for(const value of ['0531112233','+972531112233','00972531112233',531112233])assert.equal(israelSmsPhone(value,'053'),'+972531112233');
 for(const value of ['+12025550123','+97221112222','053111223','+9725311122339','+97253111223x',''])assert.equal(israelSmsPhone(value),null);
 assert.equal(israelSmsPhone('0531112233','050'),null);assert.equal(israelSmsPhone('0531112233','+972'),null);
});
