import {env} from 'cloudflare:workers';
import {getChatGPTUser} from '../chatgpt-auth';
import {handleMcp} from '../../lib/blist.mjs';
export const dynamic='force-dynamic';
export async function POST(req:Request){const user=await getChatGPTUser();return handleMcp(req,env,user?{id:user.userId,email:user.email}:null)}
