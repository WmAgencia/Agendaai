import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {timingSafeEqual,randomBytes,createHmac} from 'node:crypto';
import pg from 'pg';
const {Pool}=pg, env=process.env, port=Number(env.PORT||8080);
const html=await readFile(new URL('./index.html',import.meta.url));
const loginHtml=await readFile(new URL('./login.html',import.meta.url));
const pool=env.DATABASE_URL?new Pool({connectionString:env.DATABASE_URL,max:4,connectionTimeoutMillis:5000,idleTimeoutMillis:10000}):null;
const empty=()=>({clients:[],patients:[],sessions:[],log:[],history:[]});
const configured=Boolean(env.WAKG_BASE_URL&&env.WAKG_API_KEY);
const json=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(data))};

function presentationRecords(now=new Date()){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));
 const base=parts.year+'-'+parts.month+'-'+parts.day;
 const day=n=>{const d=new Date(base+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)};
 const specs=[
 ['Dra. Helena Martins','Psicologia clínica',150,['Mariana Azevedo','Lucas Ribeiro','Beatriz Nogueira','Rafael Monteiro','Camila Duarte','Pedro Almeida','Isabela Mendes','Gabriel Costa']],
 ['Dr. Rafael Almeida','Psicologia cognitivo-comportamental',180,['Amanda Vieira','Bruno Carvalho','Letícia Ramos','Thiago Moreira','Fernanda Dias','Henrique Lopes','Juliana Cardoso','Matheus Rocha']],
 ['Dra. Marina Costa','Psicologia infantil',160,['Sofia Barbosa','Miguel Ferreira','Laura Campos','Arthur Lima','Alice Gomes','Heitor Teixeira','Clara Freitas','Davi Martins']],
 ['Dra. Lívia Andrade','Psicologia e bem-estar',200,['Patrícia Melo','Felipe Santos','Carolina Pires','Gustavo Neves','Renata Castro','Daniel Torres','Vanessa Rezende','Eduardo Pinto']]
 ];
 const v=empty();
 specs.forEach(([name,specialty,price,names],j)=>{
  const cid='apresentacao-20261202-c'+(j+1);
  const hours=['09:00','10:00','11:00','14:00','15:00','16:00','18:00'];
  v.clients.push({id:cid,name,specialty:specialty+' · Demonstração',hours:hours.join(','),days:[1,2,3,4,5],duration:50,auto:false,connected:false,fictional:true});
  names.forEach((name,i)=>v.patients.push({id:cid+'-p'+(i+1),client:cid,name,phone:'',whatsappConsent:false,price,fictional:true}));
  for(let offset=-4;offset<=8;offset++){
   const date=day(offset),weekday=new Date(date+'T12:00:00Z').getUTCDay();if(![1,2,3,4,5].includes(weekday))continue;
   const count=offset===0?4:2+((offset+4+j)%3);
   const slots=offset===0?[0,2,4,6]:[0,2,4,6].slice(0,count);
   slots.forEach((slot,i)=>{
    const idx=(offset+4+i+j)%names.length;
    const status=offset<0?(i===count-1&&j%2===1?'expired':'confirmed'):offset===0?['confirmed','confirmed','pending','change'][i]:['confirmed','pending','pending','confirmed'][(i+j+offset)%4];
    const modality=status==='confirmed'?(i%2===0?'online':'presencial'):status==='change'?'presencial':null;
    v.sessions.push({id:cid+'-s'+(offset+4)+'-'+i,client:cid,patient:cid+'-p'+(idx+1),date,time:hours[slot],status,paid:offset<0&&status==='confirmed'&&((i+j)%4!==0),reminded:status==='confirmed'||status==='change',version:1,modality,modalityVersion:modality?1:null,fictional:true});
   });
  }
 });
 return v;
}
async function seedPresentationOnce(){
 const conn=await pool.connect();try{
  await conn.query('BEGIN');
  await conn.query("CREATE TABLE IF NOT EXISTS agenda_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const current=await conn.query("SELECT state FROM agenda_workspace WHERE id='main' FOR UPDATE");
  const key='presentation-2026-12-02-v1';
  const done=await conn.query('SELECT 1 FROM agenda_migrations WHERE name=$1',[key]);
  if(!done.rowCount){
   const data=current.rows[0].state,seed=presentationRecords();
   for(const k of ['clients','patients','sessions']){const ids=new Set(data[k].map(x=>x.id));data[k].push(...seed[k].filter(x=>!ids.has(x.id)))}
   if(!validState(data))throw Error('Registros de apresentação inválidos');
   await conn.query("UPDATE agenda_workspace SET state=$1::jsonb, revision=revision+1, updated_at=now() WHERE id='main'",[JSON.stringify(data)]);
   await conn.query('INSERT INTO agenda_migrations(name) VALUES($1)',[key]);
   await conn.query('COMMIT');
   console.log('Agenda AI presentation records added: '+seed.clients.length+' clients, '+seed.patients.length+' patients, '+seed.sessions.length+' appointments');
  }else await conn.query('COMMIT');
 }catch(e){await conn.query('ROLLBACK');throw e}finally{conn.release()}
}

let init;async function initDB(){if(!pool)throw Error('Banco não configurado');if(!init)init=(async()=>{await pool.query("CREATE TABLE IF NOT EXISTS agenda_workspace (id text PRIMARY KEY, state jsonb NOT NULL, revision bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now())");await pool.query("CREATE TABLE IF NOT EXISTS agenda_auth_sessions (token_hash text PRIMARY KEY, expires_at timestamptz NOT NULL)");await pool.query("INSERT INTO agenda_workspace(id,state) VALUES ('main',$1::jsonb) ON CONFLICT DO NOTHING",[JSON.stringify(empty())]);await seedPresentationOnce();})().catch(e=>{init=null;throw e});await init}
async function state(){await initDB();const r=await pool.query("SELECT state,revision FROM agenda_workspace WHERE id='main'");return {state:r.rows[0].state,revision:Number(r.rows[0].revision)}}
async function readJSON(req){if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Error('Content-Type inválido');let bytes=0;const chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>1024000)throw Error('Limite de dados excedido');chunks.push(chunk)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(x),str=(x,n=200)=>typeof x==='string'&&x.length<=n,clock=x=>typeof x==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x),date=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!isNaN(Date.parse(x+'T12:00:00-03:00'))&&new Date(x+'T12:00:00Z').toISOString().slice(0,10)===x;
const stamp=s=>Date.parse(s.date+'T'+s.time+':00-03:00');
function validState(v){if(!v||typeof v!=='object'||!['clients','patients','sessions','log','history'].every(k=>Array.isArray(v[k])&&v[k].length<=5000))return false;const cs=new Map(),ps=new Map(),ss=new Set(),byClient=new Map();for(const c of v.clients){if(!c||!id(c.id)||cs.has(c.id)||!str(c.name,80)||!c.name.trim()||!str(c.specialty,100)||!str(c.hours,400)||!c.hours.split(',').every(clock)||!Array.isArray(c.days)||!c.days.length||!c.days.every(d=>Number.isInteger(d)&&d>=0&&d<=6)||!Number.isInteger(c.duration)||c.duration<15||c.duration>180||typeof c.auto!=='boolean')return false;cs.set(c.id,c)}
for(const p of v.patients){if(!p||!id(p.id)||ps.has(p.id)||!cs.has(p.client)||!str(p.name,80)||!p.name.trim()||!str(p.phone,20)||!(p.phone===''||/^55[1-9]\d{9,10}$/.test(p.phone))||!Number.isFinite(p.price)||p.price<0||p.price>100000)return false;ps.set(p.id,p)}
for(const s of v.sessions){if(!s||!id(s.id)||ss.has(s.id)||!cs.has(s.client)||ps.get(s.patient)?.client!==s.client||!date(s.date)||!clock(s.time)||!['confirmed','pending','change','expired'].includes(s.status)||typeof s.paid!=='boolean'||typeof s.reminded!=='boolean'||!Number.isSafeInteger(s.version)||s.version<1||s.modality&&!['online','presencial'].includes(s.modality)||s.status==='confirmed'&&(!s.modality||s.modalityVersion!==s.version))return false;ss.add(s.id);const t=stamp(s),duration=cs.get(s.client).duration,arr=byClient.get(s.client)||[];arr.push([t,t+duration*60000]);byClient.set(s.client,arr)}
for(const arr of byClient.values()){arr.sort((a,b)=>a[0]-b[0]);for(let i=1;i<arr.length;i++)if(arr[i][0]<arr[i-1][1])return false}
return v.log.every(l=>l&&id(l.id)&&cs.has(l.client)&&str(l.msg,500)&&str(l.time,100))&&v.history.every(h=>h&&id(h.session)&&str(h.from,80)&&str(h.to,80))}
const cookieName='__Host-agenda-session';
function tokenOf(req){const value=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookieName+'='))?.slice(cookieName.length+1);return value&&/^[a-f0-9]{64}$/.test(value)?value:null}
function hashToken(token){return createHmac('sha256',env.ADMIN_PASSWORD).update(token).digest('hex')}
function equal(a,b){const aa=Buffer.from(a),bb=Buffer.from(b);return aa.length===bb.length&&timingSafeEqual(aa,bb)}
async function auth(req){const token=tokenOf(req);if(!token)return false;await initDB();const r=await pool.query('SELECT 1 FROM agenda_auth_sessions WHERE token_hash=$1 AND expires_at>now()',[hashToken(token)]);return r.rowCount===1}
const failed=new Map();function rateKey(req){return req.socket.remoteAddress||'unknown'}function limited(req){const v=failed.get(rateKey(req));return !!v&&v.until>Date.now()&&v.count>=15}function recordFailure(req){const key=rateKey(req),v=failed.get(key);if(!v||v.until<Date.now())failed.set(key,{count:1,until:Date.now()+60000});else v.count++}
setInterval(()=>{for(const [k,v] of failed)if(v.until<Date.now())failed.delete(k)},60000).unref();
function sameOrigin(req){if(req.headers['sec-fetch-site']==='cross-site')return false;const origin=req.headers.origin;if(!origin)return false;try{return new URL(origin).origin==='https://'+req.headers.host}catch{return false}}
function redirect(res,path){res.writeHead(303,{'Location':path,'Cache-Control':'no-store'});res.end()}
function sendPage(res,body){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"});res.end(body)}
function sessionCookie(token,seconds,remember){return cookieName+'='+token+'; Path=/; Secure; HttpOnly; SameSite=Strict'+(remember?'; Max-Age='+seconds:'')}
async function wakg(path,method='GET',body){if(!configured)throw Error('WA-AKG não configurado');const url=new URL(env.WAKG_BASE_URL);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname.endsWith('.railway.internal')))throw Error('URL inválida');if(url.username||url.password||url.search||url.hash)throw Error('URL inválida');const base=url.href.replace(/\/+$/,'').replace(/\/api$/,'')+'/api';const res=await fetch(base+path,{method,headers:{'X-API-Key':env.WAKG_API_KEY,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(15000)});if(!res.ok)throw Object.assign(Error('WA-AKG HTTP '+res.status),{status:res.status});return res.json()}
function qrImage(data){const candidates=[data?.qr,data?.qrcode,data?.qrCode,data?.base64,data?.data?.qr,data?.data?.qrcode,data?.data?.qrCode,data?.data?.base64,data?.data?.qr?.base64,data?.qr?.base64,data?.data];for(let v of candidates){if(typeof v!=='string')continue;if(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v)&&v.length<1000000)return v;if(/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(v)&&v.length<1000000)return 'data:image/png;base64,'+v}return null}
const server=http.createServer(async(req,res)=>{try{const u=new URL(req.url,'http://localhost');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Frame-Options','DENY');res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');res.setHeader('X-Content-Type-Options','nosniff');if(req.method==='GET'&&u.pathname==='/health'){try{await initDB();await pool.query('SELECT 1');if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16)throw Error('login not configured');return json(res,200,{status:'ok',database:'postgres'})}catch{return json(res,503,{status:'unavailable'})}}
if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<16)return json(res,503,{error:'Acesso administrativo não configurado'});
if(req.method==='POST'&&u.pathname==='/api/login'){if(!sameOrigin(req))return json(res,403,{error:'Origem não permitida'});if(limited(req))return json(res,429,{error:'Muitas tentativas. Tente novamente em um minuto.'});let v;try{v=await readJSON(req)}catch{return json(res,400,{error:'Dados inválidos'})}if(typeof v?.username!=='string'||typeof v?.password!=='string'||v.username.length>100||v.password.length>256||!equal(v.username,'admin')||!equal(v.password,env.ADMIN_PASSWORD)){recordFailure(req);return json(res,401,{error:'Usuário ou senha incorretos.'})}await initDB();const token=randomBytes(32).toString('hex'),seconds=v.remember===true?7*86400:12*3600;await pool.query('DELETE FROM agenda_auth_sessions WHERE expires_at<=now()');const previous=tokenOf(req);if(previous)await pool.query('DELETE FROM agenda_auth_sessions WHERE token_hash=$1',[hashToken(previous)]);await pool.query('INSERT INTO agenda_auth_sessions(token_hash,expires_at) VALUES($1,$2)',[hashToken(token),new Date(Date.now()+seconds*1000)]);failed.delete(rateKey(req));res.setHeader('Set-Cookie',sessionCookie(token,seconds,v.remember===true));return json(res,200,{ok:true})}
if(req.method==='POST'&&u.pathname==='/api/logout'){if(!sameOrigin(req))return json(res,403,{error:'Origem não permitida'});const token=tokenOf(req);if(token){await initDB();await pool.query('DELETE FROM agenda_auth_sessions WHERE token_hash=$1',[hashToken(token)])}res.setHeader('Set-Cookie',cookieName+'=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0');return json(res,200,{ok:true})}
const signedIn=await auth(req);
if(req.method==='GET'&&u.pathname==='/login')return signedIn?redirect(res,'/'):sendPage(res,loginHtml);
if(!signedIn){if(req.method==='GET'&&(u.pathname==='/'||u.pathname==='/index.html'))return redirect(res,'/login');return json(res,401,{error:'Sessão expirada. Entre novamente.'})}
if(req.method!=='GET'&&!sameOrigin(req))return json(res,403,{error:'Origem não permitida'});
if(req.method==='GET'&&u.pathname==='/api/status')return json(res,200,{storage:'postgres',whatsappConfigured:configured,automaticReminders:false});
if(u.pathname==='/api/state'){if(req.method==='GET')return json(res,200,await state());if(req.method==='PUT'){let input;try{input=await readJSON(req)}catch{return json(res,400,{error:'Dados inválidos'})}if(!Number.isSafeInteger(input?.revision)||!validState(input?.state))return json(res,400,{error:'Dados inválidos ou horários sobrepostos'});await initDB();const result=await pool.query("UPDATE agenda_workspace SET state=$1::jsonb,revision=revision+1,updated_at=now() WHERE id='main' AND revision=$2 RETURNING revision",[JSON.stringify(input.state),input.revision]);if(!result.rowCount)return json(res,409,{error:'Dados alterados em outra sessão; recarregue a página'});return json(res,200,{revision:Number(result.rows[0].revision)})}return json(res,405,{error:'Método inválido'})}
const match=u.pathname.match(/^\/api\/whatsapp\/([a-zA-Z0-9-]{1,64})\/(status|start|qr|logout|reminder)$/);if(match){if(!configured)return json(res,503,{error:'Configure WAKG_API_KEY na Railway'});const data=await state(),c=data.state.clients.find(c=>c.id===match[1]);if(!c)return json(res,404,{error:'Cliente não encontrado'});const sid='agenda-ai-'+match[1],path='/sessions/'+sid;let result;if(match[2]==='status'&&req.method==='GET'){try{result=await wakg(path)}catch(e){if(e.status===404)return json(res,200,{status:'not_created'});throw e}return json(res,200,{session:result})}
if(match[2]==='qr'&&req.method==='GET'){result=await wakg(path+'/qr');return json(res,200,{qr:qrImage(result)})}
if(match[2]==='start'&&req.method==='POST'){try{await wakg(path)}catch(e){if(e.status!==404)throw e;await wakg('/sessions','POST',{name:sid,sessionId:sid})}result=await wakg(path+'/start','POST');return json(res,200,{ok:result.status!==false})}
if(match[2]==='logout'&&req.method==='POST'){result=await wakg(path+'/logout','POST');return json(res,200,{ok:result.status!==false})}
if(match[2]==='reminder'&&req.method==='POST'){const input=await readJSON(req),s=data.state.sessions.find(s=>s.id===input.sessionId&&s.client===c.id);if(!s||s.status!=='pending'||stamp(s)<=Date.now())return json(res,400,{error:'Sessão não elegível'});const p=data.state.patients.find(p=>p.id===s.patient&&p.client===c.id);if(!p?.phone||!p.whatsappConsent)return json(res,400,{error:'Telefone e autorização de contato necessários'});const text='Olá, tudo bem? Seu atendimento está agendado para '+s.date.split('-').reverse().join('/')+' às '+s.time+'. Gostaríamos de confirmar se você prefere realizar a sessão online ou presencial e, em seguida, confirmar o horário.';result=await wakg('/messages/'+sid+'/'+encodeURIComponent(p.phone+'@s.whatsapp.net')+'/interactive','POST',{body:text,buttons:[{type:'quick_reply',displayText:'Online',id:'online'},{type:'quick_reply',displayText:'Presencial',id:'presencial'}]});if(result.status!==true)return json(res,502,{error:'Envio não confirmado'});return json(res,200,{ok:true})}
return json(res,405,{error:'Método inválido'})}
if(req.method==='GET'&&(u.pathname==='/'||u.pathname==='/index.html'))return sendPage(res,html);return json(res,404,{error:'Não encontrado'})}catch(e){console.error('Agenda AI request failed',e?.name||'Error');return json(res,502,{error:'Operação indisponível. Tente novamente.'})}});
server.listen(port,'0.0.0.0',()=>console.log('Agenda AI listening on '+port));
