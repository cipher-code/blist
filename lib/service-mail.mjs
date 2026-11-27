const BASE='https://mail.simbridge24.com',MAIL='urn:ietf:params:jmap:mail',SUB='urn:ietf:params:jmap:submission';
export const mailConfigured=env=>!!env.BLIST_MAIL_PASSWORD;
export async function sendServiceMail(env,{to,subject,text}){
 const from='blist@moventis.co.il';
 if(!mailConfigured(env))throw new Error('Mail unavailable');
 const headers={'authorization':'Basic '+btoa(from+':'+env.BLIST_MAIL_PASSWORD),'content-type':'application/json'};
 const sessionResponse=await fetch(BASE+'/.well-known/jmap',{headers,signal:AbortSignal.timeout(15000)});
 if(!sessionResponse.ok)throw new Error('Mail authentication failed');
 const session=await sessionResponse.json(),accountId=session.primaryAccounts?.[MAIL];
 if(!accountId||session.apiUrl!==BASE+'/jmap/')throw new Error('Mail configuration invalid');
 const call=async(method,args)=>{
  const response=await fetch(session.apiUrl,{method:'POST',headers,body:JSON.stringify({using:['urn:ietf:params:jmap:core',MAIL,SUB],methodCalls:[[method,{accountId,...args},'c']]}),signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error('Mail service unavailable');
  const result=(await response.json()).methodResponses?.[0];
  if(result?.[0]!==method||Object.keys(result[1].notCreated||{}).length)throw new Error('Mail operation failed');
  return result[1];
 };
 const identities=await call('Identity/get',{}),identity=identities.list.find(i=>i.email===from);
 if(!identity)throw new Error('Mail sender missing');
 const boxes=await call('Mailbox/get',{properties:['id','role']}),drafts=boxes.list.find(m=>m.role==='drafts');
 if(!drafts)throw new Error('Mail drafts folder missing');
 const email=await call('Email/set',{create:{message:{mailboxIds:{[drafts.id]:true},keywords:{$draft:true},from:[{name:'BList',email:from}],to:[{email:to}],subject,textBody:[{partId:'text',type:'text/plain'}],bodyValues:{text:{value:text}}}}});
 // Submission is attempted once. An uncertain network result is never retried here.
 const submitted=await call('EmailSubmission/set',{create:{send:{emailId:email.created.message.id,identityId:identity.id}},onSuccessUpdateEmail:{'#send':{'keywords/$draft':null}}});
 return submitted.created.send.id;
}
