import {DurableObject} from 'cloudflare:workers';
import {StaffRegistry} from './staff-registry.mjs';
export {StaffRegistry};
import {HANDS,validHands,validPlayerHands,evaluate,evaluateSequential,outcome} from './rules.mjs';
const te=new TextEncoder(),enc=b=>btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const dec=s=>Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const random=()=>enc(crypto.getRandomValues(new Uint8Array(32)));
const hash=async s=>enc(await crypto.subtle.digest('SHA-256',te.encode(s)));
const hmac=async(s,x)=>new Uint8Array(await crypto.subtle.sign('HMAC',await crypto.subtle.importKey('raw',te.encode(s),{name:'HMAC',hash:'SHA-256'},false,['sign']),te.encode(x)));
const same=(a,b)=>a.length===b.length&&a.reduce((n,v,i)=>n|(v^b[i]),0)===0;
async function sign(secret,o){const a=enc(te.encode(JSON.stringify(o)));return a+'.'+enc(await hmac(secret,a))}
async function auth(secret,t,roles=['host','player']){try{if(t.length>4096)return null;const [a,b,c]=t.split('.');if(c||!same(dec(b),await hmac(secret,a)))return null;const x=JSON.parse(new TextDecoder().decode(dec(a)));return x.exp>Date.now()&&roles.includes(x.role)?x:null}catch{return null}}
const json=(x,status=200,headers={})=>Response.json(x,{status,headers:{'Cache-Control':'no-store',...headers}});
const fail=(status,code)=>{throw Object.assign(Error(code),{status})};
const day=()=>new Date(Date.now()+32400000).toISOString().slice(0,10);
const proto='janken-v1';
// Device registration is staged with separate feature configuration. Never enable it implicitly.
const staffEnabled=env=>env.STAFF_DEVICE_ENABLED==='true';
const staffRequired=env=>env.STAFF_DEVICE_REQUIRED==='true';
function staffConfigured(env){const ks=[env.STAFF_DEVICE_KEY,env.STAFF_DEVICE_ADMIN_SECRET,env.SESSION_SECRET,env.HOST_ACCESS_SECRET];return !!env.STAFF_REGISTRY&&ks.every(k=>typeof k==='string'&&k.length>=32)&&new Set(ks).size===4}
const opaque=x=>typeof x==='string'&&/^[A-Za-z0-9_-]{43}$/.test(x);
const deviceId=()=>enc(crypto.getRandomValues(new Uint8Array(16)));
const cookie=(r,n)=>(r.headers.get('cookie')||'').split(';').map(z=>z.trim()).find(z=>z.startsWith(n+'='))?.slice(n.length+1)||'';
const cookieHeader=(u,n,v,max)=>n+'='+v+'; Path=/api/; HttpOnly; SameSite=Strict; Max-Age='+max+(u.protocol==='https:'?'; Secure':'');
const staffHash=async(env,kind,token)=>enc(await hmac(env.STAFF_DEVICE_KEY,kind+':'+token));
function registry(env,path,method='GET',data){return env.STAFF_REGISTRY.getByName('asoboon-staff-devices-v1').fetch(new Request('https://staff-registry.internal/'+path,{method,...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})}))}
async function deviceFromRequest(r,env){if(!staffEnabled(env)||!staffConfigured(env))return null;const t=cookie(r,'janken_device');if(!opaque(t))return null;const rr=await registry(env,'check','POST',{hash:await staffHash(env,'device',t)});if(!rr.ok)return null;return rr.json()}
async function deviceAllowed(env,id){if(!staffEnabled(env)||!staffConfigured(env)||!id)return false;const rr=await registry(env,'check-id','POST',{id});return rr.ok}
async function adminFromRequest(r,env){if(!staffEnabled(env)||!staffConfigured(env))return null;const a=await auth(env.STAFF_DEVICE_ADMIN_SECRET,cookie(r,'janken_device_admin'),['staff-admin']);return a?.origin===env.OPERATOR_ORIGIN?a:null}

// Keep the original JST-day request caps; reserve actual capacity for a full new event.
const LIMITS={auth:1800,status:5000,connections:2400,api:7500,playerApi:7200},OPEN_RESERVE={auth:300,status:300,connections:600,api:1200};
async function body(r){let t=await r.text();if(t.length>12000)fail(413,'body');try{return t?JSON.parse(t):{}}catch{fail(400,'body')}}
async function line(token,env){
 if(typeof token!=='string'||token.length<20||token.length>8192)return null;
 const c=new AbortController(),timer=setTimeout(()=>c.abort(),5000);
 try{const r=await fetch('https://api.line.me/oauth2/v2.1/verify',{method:'POST',redirect:'manual',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({id_token:token,client_id:env.LIFF_CHANNEL_ID}),signal:c.signal});
 if(!r.ok)return null;const p=await r.json();
 if(p.iss!=='https://access.line.me'||String(p.aud)!==env.LIFF_CHANNEL_ID||!/^[U][a-f0-9]{32}$/.test(p.sub)||!Number.isFinite(p.exp)||p.exp*1000<=Date.now())return null;
 return enc(await hmac(env.SESSION_SECRET,'janken:'+p.sub))}finally{clearTimeout(timer)}
}
export class JankenRoom extends DurableObject{
 constructor(ctx,env){super(ctx,env);this.ctx=ctx;this.env=env;this.sql=ctx.storage.sql;ctx.blockConcurrencyWhile(async()=>{
 for(const q of [
 'CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY,v TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS games(id INTEGER PRIMARY KEY,phase TEXT NOT NULL,hands TEXT NOT NULL,nonce TEXT NOT NULL,commitment TEXT NOT NULL,revealed TEXT NOT NULL)',
 'CREATE TABLE IF NOT EXISTS players(game INTEGER NOT NULL,sub TEXT NOT NULL,code TEXT UNIQUE NOT NULL,picks TEXT NOT NULL,result TEXT NOT NULL,prize TEXT,claimed INTEGER DEFAULT 0,PRIMARY KEY(game,sub))',
 'CREATE INDEX IF NOT EXISTS players_sub ON players(sub)',
 'CREATE INDEX IF NOT EXISTS players_sub_game ON players(sub,game DESC)',
 'CREATE INDEX IF NOT EXISTS players_prize ON players(game,prize)',
 'CREATE TABLE IF NOT EXISTS tickets(hash TEXT PRIMARY KEY,auth TEXT NOT NULL,expires INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY,actor TEXT NOT NULL,act TEXT NOT NULL,game INTEGER NOT NULL)',
 'CREATE TABLE IF NOT EXISTS budget(k TEXT PRIMARY KEY,n INTEGER NOT NULL)'
 ])this.sql.exec(q);
 if(!this.all('PRAGMA table_info(games)').some(c=>c.name==='mode'))this.sql.exec("ALTER TABLE games ADD COLUMN mode TEXT NOT NULL DEFAULT 'legacy'");
 if(!this.all('PRAGMA table_info(games)').some(c=>c.name==='closes_at'))this.sql.exec("ALTER TABLE games ADD COLUMN closes_at INTEGER");
 // Existing games retain redeemable codes; every newly opened game is result-only.
 if(!this.all('PRAGMA table_info(games)').some(c=>c.name==='exchange_enabled'))this.sql.exec("ALTER TABLE games ADD COLUMN exchange_enabled INTEGER NOT NULL DEFAULT 1");
 this.sql.exec("INSERT OR IGNORE INTO meta VALUES ('current','0'),('seq','0')");ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'))
 })}
 all(q,...p){return this.sql.exec(q,...p).toArray()} get(q,...p){return this.all(q,...p)[0]} m(k){return Number(this.get('SELECT v FROM meta WHERE k=?',k)?.v||0)} set(k,v){this.sql.exec('UPDATE meta SET v=? WHERE k=?',String(v),k)}
 budget(k,cap){let n=this.get('SELECT n FROM budget WHERE k=?',k)?.n||0;if(n>=cap)fail(429,'budget');this.sql.exec('INSERT INTO budget VALUES(?,1) ON CONFLICT(k) DO UPDATE SET n=n+1',k)}
 game(id=this.m('current')){return this.get('SELECT * FROM games WHERE id=?',id)}
 entries(id){if(!id)return 0;if(this.entryCache?.id!==id)this.entryCache={id,n:Number(this.get('SELECT count(*) n FROM players WHERE game=?',id).n)};return this.entryCache.n}
 legacyPrizes(){return this.legacyPrizeCache??=this.all('SELECT p.game,p.code,p.prize,p.claimed FROM games g JOIN players p ON p.game=g.id WHERE g.exchange_enabled=1 AND p.prize IS NOT NULL ORDER BY p.game DESC,p.claimed,p.code')}
 counts(id,seq){if(!id)return {};if(this.countCache?.id!==id||this.countCache?.seq!==seq)this.countCache={id,seq,value:Object.fromEntries(this.all('SELECT prize,count(*) n FROM players WHERE game=? AND prize IS NOT NULL GROUP BY prize',id).map(x=>[x.prize,x.n]))};return this.countCache.value}

 availableToOpen(){const used=Object.fromEntries(this.all('SELECT k,n FROM budget').map(x=>[x.k,x.n]));return Object.entries(OPEN_RESERVE).every(([k,n])=>(used[k]||0)+n<=(k==='api'?LIMITS.playerApi:LIMITS[k]))}
 public(){const g=this.game(),id=g?.id||0,canOpen=(!g||g.phase==='ended')&&this.availableToOpen();return {day:this.get("SELECT v FROM meta WHERE k='day'")?.v||day(),id,canOpen,maxGames:id+(canOpen?1:0),phase:g?.phase||'waiting',mode:g?.mode==='legacy'?'legacy':'sequential',format:g?.mode||'single',nextFormat:'single',closesAt:g?.phase==='open'?g.closes_at||null:null,serverNow:Date.now(),seq:this.m('seq'),revealed:g?JSON.parse(g.revealed):[],commitment:g?.commitment||null,nonce:g?.phase==='ended'&&JSON.parse(g.revealed).length===(g.mode==='single'?1:3)?g.nonce:null,entries:this.entries(id)}}
 player(p){return p?{game:p.game,picks:JSON.parse(p.picks),results:JSON.parse(p.result),prize:p.prize,...(p.exchange_enabled?{code:p.code,claimed:!!p.claimed}:{})}:null}
 snapshot(a,pub=this.public()){const s={...pub};
 if(a?.role==='player'){s.player=this.player(this.get('SELECT p.*,g.exchange_enabled FROM players p JOIN games g ON g.id=p.game WHERE p.game=? AND p.sub=?',s.id,a.sub));s.history=this.all('SELECT p.*,g.exchange_enabled FROM players p JOIN games g ON g.id=p.game WHERE p.sub=? AND p.prize IS NOT NULL ORDER BY p.game DESC LIMIT 10',a.sub).map(p=>this.player(p))}
 if(a?.role==='host'){s.prizes=this.legacyPrizes();if(s.format==='single'){s.eligible=s.phase==='ended'?0:s.entries;s.selected=s.phase==='ended'?0:s.entries;s.counts=s.phase==='ended'?this.counts(s.id,s.seq):{}}else{s.eligible=s.id?Number(this.get('SELECT count(*) n FROM players WHERE game=? AND prize IS NULL',s.id).n):0;s.selected=s.id?Number(this.get('SELECT count(*) n FROM players WHERE game=? AND prize IS NULL AND json_array_length(picks)>?',s.id,s.revealed.length).n):0;s.counts=Object.fromEntries(this.all('SELECT prize,count(*) n FROM players WHERE game=? AND prize IS NOT NULL GROUP BY prize',s.id).map(x=>[x.prize,x.n]));}}

 return s}
 bump(){this.set('seq',this.m('seq')+1)}
 broadcast(){const pub=this.public();let host=null;for(const ws of this.ctx.getWebSockets()){try{const a=ws.deserializeAttachment();if(a?.exp&&a.exp<=Date.now()){ws.close(1008,'expired');continue}const state=a?.role==='host'?(host??=this.snapshot(a,pub)):a?.role==='player'?this.snapshot(a,pub):pub;ws.send(JSON.stringify({type:'state',state}))}catch{}}}
 // Existing participant state is sent only to their session, never an aggregate of hands.
 personal(a){for(const ws of this.ctx.getWebSockets())try{const h=ws.deserializeAttachment();if(h?.exp&&h.exp<=Date.now()){ws.close(1008,'expired');continue}if(h?.role==='player'&&h?.sub===a.sub)ws.send(JSON.stringify({type:'state',state:this.snapshot(h)}));if(h?.role==='host')ws.send(JSON.stringify({type:'state',state:this.snapshot(h)}))}catch{}}
 async earlierAlarm(t){const a=await this.ctx.storage.getAlarm();if(a===null||a>t)await this.ctx.storage.setAlarm(t)}
 async fetch(r){try{const u=new URL(r.url),action=u.pathname.split('/').at(-1),a=JSON.parse(r.headers.get('x-janken-auth')||'null');const d=r.headers.get('x-janken-day');if(d)this.sql.exec("INSERT OR IGNORE INTO meta VALUES ('day',?)",d);if(action==='staff-device-revoke'){const x=await body(r);if(typeof x.id!=='string'||!/^[A-Za-z0-9_-]{22}$/.test(x.id))fail(400,'device');let count=0;for(const ws of this.ctx.getWebSockets()){try{const a=ws.deserializeAttachment();if(a?.role==='host'&&a.deviceId===x.id){ws.send(JSON.stringify({type:'device-revoked'}));ws.close(1008,'device_revoked');count++}}catch{}}return json({ok:true,count})}
 if(action==='auth-budget'){this.budget('auth',LIMITS.auth);return json({ok:true})}
 if(action==='status'){this.budget('status',LIMITS.status);return json(this.public())}
 if(action==='ws'){
  let role=null;const raw=r.headers.get('x-janken-ticket');if(raw){const h=await hash(raw);this.ctx.storage.transactionSync(()=>{const t=this.get('SELECT * FROM tickets WHERE hash=?',h);if(!t||t.expires<Date.now())fail(401,'ticket');role=JSON.parse(t.auth);if(role.origin!==r.headers.get('x-janken-origin'))fail(401,'ticket_origin');this.sql.exec('DELETE FROM tickets WHERE hash=?',h)})}
  if(role?.role==='host'&&(role.deviceId||staffRequired(this.env))&&!(await deviceAllowed(this.env,role.deviceId)))fail(401,'device_revoked');
  if(this.ctx.getWebSockets().length>=340)fail(429,'connections');this.budget('connections',LIMITS.connections);
  const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);server.serializeAttachment(role||{role:'public'});server.send(JSON.stringify({type:'state',state:this.snapshot(role)}));return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':proto}})
 }
 if(!a||a.exp<=Date.now()||a.day!==day())fail(401,'session');this.budget('api',a.role==='host'?LIMITS.api:LIMITS.playerApi);
 if(action==='snapshot')return json(this.snapshot(a));
 if(action==='ticket'){const t=random(),h=await hash(t);this.ctx.storage.transactionSync(()=>{this.sql.exec('DELETE FROM tickets WHERE expires<?',Date.now());this.sql.exec('INSERT INTO tickets VALUES(?,?,?)',h,JSON.stringify(a),Date.now()+30000)});return json({ticket:t})}
 const x=await body(r);let notify=false,personal=false,claimedSub=null;
 let candidate=null;if(action==='open'){if(!HANDS.includes(x.hand))fail(400,'hand');const hands=[x.hand],n=random(),duration=x.durationMinutes??null;if(duration!==null&&![1,2,3,5,10].includes(duration))fail(400,'duration');candidate={hands,n,c:await hash(JSON.stringify(hands)+':'+n),closesAt:duration===null?null:Date.now()+duration*60000}}
 this.ctx.storage.transactionSync(()=>{
 const g=this.game(),id=g?.id||0;
 if(action==='enter'){if(a.role!=='player')fail(403,'role');if(!g||x.game!==id)fail(409,'game_changed');const picks=g.mode==='legacy'?(validPlayerHands(x.hands)?x.hands:null):(HANDS.includes(x.hand)?[x.hand]:null);if(!picks)fail(400,'hand');const old=this.get('SELECT * FROM players WHERE game=? AND sub=?',id,a.sub);if(old){const prior=JSON.parse(old.picks);if(g.mode==='legacy'?old.picks!==JSON.stringify(picks):prior[0]!==picks[0])fail(409,'already_entered');return}if(g.phase!=='open'||g.closes_at&&Date.now()>=g.closes_at)fail(409,'closed');if(this.entries(id)>=300)fail(429,'full');let code;if(g.exchange_enabled){do{code=random().slice(0,10)}while(this.get('SELECT 1 FROM players WHERE code=?',code))}else code='result:'+id+':'+a.sub; // internal UNIQUE row key only, never returned/redeemable
 this.sql.exec('INSERT INTO players(game,sub,code,picks,result) VALUES(?,?,?,?,?)',id,a.sub,code,JSON.stringify(picks),'[]');this.entryCache=null;personal=true;return}
 if(action==='pick'){if(a.role!=='player')fail(403,'role');if(!g||g.mode!=='sequential'||x.game!==id||!HANDS.includes(x.hand)||!Number.isInteger(x.stage))fail(400,'hand');const shown=JSON.parse(g.revealed),p=this.get('SELECT * FROM players WHERE game=? AND sub=?',id,a.sub);if(!p)fail(403,'not_entered');const picks=JSON.parse(p.picks);if(x.stage>=1&&x.stage<picks.length){if(picks[x.stage]!==x.hand)fail(409,'already_selected');return}if(p.prize||g.phase!=='rescue'||x.stage!==shown.length||x.stage!==picks.length||x.stage<1||x.stage>=3)fail(409,'not_eligible');picks.push(x.hand);this.sql.exec('UPDATE players SET picks=? WHERE game=? AND sub=?',JSON.stringify(picks),id,a.sub);personal=true;return}

 if(a.role!=='host')fail(403,'role');if(typeof x.commandId!=='string'||!/^[-\w]{8,100}$/.test(x.commandId))fail(400,'id');const prev=this.get('SELECT * FROM commands WHERE id=?',x.commandId);if(prev){if(prev.actor!==a.sub||prev.act!==action)fail(409,'duplicate');return}
 if(action!=='claim'&&x.seq!==this.m('seq'))fail(409,'stale');
 if(action==='open'){if(g&&g.phase!=='ended')fail(409,'active');if(!this.availableToOpen())fail(429,'budget');this.sql.exec('INSERT INTO games(id,phase,hands,nonce,commitment,revealed,mode,closes_at,exchange_enabled) VALUES(?,?,?,?,?,?,?,?,0)',id+1,'open',JSON.stringify(candidate.hands),candidate.n,candidate.c,'[]','single',candidate.closesAt);this.set('current',id+1);this.entryCache=null;this.countCache=null;notify=true}
 else if(action==='lock'){if(!g||g.phase!=='open')fail(409,'phase');this.sql.exec("UPDATE games SET phase='locked' WHERE id=?",id);notify=true}
 else if(action==='reveal'){
  if(!g||!(g.phase==='locked'||g.mode==='sequential'&&g.phase==='rescue'))fail(409,'phase');const shown=JSON.parse(g.revealed);if(shown.length>=3)fail(409,'ended');const stage=shown.length;
  if(g.mode==='sequential'&&stage>0&&x.stage!==stage)fail(409,'stale_stage');
  shown.push(JSON.parse(g.hands)[stage]);
  for(const p of this.all('SELECT * FROM players WHERE game=? AND prize IS NULL',id)){
   const picks=JSON.parse(p.picks);const r=g.mode==='single'?{result:[outcome(picks[0],shown[0])],prize:outcome(picks[0],shown[0])}:g.mode==='legacy'?evaluate(picks,shown):evaluateSequential(picks,shown,picks.length<=stage);
   this.sql.exec('UPDATE players SET result=?,prize=? WHERE game=? AND sub=?',JSON.stringify(r.result),r.prize,id,p.sub)
  }
  const unresolved=Number(this.get('SELECT count(*) n FROM players WHERE game=? AND prize IS NULL',id).n);
  const phase=g.mode==='single'||shown.length===3||g.mode==='sequential'&&unresolved===0?'ended':g.mode==='legacy'?'locked':'rescue';
  this.sql.exec('UPDATE games SET revealed=?,phase=? WHERE id=?',JSON.stringify(shown),phase,id);if(g.exchange_enabled)this.legacyPrizeCache=null;this.countCache=null;notify=true
 }
 else if(action==='claim'){const p=this.get('SELECT p.* FROM players p JOIN games g ON g.id=p.game WHERE p.code=? AND g.exchange_enabled=1',x.code);if(!p?.prize||p.claimed)fail(409,'not_claimable');this.sql.exec('UPDATE players SET claimed=1 WHERE code=? AND claimed=0',x.code);this.legacyPrizeCache=null;claimedSub=p.sub}
 else fail(404,'action');
 this.sql.exec('INSERT INTO commands VALUES(?,?,?,?)',x.commandId,a.sub,action,id);if(action!=='claim')this.bump();
 });await this.ctx.storage.sync();if(notify){const next=this.game();if(next?.phase==='open'&&next.closes_at)await this.earlierAlarm(next.closes_at);this.broadcast()}else if(claimedSub)this.personal({sub:claimedSub});else if(personal){this.personal(a);await this.earlierAlarm(Date.now()+650)}return json(this.snapshot(a));
 }catch(e){return json({error:e.status?e.message:'request_failed'},e.status||400,e.status===429?{'Retry-After':'60'}:{})}}
 async alarm(){
 let closed=false;this.ctx.storage.transactionSync(()=>{const g=this.game();if(g?.phase==='open'&&g.closes_at&&Date.now()>=g.closes_at){this.sql.exec("UPDATE games SET phase='locked' WHERE id=? AND phase='open'",g.id);this.bump();closed=true}});
 if(closed){await this.ctx.storage.sync();this.broadcast();return}
 const s=this.public(),frame=JSON.stringify({type:'state',state:s});for(const ws of this.ctx.getWebSockets())try{if(ws.deserializeAttachment()?.role==='public')ws.send(frame)}catch{}
 const next=this.game();if(next?.phase==='open'&&next.closes_at)await this.ctx.storage.setAlarm(next.closes_at)
 }
 webSocketMessage(ws,msg){if(msg==='ping'){try{ws.send('pong')}catch{}}else ws.close(1008,'read-only')}
 webSocketClose(ws,code,reason){try{ws.close(code,reason)}catch{}}
}
export default {async fetch(r,env){
 const u=new URL(r.url),origin=r.headers.get('origin'),pub=env.PUBLIC_ORIGIN,op=env.OPERATOR_ORIGIN,lab=env.MODE==='LAB',live=env.LIVE_ENABLED==='true';const pubReq=origin===pub,opReq=origin===op||!origin&&u.origin===op;const wrap=res=>{if(res.status===101||!pubReq)return res;const h=new Headers(res.headers);h.set('Access-Control-Allow-Origin',pub);h.set('Vary','Origin');h.set('Access-Control-Expose-Headers','Retry-After');return new Response(res.body,{status:res.status,headers:h})};const answer=(x,s=200)=>wrap(json(x,s));
 try{
 if(u.origin!==op)return answer({error:'origin'},403);
 if(u.pathname==='/health')return answer({service:'asoboon-janken',live,lab});
 if(r.method==='OPTIONS'){if(!pubReq)return answer({error:'cors'},403);return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':pub,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Max-Age':'600','Vary':'Origin'}})}
 if(!u.pathname.startsWith('/api/')){if(env.ASSETS&&staffEnabled(env)&&staffConfigured(env)&&['/staff-devices','/staff-devices.html','/staff-devices.js'].includes(u.pathname))return env.ASSETS.fetch(new Request(new URL(u.pathname==='/staff-devices'?'/staff-devices.html':u.pathname,u),r));if(env.ASSETS&&['/','/host','/wall','/index.html','/app.js','/style.css','/clock.js'].includes(u.pathname))return env.ASSETS.fetch(new Request(new URL(['/host','/wall','/'].includes(u.pathname)?'/index.html':u.pathname,u),r));return answer({error:'not_found'},404)}
 if((!live&&!lab)||!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return answer({error:'disabled'},503);
 if(!pubReq&&!opReq)return answer({error:'origin'},403);
 const action=u.pathname.split('/').at(-1);const date=day(),stub=env.GAMES.getByName(date);const h=new Headers();h.set('x-janken-day',date);
 const send=(act,method='GET',data)=>stub.fetch(new Request(new URL('/internal/'+act,u),{method,headers:h,...(data?{body:JSON.stringify(data)}:{})}));
 if(action==='status'&&r.method==='GET')return wrap(await send('status'));
 // Staff-only endpoints: same-origin POST, explicit short admin session, separate registry.
 if(action.startsWith('device-')){
  if(!staffEnabled(env)||!staffConfigured(env))return answer({error:'device_disabled'},503);
  if(!opReq||r.method==='POST'&&origin!==op)return answer({error:'origin'},403);
  if(action==='device-admin-login'&&r.method==='POST'){const rate=await registry(env,'admin-rate','POST',{});if(!rate.ok)return answer({error:'admin_rate'},429);const x=await body(r);if(typeof x.secret!=='string'||x.secret.length>1024||!same(await hmac(env.STAFF_DEVICE_ADMIN_SECRET,x.secret),await hmac(env.STAFF_DEVICE_ADMIN_SECRET,env.STAFF_DEVICE_ADMIN_SECRET)))return answer({error:'auth'},401);const t=await sign(env.STAFF_DEVICE_ADMIN_SECRET,{role:'staff-admin',origin:op,exp:Date.now()+15*60000});return json({ok:true},200,{'Set-Cookie':cookieHeader(u,'janken_device_admin',t,900)})}
  if(action==='device-enroll'&&r.method==='POST'){const x=await body(r);if(!opaque(x.invite))return answer({error:'invite_invalid'},401);const t=random(),id=deviceId();const rr=await registry(env,'enroll','POST',{inviteHash:await staffHash(env,'invite',x.invite),deviceHash:await staffHash(env,'device',t),id});if(!rr.ok)return answer({error:rr.status===401?'invite_invalid':'enrollment_failed'},rr.status);const d=await rr.json();return json({ok:true,expiresAt:d.expiresAt},200,{'Set-Cookie':cookieHeader(u,'janken_device',t,30*86400)})}
  if(!(await adminFromRequest(r,env)))return answer({error:'admin_auth'},401);
  if(action==='device-admin-list'&&r.method==='GET')return registry(env,'list');
  if(action==='device-admin-invite'&&r.method==='POST'){const x=await body(r),t=random();const rr=await registry(env,'issue','POST',{hash:await staffHash(env,'invite',t),label:typeof x.label==='string'?x.label.trim():''});if(!rr.ok)return rr;const y=await rr.json();return json({ok:true,expiresAt:y.expiresAt,link:op+'/host#deviceInvite='+t})}
  if(action==='device-admin-revoke'&&r.method==='POST'){const x=await body(r);const rr=await registry(env,'revoke','POST',{id:x.id});if(!rr.ok)return rr;const dates=[date,new Date(Date.now()+32400000-86400000).toISOString().slice(0,10)];const close=await Promise.all(dates.map(d=>env.GAMES.getByName(d).fetch(new Request('https://janken.internal/internal/staff-device-revoke',{method:'POST',headers:{'Content-Type':'application/json','x-janken-day':d},body:JSON.stringify({id:x.id})})).catch(()=>null)));const results=await Promise.all(close.map(q=>q?.ok?q.json():null));return json({ok:true,id:x.id,connectionsClosed:close.every(q=>q?.ok),closedCount:results.reduce((n,v)=>n+(v?.count||0),0)})}
  if(action==='device-admin-logout'&&r.method==='POST')return json({ok:true},200,{'Set-Cookie':cookieHeader(u,'janken_device_admin','',0)});
  return answer({error:'not_found'},404)
 }

 if(action==='session'&&r.method==='POST'){const v=await body(r);let a;
 if(v.role==='host'){
  if(!opReq||!env.HOST_ACCESS_SECRET||env.HOST_ACCESS_SECRET.length<32)return answer({error:'auth'},401);
  if((staffEnabled(env)||staffRequired(env))&&!staffConfigured(env))return answer({error:'device_config'},503);
  const existing=cookie(r,'janken_staff'),cached=await auth(env.SESSION_SECRET,existing),device=await deviceFromRequest(r,env);
  if(device){if(!v.grant&&!v.secret&&cached?.role==='host'&&cached.day===day()&&cached.origin===op&&cached.deviceId===device.id)return answer({token:existing,expiresAt:cached.exp,role:'host'});a={role:'host',sub:'staff',deviceId:device.id};}
  else{if(staffRequired(env))return answer({error:'device_required'},401);if(!v.grant&&!v.secret&&cached?.role==='host'&&cached.day===day()&&cached.origin===op&&!cached.deviceId)return answer({token:existing,expiresAt:cached.exp,role:'host'});
   let permitted=false;if(typeof v.grant==='string'&&/^[A-Za-z0-9_-]{43}$/.test(v.grant))permitted=same(dec(v.grant),await hmac(env.HOST_ACCESS_SECRET,'asoboon-janken-staff-link-v1'));
   if(typeof v.secret==='string'&&v.secret.length<=1024)permitted=permitted||same(await hmac(env.SESSION_SECRET,v.secret),await hmac(env.SESSION_SECRET,env.HOST_ACCESS_SECRET));
   if(!permitted)return answer({error:'auth'},401);a={role:'host',sub:'staff'};}

 }
 else{if(!pubReq&&!lab)return answer({error:'origin'},403);const adm=await send('auth-budget','POST');if(!adm.ok)return wrap(adm);const sub=lab&&typeof v.testId==='string'?await hash(v.testId):await line(v.idToken,env);if(!sub)return answer({error:'auth'},401);a={role:'player',sub}}
 a.day=day();a.origin=origin||op;a.exp=Date.now()+4*3600000;const issued=await sign(env.SESSION_SECRET,a);const head=a.role==='host'?{'Set-Cookie':'janken_staff='+issued+'; Path=/api/; HttpOnly; SameSite=Strict; Max-Age=14400'+(u.protocol==='https:'?'; Secure':'')}:{};return wrap(json({token:issued,expiresAt:a.exp,role:a.role},200,head))}
 if(action==='ws'){if(r.method!=='GET'||r.headers.get('upgrade')?.toLowerCase()!=='websocket'||!origin)fail(426,'upgrade');const p=(r.headers.get('sec-websocket-protocol')||'').split(',').map(x=>x.trim());if(p[0]!==proto||p.length>2||p[1]&&!/^tkt-[A-Za-z0-9_-]{43}$/.test(p[1]))fail(401,'ticket');h.set('upgrade','websocket');h.set('sec-websocket-protocol',proto);h.set('x-janken-origin',origin);if(p[1])h.set('x-janken-ticket',p[1].slice(4));return send('ws')}
 const a=await auth(env.SESSION_SECRET,(r.headers.get('authorization')||'').replace(/^Bearer /,''));if(!a||a.day!==day()||a.role==='host'&&!opReq||a.role==='player'&&!pubReq&&!lab)fail(401,'session');
 if(a.role==='host'&&(a.deviceId||staffRequired(env))){const d=await deviceFromRequest(r,env);if(!d||a.deviceId!==d.id)fail(401,'device_revoked')}
 if(!['snapshot','ticket','enter','pick','open','lock','reveal','claim'].includes(action))fail(404,'action');
 if(action==='snapshot'?r.method!=='GET':r.method!=='POST')fail(405,'method');
 h.set('x-janken-auth',JSON.stringify(a));return wrap(await send(action,r.method,r.method==='POST'?await body(r):undefined));
 }catch(e){return answer({error:e.status?e.message:'request_failed'},e.status||503)}
}};
