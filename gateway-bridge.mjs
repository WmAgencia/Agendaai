import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
const base='https://wa-akg-production-f9f0.up.railway.app',env=process.env;
const sid=/^agenda-ai-[A-Za-z0-9-]{1,64}$/, jid=/^[1-9]\d{7,14}@s\.whatsapp\.net$/;
let cached='',pending=null;
function equal(a,b){const x=Buffer.from(String(a||'')),y=Buffer.from(String(b||''));return y.length>=32&&x.length===y.length&&timingSafeEqual(x,y)}
async function login(){
 const email=env.WA_ADMIN_EMAIL,password=env.WA_ADMIN_PASSWORD;if(!email?.includes('@')||!password||password.length<12)throw Error('Credentials unavailable');
 const cookies=new Map(),harvest=r=>{for(const raw of r.headers.getSetCookie()){const pair=raw.split(';')[0],i=pair.indexOf('=');if(i>0)cookies.set(pair.slice(0,i),pair.slice(i+1))}},cookie=()=>[...cookies].map(([k,v])=>k+'='+v).join('; ');
 const csrf=await fetch(base+'/api/auth/csrf',{redirect:'error',signal:AbortSignal.timeout(8500)});if(!csrf.ok)throw Error('CSRF unavailable');harvest(csrf);
 const token=(await csrf.json()).csrfToken;if(!token)throw Error('CSRF missing');
 const auth=await fetch(base+'/api/auth/callback/credentials',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded',Cookie:cookie(),Origin:base},body:new URLSearchParams({email,password,csrfToken:token,callbackUrl:base+'/dashboard',json:'true'}),signal:AbortSignal.timeout(12000)});harvest(auth);if(auth.status>=400||/error=|\/error\b/i.test(auth.headers.get('location')||''))throw Error('Login rejected');
 const r=await fetch(base+'/api/user/api-key',{headers:{Cookie:cookie(),Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(9500)});if(!r.ok)throw Error('Key unavailable');const k=(await r.json())?.data?.apiKey;if(!/^wag_[A-Za-z0-9_-]{20,}$/.test(k||''))throw Error('Existing key unavailable');return k;
}
async function key(){if(cached)return cached;if(!pending)pending=login().then(k=>(cached=k)).finally(()=>pending=null);return pending}
function json(res,status,x){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(x))}
async function read(req,limit=1200000){let n=0,buf=[];for await(const x of req){n+=x.length;if(n>limit)throw Error('Body too large');buf.push(x)}return Buffer.concat(buf)}
function allowed(parts,method,body){const [api,kind,session,extra,action]=parts;if(api!=='api')return false;
 if(kind==='sessions'&&parts.length===2){if(method==='GET')return true;if(method!=='POST')return false;try{const x=JSON.parse(body);return sid.test(x.sessionId)&&x.name===x.sessionId}catch{return false}}
 if(kind==='media'&&parts.length===3&&method==='GET')return /^agenda-ai-[A-Za-z0-9-]+\.(png|jpg|jpeg|webp)$/i.test(session);
 if(!sid.test(session))return false;
 if(kind==='sessions')return (method==='GET'&&((parts.length===3)||parts.length===4&&extra==='qr'))||(method==='POST'&&parts.length===4&&['start','logout'].includes(extra));
 if(kind==='webhooks'&&parts.length===3){if(method==='GET')return true;if(method!=='POST')return false;try{const x=JSON.parse(body);return x.url==='https://agenda-ai-production-8b89f5a3.up.railway.app/api/webhooks/wa-akg'&&Array.isArray(x.events)&&x.events.every(e=>['message.received','connection.update'].includes(e))&&typeof x.secret==='string'&&x.secret.length>=32}catch{return false}}
 if(kind==='contacts'&&method==='GET')return parts.length===3;
 if(kind==='chat'&&method==='POST'&&parts.length===4&&extra==='check'){try{const b=JSON.parse(body);return Array.isArray(b.numbers)&&b.numbers.length===1&&/^[1-9]\d{7,14}$/.test(b.numbers[0])}catch{return false}}
 if(kind==='chat'&&method==='GET')return parts.length===3||parts.length===4&&(jid.test(extra)||/^\d{5,24}@lid$/.test(extra)||/^[1-9]\d{7,14}@c\.us$/.test(extra));
 if(kind==='messages'&&method==='POST'&&parts.length===5&&jid.test(extra))return ['send','interactive','media'].includes(action);
 return false;
}
async function forward(path,method,body,contentType){async function run(k){return fetch(base+path,{method,headers:{'X-API-Key':k,Accept:'application/json',...(body?.length?{'Content-Type':contentType||'application/json'}:{})},body:body?.length?body:undefined,redirect:'error',signal:AbortSignal.timeout(25000)})}let r=await run(await key());if(r.status===401){cached='';r=await run(await key())}return r}
const server=http.createServer(async(req,res)=>{try{
 const u=new URL(req.url,'http://localhost');if(u.pathname==='/health'&&req.method==='GET'){try{const r=await forward('/api/sessions','GET');if(!r.ok)throw Error();return json(res,200,{status:'ok',gateway:'authenticated'})}catch{return json(res,503,{status:'unavailable'})}}
 if(!equal(req.headers['x-api-key'],env.BRIDGE_TOKEN))return json(res,401,{error:'Unauthorized'});
 if(u.hash)return json(res,400,{error:'Invalid path'});const parts=u.pathname.split('/').slice(1).map(decodeURIComponent);if(parts.some(x=>x.includes('/')||x.includes('\\')||x==='.'||x==='..'))return json(res,400,{error:'Invalid path'});
 const method=req.method,body=method==='POST'?await read(req):null;if(!allowed(parts,method,body))return json(res,403,{error:'Scope denied'});
 let query='';if(parts[1]==='contacts'){const q=u.searchParams.get('search');if(!q||!/^[1-9]\d{7,14}$/.test(q)||[...u.searchParams.keys()].some(k=>!['search','limit'].includes(k)))return json(res,400,{error:'Invalid contact lookup'});query='?search='+encodeURIComponent(q)+'&limit=all'}else if(u.search)return json(res,400,{error:'Invalid path'});const path='/'+parts.map(encodeURIComponent).join('/')+query,r=await forward(path,method,body,req.headers['content-type']);
 if(parts[1]==='media'&&r.ok){const type=(r.headers.get('content-type')||'').split(';')[0];if(!['image/png','image/jpeg','image/webp'].includes(type))return json(res,502,{error:'Invalid media'});let n=0,buf=[];for await(const x of r.body){n+=x.length;if(n>675000)return json(res,413,{error:'Media too large'});buf.push(x)}res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(Buffer.concat(buf))}
 const data=await r.json().catch(()=>null);if(!data||!r.ok)return json(res,r.status===404?404:r.status===401?502:r.status>=400&&r.status<500?r.status:502,{status:false,error:'Gateway request failed'});
 if(parts[1]==='contacts'){const phone=u.searchParams.get('search'),valid=x=>x===phone+'@s.whatsapp.net'||x===phone+'@c.us';return json(res,200,{status:true,data:(Array.isArray(data.data)?data.data:[]).filter(x=>[x.jid,x.remoteJidAlt].some(valid)).map(x=>({jid:x.jid,lid:x.lid,remoteJidAlt:x.remoteJidAlt}))})}
 if(parts[1]==='sessions'&&parts.length===2&&method==='GET')return json(res,200,{status:true,data:(Array.isArray(data.data)?data.data:[]).filter(x=>sid.test(x.sessionId||''))});
 return json(res,r.status,data)
}catch(e){console.error('Agenda bridge request failed',e?.name||'Error');return json(res,502,{error:'Gateway unavailable'})}});
server.listen(Number(env.PORT||8080),'0.0.0.0',()=>console.log('Agenda gateway bridge listening'));
