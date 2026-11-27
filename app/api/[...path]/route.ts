import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {simpleHandle} from '../../../lib/blist.mjs';
import {getGoogleUser,googleAuthRoute} from '../../../lib/google-auth.mjs';
import {emailAuthRoute} from '../../../lib/email-auth.mjs';
export const dynamic='force-dynamic';
async function route(req:Request){
 const email=await emailAuthRoute(req,env);if(email)return email;
 const auth=await googleAuthRoute(req,env);if(auth)return auth;
 // Activate only after Google's client is configured. Once selected, missing
 // Google credentials must never silently switch back to another provider.
 let user;
 if(env.BLIST_AUTH_PROVIDER==='google')user=await getGoogleUser(req,env);
 else {const legacy=await getChatGPTUser();user=legacy?{id:legacy.userId,email:legacy.email}:null}
 return simpleHandle(req,env,user);
}
export {route as GET,route as POST};
