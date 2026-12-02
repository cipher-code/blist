import {redirect,notFound} from 'next/navigation';
export default async function Invitation({params}:{params:Promise<{token:string}>}){
 const {token}=await params;if(!/^[A-Za-z0-9_-]{22}$/.test(token))notFound();
 redirect('/?invite='+encodeURIComponent(token));
}
