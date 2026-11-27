import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../../chatgpt-auth';
import {simpleHandle} from '../../../lib/blist.mjs';
export const dynamic='force-dynamic';
async function route(req:Request){const user=await getChatGPTUser();return simpleHandle(req,env,user?{id:user.userId,email:user.email}:null)}
export {route as GET,route as POST};
