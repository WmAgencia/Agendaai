import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac,createCipheriv,createDecipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
const backup=readFileSync(new URL('../backup.mjs',import.meta.url),'utf8');
function section(source,start,end){const i=source.indexOf(start),j=source.indexOf(end,i);assert.ok(i>=0&&j>i);return source.slice(i,j)}
test('RFC TOTP vector and code replay step',()=>{const x=new Function('Buffer','createHmac','equal',section(server,'function base32(','async function securityRow(')+';return {base32,unbase32,totp,findTotp}')(Buffer,createHmac,(a,b)=>a.length===b.length&&timingSafeEqual(Buffer.from(a),Buffer.from(b)));const secret='GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';assert.equal(x.base32(Buffer.from('12345678901234567890')),secret);assert.equal(x.unbase32(secret).toString(),'12345678901234567890');assert.equal(x.totp(secret,1),'287082');assert.equal(x.findTotp(secret,'287082',59000),1);assert.equal(x.findTotp(secret,'abcdef',59000),null)});
test('encrypted backup readback, authentication and wrong key rejection',()=>{const x=new Function('Buffer','createCipheriv','createDecipheriv','randomBytes','gzipSync','gunzipSync',section(backup,'export function sealBackup','export async function backupDatabase').replaceAll('export ','')+';return {sealBackup,openBackup}')(Buffer,createCipheriv,createDecipheriv,randomBytes,gzipSync,gunzipSync);const key=randomBytes(32),v={version:1,tables:{agenda_workspace:[{state:{clients:[]}}]}};const bytes=x.sealBackup(v,key);assert.deepEqual(x.openBackup(bytes,key),v);assert.throws(()=>x.openBackup(bytes,randomBytes(32)));const changed=Buffer.from(bytes);changed[changed.length-1]^=1;assert.throws(()=>x.openBackup(changed,key))});
test('national holidays and local due dates',()=>{const line=k=>section(server,k,'\n');const {monthDue}=new Function(line('function nationalHoliday(')+line('function monthDue(')+';return {monthDue}')();assert.equal(monthDue('2027-01',{day:5,dueRule:'weekday'}),'2027-01-08');assert.equal(monthDue('2026-12',{day:5,dueRule:'weekday',holidays:['2026-12-01']}),'2026-12-08');assert.equal(monthDue('2026-12',{day:5,dueRule:'calendar'}),'2026-12-05')});
test('cleanup preserves unrelated workspace records',()=>{const f=new Function(section(server,'const demoClientIds=','async function removePresentationOnce')+';return {removePresentation,demoClientIds}')();const demo=f.demoClientIds[0],v={clients:[{id:demo,fictional:true},{id:'real'}],patients:[{id:'p1',client:demo},{id:'p2',client:'real'}],sessions:[{id:'s1',client:demo},{id:'s2',client:'real'}],log:[{client:demo},{client:'real'}],history:[{session:'s1'},{session:'s2'}]};const result=f.removePresentation(v);assert.equal(result.counts.clients,1);assert.equal(result.state.clients[0].id,'real');assert.equal(result.state.patients[0].id,'p2');assert.equal(result.state.history[0].session,'s2');assert.equal(f.removePresentation(result.state).counts.clients,0)});
test('all inline browser scripts parse',()=>{for(const file of ['index.html','login.html']){const s=readFileSync(new URL('../'+file,import.meta.url),'utf8');for(const [,code] of s.matchAll(/<script>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new Function(code))}});

test('international WhatsApp numbers are preserved without Brazilian prefix ambiguity',()=>{
  const functions=section(server,'function validInternationalPhone(','function sessionInfo(');
  const {normalizePhone,normalizePhoneInput,validInternationalPhone}=new Function(functions+';return {normalizePhone,normalizePhoneInput,validInternationalPhone}')();
  const browser=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const validWizardPhone=new Function(section(browser,'function validWizardPhone(','function wizardContactValid(')+';return validWizardPhone')();
  for(const [raw,canonical] of [['+55 (15) 99999-9999','5515999999999'],['+1 202 555 0100','12025550100'],['+351 912 345 678','351912345678'],['+65 8123 4567','6581234567'],['+44 20 7946 0958','442079460958']]){
    assert.equal(normalizePhone(raw),canonical);assert.equal(normalizePhone(canonical),canonical);assert.ok(validInternationalPhone(canonical));assert.ok(validWizardPhone(raw));
  }
  assert.equal(normalizePhoneInput('(15) 99999-9999'),'5515999999999');
  assert.equal(normalizePhone('+55 15'),null);
  for(const invalid of ['+0123456789','+1234567','+1234567890123456','+1 abc 123456789','+55 15 123']){assert.equal(normalizePhone(invalid),null);assert.equal(validWizardPhone(invalid),false)}
  assert.equal(validWizardPhone('12025550100'),false);
});

test('manual WhatsApp rescheduling validates options and confirms only chosen slot',()=>{
 const code=section(server,'function validManualOffer(','async function sendManualOffer(');
 const allowed=new Set(['2027-01-05 10:00','2027-01-05 11:00']);
 const {validManualOffer,applyManualOfferChoice}=new Function('availableSlot','randomBytes',code+';return {validManualOffer,applyManualOfferChoice}')((data,c,s,date,time)=>allowed.has(date+' '+time),randomBytes);
 const data={history:[],log:[]},c={id:'c'},s={id:'s',date:'2027-01-05',time:'09:00',version:1,modality:'online',status:'pending'};
 const a={date:'2027-01-05',time:'10:00'},b={date:'2027-01-05',time:'11:00'};
 assert.ok(validManualOffer(data,c,s,[a,b]));assert.equal(validManualOffer(data,c,s,[a,a]),false);assert.equal(validManualOffer(data,c,s,[a,b,a,b]),false);
 assert.equal(applyManualOfferChoice(data,c,s,{date:'2027-01-05',time:'12:00'}),false);assert.equal(s.time,'09:00');
 assert.ok(applyManualOfferChoice(data,c,s,b));assert.equal(s.time,'11:00');assert.equal(s.status,'confirmed');assert.equal(s.version,2);assert.equal(s.modalityVersion,2);assert.equal(s.reminded,true);assert.equal(data.history.length,1);
});
